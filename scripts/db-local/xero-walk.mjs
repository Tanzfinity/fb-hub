// Bills to Xero and back, walked at random: the real worker and the real calls (supabase/functions/_shared/fin-accounts), the real
// database, and a Xero of our own that loses answers, answers late, counts for itself and is used by a person.
// What must be true is worked out from what happened, in this file, and never asked of the code that is tested.
// LOCAL HARNESS ONLY: it makes businesses and leaves them there.   node scripts/db-local/xero-walk.mjs [steps] [seed]
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Pool } from "../local-app/pg.mjs";
import { packKeys } from "../../src/core/integrations/accounts/provider.ts";
import { createXero } from "../../src/core/integrations/accounts/xero.ts";
import { sendRound } from "../../supabase/functions/_shared/fin-accounts/send.ts";
import { readLink } from "../../supabase/functions/_shared/fin-accounts/read.ts";

const STEPS = Number(process.argv[2] ?? 400);
const SEED = Number(process.argv[3] ?? 7);
const DAY = 86_400_000;
const pool = new Pool({
  socketDir: path.join(process.env.TAVENTRA_DB_DIR, "run"),
  port: process.env.TAVENTRA_DB_PORT,
  user: "supabase_admin",
  size: 2,
});
let seed = SEED;
/** mulberry32 */
function chance() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(chance() * list.length)];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const TODAY = iso(Date.now());
const ago = (days) => iso(Date.parse(TODAY) - days * DAY);

// Our own way into the database ------------------------------------------------------------------------------------------------
const sql = (text, values = []) =>
  pool.transaction(async (query) => (await query(text, values)).rows);
const one = async (text, values) => (await sql(text, values))[0]?.[0] ?? null;
async function as(user, name, args) {
  const given = Object.entries(args);
  const arrays = ["p_bills"];
  return pool.transaction(async (query) => {
    const claims = user
      ? { sub: user, role: "authenticated", aal: "aal2" }
      : { role: "service_role" };
    await query("select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)", [
      claims.role,
      JSON.stringify(claims),
    ]);
    const list = given.map(([k], i) => `${k} => $${i + 1}`).join(", ");
    const values = given.map(([k, v]) =>
      v === null || v === undefined
        ? null
        : typeof v !== "object"
          ? String(v)
          : arrays.includes(k)
            ? `{${v.join(",")}}`
            : JSON.stringify(v),
    );
    const { rows } = await query(`select to_jsonb(public.${name}(${list}))`, values);
    return JSON.parse(rows[0][0] ?? "null");
  });
}
/** A person: a refusal is an answer, anything else is a fault. */
async function person(user, name, args) {
  try {
    return { ok: await as(user, name, args) };
  } catch (e) {
    if (["22023", "42501"].includes(e.code)) return { refused: e.message };
    throw new Error(`${name}: ${e.code} ${e.message}`);
  }
}

// A Xero ---------------------------------------------------------------------------------------------------------------------------
const ACCOUNTS = [
  ["a-food", "300", "Food bought", "ZERORATEDINPUT"],
  ["a-clean", "408", "Cleaning", "INPUT2"],
  ["a-wages", "477", "Wages", "NONE"],
  ["a-odd", "999", "Something else", "INPUT2"],
  ["a-round", "860", "Rounding", "NONE"],
].map(([id, Code, Name, TaxType]) => ({
  AccountID: id,
  Code,
  Name,
  TaxType,
  Status: "ACTIVE",
  Type: "EXPENSE",
  ...(id === "a-round" ? { SystemAccount: "ROUNDING" } : {}),
}));
const RATES = { INPUT2: 20, RRINPUT: 5, ZERORATEDINPUT: 0, EXEMPTINPUT: 0, NONE: 0 };
class Xero {
  docs = [];
  contacts = [];
  late = [];
  calls = 0;
  bad = {};
  /** The next PUT: ok, before (never arrives), after (kept, no answer), late (kept only after some more calls). */
  put = "ok";
  constructor(org) {
    this.org = org;
    // sales credit notes are in the same list as those of suppliers
    this.add({
      Type: "ACCRECCREDIT",
      supplier: "A guest",
      number: "S-1",
      date: ago(3),
      lines: [{ account: "a-odd", net: 500, tax: "NONE" }],
      who: "sales",
    });
    // somebody began a bill and gave it no day yet
    this.add({
      Type: "ACCPAY",
      supplier: "Nobody yet",
      number: "",
      date: null,
      lines: [],
      who: "undated",
    });
  }
  contact(name) {
    let c = this.contacts.find((x) => x.Name.toLowerCase() === name.toLowerCase());
    if (!c)
      this.contacts.push((c = { ContactID: randomUUID(), Name: name, ContactStatus: "ACTIVE" }));
    return c;
  }
  add({
    Type,
    supplier,
    contact,
    number,
    date,
    due = null,
    lines,
    who,
    status = "DRAFT",
    url = null,
  }) {
    const d = {
      id: randomUUID(),
      Type,
      Contact: contact ?? this.contact(supplier),
      number,
      date,
      due,
      url,
      who,
      Status: status,
      lines: lines.map((l) => ({ text: "", option: null, ...l })),
      payments: [],
      credited: 0,
      files: new Map(),
      at: Date.now(),
      by: who,
    };
    this.docs.push(d);
    return d;
  }
  static sum(d) {
    const net = d.lines.reduce((n, l) => n + l.net, 0);
    // each line for itself, half a penny away from nought
    const vat = d.lines.reduce(
      (n, l) => n + Math.sign(l.net) * Math.floor((Math.abs(l.net) * RATES[l.tax] * 2 + 100) / 200),
      0,
    );
    const paid = d.payments.reduce((n, p) => n + p.pence, 0);
    return { net, vat, total: net + vat, paid, owed: net + vat - paid - d.credited };
  }
  touch(d) {
    d.at = Date.now();
    if (["AUTHORISED", "PAID"].includes(d.Status))
      d.Status = Xero.sum(d).owed === 0 ? "PAID" : "AUTHORISED";
  }
  show(d) {
    const s = Xero.sum(d);
    const credit = d.Type.endsWith("CREDIT");
    const money = (p) => p / 100;
    return {
      Type: d.Type,
      Status: d.Status,
      Contact: { ContactID: d.Contact.ContactID, Name: d.Contact.Name },
      ...(credit
        ? { CreditNoteID: d.id, CreditNoteNumber: d.number, RemainingCredit: money(s.owed) }
        : {
            InvoiceID: d.id,
            InvoiceNumber: d.number,
            AmountDue: money(s.owed),
            AmountPaid: money(s.paid),
            AmountCredited: money(d.credited),
          }),
      ...(d.date
        ? { DateString: `${d.date}T00:00:00`, Date: `/Date(${Date.parse(d.date)}+0000)/` }
        : {}),
      ...(d.due ? { DueDateString: `${d.due}T00:00:00` } : {}),
      CurrencyCode: d.currency ?? "GBP",
      LineAmountTypes: "Exclusive",
      SubTotal: money(s.net),
      TotalTax: money(s.vat),
      Total: money(s.total),
      LineItems: d.lines.map((l) => ({
        Description: l.text,
        Quantity: 1,
        UnitAmount: money(l.net),
        LineAmount: money(l.net),
        TaxType: l.tax,
        AccountID: l.account,
        AccountCode: ACCOUNTS.find((a) => a.AccountID === l.account)?.Code,
        Tracking: [],
      })),
      Payments: d.payments.map((p) => ({
        PaymentID: p.id,
        Date: `/Date(${Date.parse(p.on)}+0000)/`,
        Amount: money(p.pence),
      })),
    };
  }
  /** Calls that are left of the day and of the minute; null: nobody counts. */
  day = null;
  minute = 60;
  transport = async (q) => {
    const no = (problem) => ({
      status: 429,
      text: "",
      headers: {
        "x-rate-limit-problem": problem,
        "retry-after": problem === "day" ? "9000" : "24",
      },
    });
    if (this.day !== null) {
      if (this.day <= 0) return no("day");
      if (this.minute-- <= 0) return no("minute");
      this.day--;
    }
    const answer = await this.answer(q);
    return this.day === null
      ? answer
      : { ...answer, headers: { "x-daylimit-remaining": String(this.day) } };
  };
  answer = async ({ url, method, headers, body }) => {
    this.calls++;
    const u = new URL(url);
    const q = u.searchParams;
    for (const l of [...this.late])
      if (--l.in <= 0) {
        this.late.splice(this.late.indexOf(l), 1);
        this.docs.push(l.doc);
      }
    const ok = (x) => ({ status: 200, text: JSON.stringify(x), headers: {} });
    const [, , , name, id, sub, file] = u.pathname.split("/");
    if (this.bad[name] && method === "GET")
      return { status: this.bad[name], text: "", headers: {} };
    if (name === "Organisation")
      return ok({
        Organisations: [
          {
            Name: this.org,
            BaseCurrency: "GBP",
            ShortCode: "!abc",
            PeriodLockDate: this.locked ? `/Date(${Date.parse(this.locked)}+0000)/` : null,
          },
        ],
      });
    if (name === "Accounts") return ok({ Accounts: ACCOUNTS });
    if (name === "TaxRates")
      return ok({
        TaxRates: Object.entries(RATES).map(([TaxType, r]) => ({
          TaxType,
          EffectiveRate: r,
          Status: "ACTIVE",
          CanApplyToExpenses: true,
        })),
      });
    if (name === "Contacts")
      return ok({
        Contacts:
          q.get("page") === "1"
            ? this.contacts.filter((c) =>
                c.Name.toLowerCase().includes(q.get("searchTerm").toLowerCase()),
              )
            : [],
      });
    if (url.includes("/connections"))
      return ok([
        { id: "c", tenantId: this.org, tenantType: "ORGANISATION", tenantName: this.org },
      ]);
    if (name !== "Invoices" && name !== "CreditNotes")
      return { status: 404, text: "", headers: {} };
    const credit = name === "CreditNotes";
    const mine = this.docs.filter((d) => d.Type.endsWith("CREDIT") === credit);
    if (sub === "Attachments") {
      const d = mine.find((x) => x.id === id);
      const how = this.put;
      this.put = "ok";
      if (how === "before") throw new TypeError("no network");
      d.files.set(decodeURIComponent(file), body);
      if (how !== "ok") throw new TypeError("no network");
      return ok({});
    }
    if (method === "PUT") {
      const how = this.put;
      this.put = "ok";
      if (how === "before") throw new TypeError("no network");
      const x = JSON.parse(body)[name][0];
      const text = JSON.stringify(x);
      if (x.Status !== "DRAFT") throw new Error(`Taventra Hub sent a bill as ${x.Status}`);
      if (/SECRET NOTE|Olive|Nora/.test(text)) throw new Error(`what must stay here left: ${text}`);
      const d = this.add({
        Type: x.Type,
        contact: x.Contact.ContactID
          ? this.contacts.find((c) => c.ContactID === x.Contact.ContactID)
          : this.contact(x.Contact.Name),
        number: x.InvoiceNumber ?? x.CreditNoteNumber ?? "",
        date: x.Date,
        due: x.DueDate ?? null,
        url: x.Url,
        who: "hub",
        lines: x.LineItems.map((l) => ({
          text: l.Description,
          net: Math.round(l.UnitAmount * 100),
          tax: l.TaxType,
          account: l.AccountID ?? ACCOUNTS.find((a) => a.Code === l.AccountCode).AccountID,
        })),
      });
      if (how === "late") {
        this.docs.splice(this.docs.indexOf(d), 1);
        this.late.push({ doc: d, in: 1 + Math.floor(chance() * 12) });
      }
      if (how !== "ok") throw new TypeError("no network");
      return ok({ [name]: [this.show(d)] });
    }
    if (method === "POST") {
      const d = mine.find((x) => x.id === id);
      const x = JSON.parse(body)[name][0];
      if (x.Status !== "DELETED") throw new Error("Taventra Hub changed a bill in Xero");
      if (!["DRAFT", "SUBMITTED"].includes(d.Status)) return { status: 400, text: "", headers: {} };
      if (d.touched) throw new Error("Taventra Hub deleted a draft that somebody had changed");
      d.Status = "DELETED";
      this.touch(d);
      return ok({ [name]: [this.show(d)] });
    }
    if (id) {
      const d = mine.find((x) => x.id === id);
      return d ? ok({ [name]: [this.show(d)] }) : { status: 404, text: "", headers: {} };
    }
    const where = q.get("where") ?? "";
    let list = mine;
    const type = /Type=="(\w+)"/.exec(where)?.[1];
    if (type) list = list.filter((d) => d.Type === type);
    const [from, to] = [...where.matchAll(/DateTime\((\d+),(\d+),(\d+)\)/g)].map((m) =>
      m.slice(1).join("-"),
    );
    if (from) list = list.filter((d) => d.date && d.date >= from && d.date <= to);
    const ids = [...where.matchAll(/guid\("([^"]+)"\)/gi)].map((m) => m[1]);
    if (ids.length) list = list.filter((d) => ids.includes(d.id));
    // only bills can be asked for by a list (Xero's documentation of credit notes has no such thing): there it is not read
    if (!credit && q.has("IDs")) list = list.filter((d) => q.get("IDs").split(",").includes(d.id));
    if (!credit && q.has("InvoiceNumbers"))
      list = list.filter((d) =>
        q
          .get("InvoiceNumbers")
          .split(",")
          .some((n) => n.toLowerCase() === (d.number ?? "").toLowerCase()),
      );
    const since = headers["If-Modified-Since"];
    if (since) list = list.filter((d) => d.at >= Date.parse(`${since}Z`));
    const size = Number(q.get("pageSize") ?? 100);
    return ok({
      [name]: list
        .slice((Number(q.get("page") ?? 1) - 1) * size, Number(q.get("page") ?? 1) * size)
        .map((d) => this.show(d)),
    });
  };
}

// A business -----------------------------------------------------------------------------------------------------------------------
const tag = randomUUID().slice(0, 8);
const olive = randomUUID();
for (const [id, mail] of [[olive, `olive-${tag}@example.test`]])
  await sql(
    "with u as (insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, now(), now(), now()) returning 1) insert into public.access_grants (email) select $2::text from u on conflict do nothing",
    [id, mail],
  );
await pool.transaction(async (q) => {
  await q(
    "select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)",
    [JSON.stringify({ sub: olive, role: "authenticated", aal: "aal2" })],
  );
  await q("select id from public.create_organisation('Walk', $1, '{hotel}', 'House')", [
    `walk-${tag}`,
  ]);
});
const org = await one("select id from public.organisations where slug = $1", [`walk-${tag}`]);
await sql(
  "insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values ($1, 'module', 'finance', 'manual')",
  [org],
);
await sql(
  "insert into public.organisation_modules (organisation_id, module_key) values ($1, 'finance') on conflict do nothing",
  [org],
);
const house = await one("select id from public.locations where organisation_id = $1", [org]);
const company = await one(
  "insert into private.fin_companies (organisation_id, name) values ($1, 'Walk Ltd') returning id",
  [org],
);
await sql(
  "insert into private.app_settings (key, value) values ('integrations_enabled', 'on') on conflict (key) do update set value = 'on'",
);
await sql("update private.integration_providers set enabled = true where key = 'xero'");
await sql(
  "insert into private.fin_settings (organisation_id, payments_from) values ($1, date_trunc('month', current_date - 200)) on conflict (organisation_id) do update set payments_from = excluded.payments_from",
  [org],
);
for (const [account, line, area] of [
  ["a-food", "stock_food", "food_drink"],
  ["a-clean", "laundry", "shared"],
  ["a-wages", "wages", "shared"],
])
  await sql(
    "insert into private.fin_account_map (organisation_id, account_key, line, area) values ($1, $2, $3, $4)",
    [org, account, line, area],
  );
const connection = await one(
  "insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values ($1, 'xero', 'accounting', 'active', $2) returning id",
  [org, olive],
);
async function connect(external) {
  const id = await one(
    "insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, scopes) values ($1, $2, $3, 'xero', $4, 'Walk in Xero', $5, '{accounting.invoices,accounting.contacts,accounting.attachments}') returning id",
    [org, company, connection, external, olive],
  );
  return id;
}
const choose = async (options) =>
  person(olive, "fin_link_options", {
    p_org: org,
    p_link: link,
    p_seen: await one("select updated_at::text from private.fin_links where id = $1", [link]),
    p_options: options,
  });
const ORG_A = `xero-${tag}`;
/** The second one is for a company that moves to another organisation, and back. */
const both = [new Xero(ORG_A), new Xero(`${ORG_A}-b`)];
let xero = both[0];
let link = await connect(ORG_A);
let on = true;
await choose({ can_send: true, send_from: ago(60) });

const provider = () =>
  createXero({
    // five at once and sixty a minute are Xero's: the transport of a real one waits for them
    transport: xero.transport,
    clientId: "x",
    clientSecret: "x",
    returnUrl: "https://hub.example/r",
    sleep: async () => void (xero.minute = 60),
  });
const store = {
  take: async () => ({
    state: "ready",
    key: packKeys({ access: "A", refresh: "R", expiresAt: "2099-01-01T00:00:00Z" }),
    external_id: xero.org,
  }),
  keep: async () => true,
  lost: async () => {},
};
/** The worker; a clock that stands still would let a second worker wait for ever, so what waits is due at once. */
async function round(bills = null) {
  await sql("update private.fin_link_sends set next_at = null where organisation_id = $1", [org]);
  const worker = randomUUID();
  const opened = await as(null, "fin_send_open", { p_worker: worker, p_link: link, p_job: null });
  if (!opened) return "shut";
  let why;
  try {
    why = await sendRound(opened, worker, bills, Date.now() + 60_000, {
      provider: provider(),
      store,
      ask: (name, args) => as(null, name, args),
      photo: async (p) =>
        p.includes("gone")
          ? null
          : {
              type: "image/jpeg",
              bytes: new Uint8Array([255, 216, 255, ...new TextEncoder().encode(p)]),
            },
      billUrl: (b) => `https://hub.example/b/${b}`,
      sleep: async () => {},
    });
  } finally {
    await as(null, "fin_send_close_round", {
      p_link: link,
      p_worker: worker,
      p_problem: why ?? null,
    });
  }
  return why ?? "done";
}
/** One day later the night reads. Everything that has a time moves back, here and there. */
async function night() {
  await sql(
    "update private.fin_link_sends set sent_at = sent_at - interval '1 day', there_at = there_at - interval '1 day', started_at = started_at - interval '1 day' where organisation_id = $1",
    [org],
  );
  await sql(
    "update private.fin_links set sent_read_at = sent_read_at - interval '1 day', round_at = round_at - interval '1 day' where organisation_id = $1",
    [org],
  );
  for (const d of xero.docs) d.at -= DAY;
  const worker = randomUUID();
  const claimed = await as(null, "fin_link_claim", { p_worker: worker, p_link: link, p_job: null });
  if (!claimed) return "shut";
  const why = await readLink(
    { ...claimed, months: [], bank_day: null, bills_from: null },
    Date.now() + 60_000,
    {
      provider: provider(),
      store,
      checked: async () => true,
      save: async () => "saved",
      saveBank: async () => "saved",
      saveBills: async () => "saved",
      saveSent: (rows, asked, problem) =>
        as(null, "fin_link_save_sent", {
          p_link: link,
          p_worker: worker,
          p_rows: rows,
          p_asked_at: asked,
          p_problem: problem,
        }),
      sleep: async () => {},
    },
  ).catch((e) => e.code ?? "failed");
  await sql("update private.fin_links set read_worker = null, reading_until = null where id = $1", [
    link,
  ]);
  return why ?? "read";
}

// What happened, kept by ourselves ---------------------------------------------------------------------------------------------
/** One invoice of a supplier on paper: what it says, whether it is here, and what was done with it. */
const papers = [];
const log = [];
let n = 0;
const live = (d) => !["DELETED", "VOIDED"].includes(d.Status);
const docsOf = (p, where = [xero]) =>
  where
    .flatMap((x) => x.docs)
    .filter(
      (d) =>
        live(d) &&
        (p.typed.includes(d.id) || d.lines.some((l) => p.marks.some((m) => l.text.includes(m)))),
    );
const SOUNDS = "ba ke li mo ru za pe ti no gu fa de ri so vu ha je ki lo mu".split(" ");
const name = (i) => {
  const w = [i % 20, (i * 7 + 3) % 20, (i * 13 + 5) % 20, Math.floor(i / 20)].map((x) => SOUNDS[x]);
  return `${w[0][0].toUpperCase()}${w.join("").slice(1)} ${SOUNDS[(i * 3 + 1) % 20]}${SOUNDS[(i * 11 + 2) % 20]}`;
};
async function paper() {
  n++;
  const vatKind = pick(["none", "20", "20", "5", "mixed", "pence"]);
  const net = pick([1000, 2500, 3333, 9999, 12345, 47]);
  const vat =
    vatKind === "none"
      ? 0
      : vatKind === "20"
        ? Math.floor((net * 2 + 5) / 10)
        : vatKind === "5"
          ? Math.floor((net + 10) / 20)
          : vatKind === "mixed"
            ? Math.floor(net / 10)
            : Math.max(1, Math.floor(net / 5) - 3);
  const p = {
    n,
    // mostly names of their own, now and then one that is close to another
    supplier:
      chance() < 0.15 && papers.length
        ? `${pick(papers).supplier} Ltd`.replace(/( Ltd)+$/, " Ltd")
        : name(n),
    number: chance() < 0.85 ? `INV-${1000 + n}` : null,
    net,
    vat,
    date: ago(1 + Math.floor(chance() * 40)),
    credit: chance() < 0.12,
    line: pick(["stock_food", "laundry"]),
    typed: [],
    marks: [],
    pages: [],
    gone: false,
  };
  for (let i = 0, k = pick([0, 0, 1, 2]); i < k; i++)
    p.pages.push(`${org}/${olive}/${n}-${i}${chance() < 0.1 ? "-gone" : ""}.jpg`);
  papers.push(p);
  return p;
}
const AREA = { stock_food: "food_drink", laundry: "shared" };
async function enter(p, approval) {
  const r = await person(olive, "fin_save_bill", {
    p_org: org,
    p: {
      company_id: company,
      location_id: house,
      supplier_name: p.supplier,
      reference: p.number,
      bill_date: p.date,
      due_date: p.credit ? null : ago(-20),
      line: p.line,
      area: AREA[p.line],
      net_pence: p.net,
      vat_pence: p.vat,
      is_credit: p.credit,
      note: "SECRET NOTE of Olive",
    },
  });
  if (!r.ok) throw new Error(`bill: ${r.refused}`);
  p.bill = r.ok;
  // new photos ask for approval again, so the approval comes after them
  await sql("update private.fin_bills set pages = $2 where id = $1", [
    p.bill,
    `{${p.pages.join(",")}}`,
  ]);
  await sql("update private.fin_bills set approval = $2 where id = $1", [p.bill, approval]);
}
const typeThere = (p, more = {}) => {
  const lines =
    p.vat === 0
      ? [{ account: "a-food", net: p.net, tax: "ZERORATEDINPUT" }]
      : [
          {
            account: "a-clean",
            net: p.net + p.vat - Math.round((p.net + p.vat) / 6),
            tax: "INPUT2",
          },
        ];
  const d = xero.add({
    Type: p.credit ? "ACCPAYCREDIT" : "ACCPAY",
    supplier: p.supplier,
    number: p.number ?? "",
    date: p.date,
    lines,
    who: "person",
    status: "AUTHORISED",
    ...more,
  });
  p.typed.push(d.id);
  return d;
};
const seenOf = (bill) =>
  one("select updated_at::text from private.fin_link_sends where bill_id = $1 and link_id = $2", [
    bill,
    link,
  ]);
const stateOf = async (bill) =>
  JSON.parse(
    (await one(
      "select to_jsonb(s) from private.fin_link_sends s where bill_id = $1 and link_id = $2",
      [bill, link],
    )) ?? "null",
  );

const STEPS_OF = {
  async new() {
    const p = await paper();
    if (chance() < 0.25) typeThere(p);
    await enter(p, chance() < 0.8 ? "approved" : "waiting");
  },
  async approve(p) {
    await sql(
      "update private.fin_bills set approval = 'approved' where id = $1 and voided_at is null",
      [p.bill],
    );
  },
  async withdraw(p) {
    await sql(
      "update private.fin_bills set approval = 'waiting' where id = $1 and voided_at is null",
      [p.bill],
    );
  },
  async edit(p) {
    const b = JSON.parse(
      await one("select to_jsonb(b) from private.fin_bills b where id = $1", [p.bill]),
    );
    if (b.voided_at) return;
    const net = pick([1500, 2500, 8000]);
    const r = await person(olive, "fin_save_bill", {
      p_org: org,
      p: {
        id: b.id,
        seen: await one("select updated_at::text from private.fin_bills where id = $1", [b.id]),
        company_id: b.company_id,
        location_id: b.location_id,
        supplier_name: b.supplier_name,
        reference: b.reference,
        bill_date: b.bill_date,
        due_date: b.due_date,
        line: b.line,
        area: b.area,
        net_pence: net,
        vat_pence: 0,
        is_credit: b.is_credit,
      },
    });
    if (r.refused) return r.refused;
    Object.assign(p, { net, vat: 0 });
    await sql("update private.fin_bills set approval = 'approved' where id = $1", [p.bill]);
  },
  async void(p) {
    const r = await person(olive, "fin_void_bill", {
      p_org: org,
      p_id: p.bill,
      p_reason: "typed twice",
    });
    if (!r.refused) p.gone = true;
    return r.refused;
  },
  async round() {
    return round();
  },
  async press(p) {
    p.pressed = true;
    const r = await person(olive, "fin_send_bills", { p_org: org, p_bills: [p.bill] });
    return r.refused ?? round([p.bill]);
  },
  async lost() {
    xero.put = pick(["before", "after", "after", "late", "late"]);
    return round();
  },
  async late() {
    await sql(
      "update private.fin_link_sends set started_at = started_at - interval '11 minutes' where organisation_id = $1 and started_at is not null",
      [org],
    );
    return round();
  },
  async night() {
    return night();
  },
  async outage() {
    xero.bad = { [pick(["Invoices", "Organisation", "Contacts", "CreditNotes"])]: 500 };
    const a = await round();
    const b = await night();
    xero.bad = {};
    return `${a} ${b}`;
  },
  async answer(p) {
    const s = await stateOf(p.bill);
    if (s?.state !== "needs_you") return;
    const c = s.detail.candidates ?? [];
    let a = null;
    if (["same", "twice"].includes(s.reason)) {
      // the truth: is one of them this paper?
      const mine = docsOf(p).find((d) => c.some((x) => x.id === d.id));
      a = mine ? { same: mine.id } : { not_same: true };
    } else if (s.reason === "mixed_vat") a = { mixed_vat: true };
    else if (s.reason === "no_vat") a = { no_vat: "ZERORATEDINPUT" };
    else if (s.reason === "which_supplier") a = { supplier: null };
    else if (s.reason === "which_account") a = { account: s.detail.accounts[0].id };
    else {
      // "look in Xero first": a person who finds it there says so, else it goes again. What is still on its way can't be seen
      await STEPS_OF.settle();
      if (docsOf(p).length)
        return (
          await person(olive, "fin_send_close", {
            p_org: org,
            p_bill: p.bill,
            p_seen: await seenOf(p.bill),
          })
        ).refused;
      p.pressed = true;
      return (await person(olive, "fin_send_again", { p_org: org, p_bill: p.bill })).refused;
    }
    return (
      await person(olive, "fin_send_answer", {
        p_org: org,
        p_bill: p.bill,
        p_seen: await seenOf(p.bill),
        p_answer: a,
      })
    ).refused;
  },
  /** Whatever was under way in Xero is there now. */
  async settle() {
    for (const l of xero.late.splice(0)) xero.docs.push(l.doc);
  },
  async pay(p) {
    const left = Number(
      (await one("select private.fin_bill_left(b) from private.fin_bills b where id = $1", [
        p.bill,
      ])) ?? 0,
    );
    if (!left) return;
    const books = pick([null, true, false]);
    return (
      await person(olive, "fin_pay_bills", {
        p_org: org,
        p_paid_on: ago(Math.floor(chance() * 5)),
        p_method: "bank",
        p_reference: null,
        p_items: [
          {
            bill_id: p.bill,
            amount_pence: pick([left, left, Math.ceil(left / 2)]),
            seen: await one("select updated_at::text from private.fin_bills where id = $1", [
              p.bill,
            ]),
            in_books: books,
          },
        ],
      })
    ).refused;
  },
  async undo(p) {
    const id = await one(
      "select id from private.fin_bill_payments where bill_id = $1 and reversed_at is null order by recorded_at desc limit 1",
      [p.bill],
    );
    if (id)
      return (
        await person(olive, "fin_reverse_payment", { p_org: org, p_id: id, p_reason: "wrong" })
      ).refused;
  },
  async look(p) {
    const s = await person(olive, "fin_bill_sending", { p_org: org, p_bill: p.bill });
    for (const x of s.ok?.problems ?? [])
      if (!x.looked && chance() < 0.5)
        await person(olive, "fin_send_looked", {
          p_org: org,
          p_bill: p.bill,
          p_kind: x.kind,
          p_stamp: x.stamp,
        });
  },
  async there_approve(p) {
    for (const d of docsOf(p))
      if (d.Status === "DRAFT") {
        d.Status = "AUTHORISED";
        d.touched = true;
        xero.touch(d);
      }
  },
  async there_pay(p) {
    for (const d of docsOf(p)) {
      const { owed } = Xero.sum(d);
      if (d.Status !== "AUTHORISED" || owed <= 0 || p.credit) continue;
      d.payments.push({
        id: randomUUID(),
        on: ago(Math.floor(chance() * 4)),
        pence: pick([owed, owed, Math.ceil(owed / 2)]),
      });
      xero.touch(d);
    }
  },
  async there_unpay(p) {
    for (const d of docsOf(p))
      if (d.payments.length) {
        d.payments.pop();
        xero.touch(d);
      }
  },
  async there_credit(p) {
    for (const d of docsOf(p))
      if (d.Status === "AUTHORISED" && !d.credited && Xero.sum(d).owed > 200) {
        d.credited = 100;
        xero.touch(d);
      }
  },
  async there_void(p) {
    for (const d of docsOf(p))
      if (!d.payments.length && !d.credited) {
        d.Status = d.Status === "DRAFT" ? "DELETED" : "VOIDED";
        d.at = Date.now();
      }
  },
  async there_edit(p) {
    for (const d of docsOf(p))
      if (d.Status === "DRAFT") {
        d.lines[0].net += 100;
        d.touched = true;
        xero.touch(d);
      }
  },
  async there_number(p) {
    for (const d of docsOf(p))
      if (d.Status === "DRAFT") {
        d.number = `${d.number}x`;
        d.touched = true;
        xero.touch(d);
      }
  },
  async switch() {
    on = !on || chance() < 0.6;
    return (await choose(on ? { can_send: true, send_from: ago(60) } : { can_send: false }))
      .refused;
  },
  async reconnect() {
    if (chance() < 0.5) return;
    await sql(
      "update private.fin_links set status = 'disconnected', ended_at = now(), connection_id = null where id = $1",
      [link],
    );
    link = await connect(xero.org);
    on = true;
    return (await choose({ can_send: true, send_from: ago(60) })).refused;
  },
  /** Another organisation: what went to the first, or may have, goes to it only when a person says so. */
  async move() {
    await STEPS_OF.settle();
    await sql(
      "update private.fin_links set status = 'disconnected', ended_at = now(), connection_id = null where id = $1",
      [link],
    );
    xero = both[1 - both.indexOf(xero)];
    link = await connect(xero.org);
    on = true;
    return (await choose({ can_send: true, send_from: ago(60) })).refused;
  },
};
const WEIGHTS = {
  new: 5,
  approve: 2,
  withdraw: 1,
  edit: 1,
  void: 1,
  round: 5,
  press: 2,
  lost: 3,
  late: 2,
  night: 4,
  outage: 1,
  answer: 6,
  settle: 1,
  pay: 2,
  undo: 1,
  look: 1,
  there_approve: 3,
  there_pay: 4,
  there_unpay: 2,
  there_credit: 1,
  there_void: 1,
  there_edit: 1,
  there_number: 1,
  switch: 1,
  reconnect: 1,
  move: 0.5,
};
const DECK = Object.entries(WEIGHTS).flatMap(([k, w]) => Array(w * 2).fill(k));

// What must be true ------------------------------------------------------------------------------------------------------------------
function fail(what, p) {
  console.error(`XERO WALK FAILED (seed ${SEED}, step ${log.length}): ${what}`);
  if (p)
    console.error(
      JSON.stringify(
        { ...p, docs: docsOf(p).map((d) => ({ ...xero.show(d), by: d.by })) },
        null,
        1,
      ),
    );
  console.error(
    log
      .filter(
        (l) =>
          !p || l.includes(`#${p.n} `) || /round|night|lost|late|outage|switch|reconnect/.test(l),
      )
      .slice(-25)
      .join("\n"),
  );
  process.exit(1);
}
const told = async (p) =>
  ((await as(olive, "fin_bill_sending", { p_org: org, p_bill: p.bill }))?.problems ?? []).map(
    (x) => x.kind,
  );
async function check() {
  for (const p of papers) {
    if (!p.bill) continue;
    for (const [id] of await sql("select id from private.fin_link_sends where bill_id = $1", [
      p.bill,
    ])) {
      const mark = `TH-${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
      if (!p.marks.includes(mark)) p.marks.push(mark);
    }
    const docs = docsOf(p);
    // one that was typed in the first organisation and never joined is not known to be there
    const went = docsOf(p, both).filter((d) => d.who === "hub");
    if (went.length > 1 && !p.pressed) fail(`#${p.n} went to two organisations by itself`, p);
    if (docs.length > 1) fail(`#${p.n} is in Xero ${docs.length} times`, p);
    const [d] = docs;
    const s = await stateOf(p.bill);
    if (d?.by === "hub" && !d.touched && s?.sent_figures && s.state === "sent" && s.ours) {
      const want = Number(s.sent_figures.net) + Number(s.sent_figures.vat);
      if (Xero.sum(d).total !== want)
        fail(`#${p.n} went as ${want} and is ${Xero.sum(d).total} there`, p);
      for (const f of s.photos) {
        const there = [...d.files.keys()].some((k) => Number(/\d+/.exec(k)[0]) === f.n);
        if (f.state === "sent" && !there) fail(`#${p.n}: photo ${f.n} is said to be there`, p);
        if (f.state === "bad" && f.why === "gone" && !f.path.includes("gone"))
          fail(`#${p.n}: photo ${f.n} was given up`, p);
      }
      for (const [name, bytes] of d.files) {
        const page = Number(/\d+/.exec(name)[0]);
        if (new TextDecoder().decode(bytes.subarray(3)) !== p.pages[page - 1])
          fail(`#${p.n}: a photo of another bill`, p);
      }
    }
  }
}
/** After a night that read everything: money, worked out from both sides. */
async function money() {
  await STEPS_OF.settle();
  if ((await night()) !== "read") return;
  await sums();
  const problem = await one("select sent_problem from private.fin_links where id = $1", [link]);
  if (problem) fail(`the night read nothing: ${problem}`);
  for (const p of papers) {
    const s = await stateOf(p.bill);
    if (s?.state !== "sent") continue;
    const d = xero.docs.find((x) => x.id === s.external_id);
    if (
      s.there.status !==
      {
        DRAFT: "draft",
        AUTHORISED: "approved",
        PAID: "paid",
        VOIDED: "voided",
        DELETED: "deleted",
      }[d.Status]
    )
      fail(`#${p.n} is ${d.Status} there and we say ${s.there.status}`, p);
    if (p.credit || p.gone) continue;
    const rows = (
      await sql(
        "select method, amount_pence, in_books, id from private.fin_bill_payments where bill_id = $1 and reversed_at is null",
        [p.bill],
      )
    ).map(([method, a, b, id]) => ({ method, pence: Number(a), books: b, id }));
    const here = rows.reduce((t, r) => t + r.pence, 0);
    const from = rows.filter((r) => r.method === "xero").reduce((t, r) => t + r.pence, 0);
    const paid = Xero.sum(d).paid;
    const total = p.net + p.vat;
    if (here > total) fail(`#${p.n}: ${here} of ${total} paid here`, p);
    // one that a person sent to both has its payments of the first as well
    if (from > paid && docsOf(p, both).length < 2)
      fail(`#${p.n}: ${from} recorded from Xero, which has ${paid}`, p);
    const books = rows
      .filter((r) => r.books !== "f" && r.books !== false)
      .reduce((t, r) => t + r.pence, 0);
    const kinds = await told(p);
    if (
      paid > books &&
      !kinds.some((k) => ["payment_missing", "paid_there_owed_here", "removed_there"].includes(k))
    )
      fail(`#${p.n}: Xero has ${paid}, here ${books}, and nobody is told`, p);
    if (live(d) && Xero.sum(d).total !== total && !kinds.includes("differs"))
      fail(`#${p.n}: ${total} here, ${Xero.sum(d).total} there, and nobody is told`, p);
    if (!live(d) && !kinds.includes("removed_there"))
      fail(`#${p.n}: gone there, and nobody is told`, p);
  }
}

/** One pound once: what is to be paid, the cash flow and the costs of the months, from the papers and the payments that hold. */
async function sums() {
  const paid = Object.fromEntries(
    (
      await sql(
        "select bill_id, sum(amount_pence) from private.fin_bill_payments where organisation_id = $1 and reversed_at is null group by 1",
        [org],
      )
    ).map(([b, a]) => [b, Number(a)]),
  );
  const open = papers.filter((p) => p.bill && !p.gone);
  const owed = open
    .filter((p) => !p.credit)
    .reduce((t, p) => t + p.net + p.vat - (paid[p.bill] ?? 0), 0);
  const list = await as(olive, "fin_cash_flow", { p_org: org });
  const flow = list.moves.filter((m) => m.source_kind === "bill").reduce((t, m) => t - m.pence, 0);
  if (flow !== owed) fail(`${owed} is to be paid, and the cash flow has ${flow}`);
  const [[due]] = await pool.transaction(async (q) => {
    await q(
      "select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)",
      [JSON.stringify({ sub: olive, role: "authenticated", aal: "aal2" })],
    );
    return (
      await q(
        "select coalesce(sum(left_pence) filter (where not is_credit), 0) from public.fin_bills($1, null, current_date, current_date, 'owed')",
        [org],
      )
    ).rows;
  });
  if (Number(due) !== owed) fail(`${owed} is to be paid, and the list has ${due}`);
  const costs = open.reduce((t, p) => t + (p.credit ? -p.net : p.net), 0);
  const [[booked]] = await sql(
    "select coalesce(sum(c.pence), 0) from generate_series(date_trunc('month', current_date) - interval '3 months', date_trunc('month', current_date), interval '1 month') m cross join lateral private.fin_cost_rows($1, $2, m::date) c",
    [org, house],
  );
  if (Number(booked) !== costs) fail(`the costs are ${costs}, and the months have ${booked}`);
}

/** 300 bills ticked at once, with 1,000 calls a day and 60 a minute: how many days, and does the night still read? */
async function many() {
  for (let i = 0; i < 300; i++) await enter(await paper(), "approved");
  const sent = [];
  for (let d = 1; sent.at(-1) !== 300; d++) {
    if (d > 7) fail(`after a week ${sent.at(-1)} of 300 went`);
    xero.day = 1000;
    for (let r = 0; r < 96; r++) {
      xero.minute = 60;
      // the pause of two hours is eight rounds of a quarter of an hour
      if ((await round()) === "day") {
        r += 7;
        await sql("update private.fin_links set send_until = null where id = $1", [link]);
      }
      // what Xero asks is answered, so that only the calls count
      for (const p of papers) await STEPS_OF.answer(p);
    }
    const left = xero.day;
    if ((await night()) !== "read") fail(`the night of day ${d} could not read`);
    const problem = await one("select sent_problem from private.fin_links where id = $1", [link]);
    if (problem) fail(`the night of day ${d}: ${problem}`);
    await check();
    sent.push(
      Number(
        await one(
          "select count(*) from private.fin_link_sends where link_id = $1 and state = 'sent'",
          [link],
        ),
      ),
    );
    console.log(`day ${d}: ${sent.at(-1)} are there, ${left} calls were left for the night`);
  }
  console.log(`XERO WALK PASSED (300 bills, ${sent.length} days)`);
  process.exit(0);
}
if (process.argv[4] === "many") await many();

const done = {};
for (let i = 1; i <= STEPS; i++) {
  const k = pick(DECK);
  const p = k === "new" ? null : pick(papers.slice(-14));
  if (k !== "new" && !p) continue;
  let said;
  try {
    said = await STEPS_OF[k](p);
  } catch (e) {
    log.push(`${i} ${k} ${p ? `#${p.n} ` : ""}`);
    fail(e.stack, p);
  }
  log.push(`${i} ${k} ${p ? `#${p.n} ` : ""}${said ?? ""}`);
  if (process.env.WALK_LOG) console.log(log.at(-1));
  done[k] = (done[k] ?? 0) + 1;
  await check();
  if (i % 20 === 0) await money();
}
const states = Object.fromEntries(
  await sql(
    "select state || coalesce(' ' || reason, ''), count(*) from private.fin_link_sends where organisation_id = $1 group by 1 order by 1",
    [org],
  ),
);
console.log(JSON.stringify({ papers: papers.length, calls: xero.calls, states }));
console.log(`XERO WALK PASSED (${STEPS} steps, seed ${SEED})`);
process.exit(0);
