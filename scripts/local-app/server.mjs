// The local stand-in for a Supabase project's API: /rest/v1, /auth/v1 and /storage/v1 on one
// port of 127.0.0.1, in front of the scripts/db-local database. LOCAL TEST ONLY (README.md).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Auth, AuthError } from "./auth.mjs";
import { PgError, Pool } from "./pg.mjs";
import {
  RestError,
  errorResponse,
  impersonate,
  loadSchema,
  plan,
  run,
  statusFor,
} from "./rest.mjs";
import { Storage, StorageError } from "./storage.mjs";

const need = (name) => {
  if (!process.env[name]) throw new Error(`${name} is not set; use scripts/local-app/start.sh`);
  return process.env[name];
};
const PORT = Number(need("LOCAL_API_PORT"));
const RUN_DIR = need("LOCAL_APP_RUN_DIR");
const PUBLISHABLE_KEY = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const database = {
  socketDir: path.join(need("TAVENTRA_DB_DIR"), "run"),
  port: need("TAVENTRA_DB_PORT"),
};
const LOG_FILE = path.join(RUN_DIR, "requests.jsonl");

const restPool = new Pool({
  ...database,
  user: "authenticator",
  size: Number(process.env.LOCAL_API_POOL ?? 10),
});
const adminPool = new Pool({ ...database, user: "supabase_admin", size: 5 });
const auth = new Auth(adminPool, `http://127.0.0.1:${PORT}/auth/v1`);
const storage = new Storage(path.join(RUN_DIR, "storage"));
storage.bucket = async (name) => {
  const { rows } = await adminPool.transaction((query) =>
    query(
      "select file_size_limit, array_to_json(allowed_mime_types) from storage.buckets where id = $1",
      [name],
    ),
  );
  if (!rows[0]) throw new StorageError(404, "Bucket not found", "Bucket not found");
  return { limit: Number(rows[0][0] ?? 0), types: JSON.parse(rows[0][1] ?? "null") };
};
let schema = await loadSchema(adminPool);

// Faults: { action_centre: { mode: "timeout", ms: 0 } } — by function or table name.
const MODES = ["fail", "timeout", "hang", "slow"];
const faults = new Map();
const hanging = new Set();
function setFault(name, mode, ms = 3000) {
  if (!MODES.includes(mode)) throw new Error(`fault mode must be one of ${MODES.join(", ")}`);
  if (!schema.functions.has(name) && !schema.relations.has(name))
    throw new Error(`no public function or table is called "${name}"`);
  faults.set(name, { mode, ms: Number(ms) || 3000 });
}
if (process.env.LOCAL_APP_FAULT) setFault(...process.env.LOCAL_APP_FAULT.split(":"));

const log = (entry) => fs.appendFileSync(LOG_FILE, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
const round = (n) => Math.round((n ?? 0) * 10) / 10;

const readBody = async (request) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
};

const ANON = { role: "anon" };

/** As the Supabase gateway: the publishable key alone means anon. */
function claimsFrom(headers) {
  const token = /^Bearer (.+)$/i.exec(headers.authorization ?? "")?.[1];
  if (!token || token === PUBLISHABLE_KEY) return { claims: ANON, token: null };
  const claims = auth.verify(token);
  if (!claims) throw new RestError(401, "PGRST301", "JWT is expired or its signature is not valid");
  return { claims, token };
}

async function rest(request, url, body, entry, timing) {
  let anonymous = true;
  try {
    const { claims } = claimsFrom(request.headers);
    anonymous = claims.role === "anon";
    entry.user = claims.email;
    const resource = decodeURIComponent(url.pathname.slice("/rest/v1/".length));
    entry.type = resource.startsWith("rpc/") ? "rpc" : "table";
    entry.name = resource.replace(/^rpc\//, "");

    const fault = faults.get(entry.name);
    if (fault) entry.fault = fault.mode;
    if (fault?.mode === "fail")
      throw new PgError({ C: "XX000", M: `Injected fault: ${entry.name} failed` });
    if (fault?.mode === "hang") {
      await new Promise((resolve) => hanging.add(resolve));
      throw new PgError({
        C: "57P01",
        M: `Injected fault: ${entry.name} hung until it was released`,
      });
    }

    const input = {
      method: request.method,
      resource,
      searchParams: url.searchParams,
      headers: request.headers,
      body: body.toString("utf8"),
    };
    let planned;
    try {
      planned = plan(schema, input);
    } catch (error) {
      // A migration may have been applied since the cache was read: look again once.
      if (!/^PGRST20[0245]$/.test(error.code ?? "")) throw error;
      schema = await loadSchema(adminPool);
      planned = plan(schema, input);
    }
    // "timeout" runs into the role's own statement_timeout, holding a connection as live;
    // "slow" adds to the call's time before it runs, outside the timeout.
    if (fault?.mode === "slow") await new Promise((resolve) => setTimeout(resolve, fault.ms));
    const before = fault?.mode === "timeout" ? (query) => query("select pg_sleep(60)") : null;
    const context = {
      method: request.method,
      path: `/${resource}`,
      headers: safeHeaders(request.headers),
    };
    const answer = await run(restPool, schema, planned, claims, context, timing, before);
    return {
      status: answer.status,
      headers: { ...answer.headers, "content-type": "application/json; charset=utf-8" },
      text: answer.text,
    };
  } catch (error) {
    const { status, body: json } = errorResponse(error, anonymous);
    entry.error = json.code;
    if (json.code === "LOCAL501")
      console.error(`UNSUPPORTED ${request.method} ${url.pathname}${url.search}: ${json.message}`);
    return {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
      text: JSON.stringify(json),
    };
  }
}

/** What database functions may read through request.headers; never the token. */
const safeHeaders = (headers) =>
  Object.fromEntries(
    Object.entries(headers).filter(([k]) => !["authorization", "apikey", "cookie"].includes(k)),
  );

async function authRequest(request, url, body, entry, timing) {
  const target = url.pathname.slice("/auth/v1/".length);
  Object.assign(entry, { type: "auth", name: target.replace(/[0-9a-f-]{36}/, ":id") });
  if (target === "token") entry.name += ` ${url.searchParams.get("grant_type")}`;
  try {
    const { status, json } = await auth.handle({
      method: request.method,
      path: target,
      searchParams: url.searchParams,
      body: body.toString("utf8"),
      token: /^Bearer (.+)$/i.exec(request.headers.authorization ?? "")?.[1],
      timing,
    });
    return {
      status,
      headers: { "content-type": "application/json" },
      text: json ? JSON.stringify(json) : null,
    };
  } catch (error) {
    if (!(error instanceof AuthError)) throw error;
    entry.error = error.code;
    if (error.status === 501)
      console.error(`UNSUPPORTED ${request.method} ${url.pathname}: ${error.message}`);
    return {
      status: error.status,
      headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" },
      text: JSON.stringify({ code: error.code, message: error.message }),
    };
  }
}

async function storageRequest(request, url, body, entry, timing) {
  const target = decodeURIComponent(url.pathname.slice("/storage/v1/".length));
  Object.assign(entry, { type: "storage", name: target.split("/").slice(0, 3).join("/") });
  try {
    if (request.method === "GET" && target.startsWith("object/sign/")) {
      const { type, bytes } = storage.open(
        target.slice("object/sign/".length),
        url.searchParams.get("token"),
      );
      return { status: 200, headers: { "content-type": type }, text: bytes };
    }
    const { claims } = claimsFrom(request.headers);
    entry.user = claims.email;
    const json = await restPool.transaction(
      async (query) => {
        await impersonate(query, schema, claims, {
          method: request.method,
          path: `/${target}`,
          headers: {},
        });
        const headers = request.headers;
        const upload = !/^object\/(sign|list)\//.test(target) && request.method === "POST";
        return storage.handle(query, {
          method: request.method,
          path: target,
          headers,
          body: upload ? body : body.toString("utf8"),
          claims,
        });
      },
      { timing },
    );
    return {
      status: 200,
      headers: { "content-type": "application/json" },
      text: JSON.stringify(json),
    };
  } catch (error) {
    let { status, message, error: code } = error;
    if (error instanceof PgError) {
      status = error.code === "23505" ? 409 : statusFor(error.code, false);
      code = error.code === "23505" ? "Duplicate" : error.code;
    } else if (error instanceof RestError) code = error.code;
    else if (!(error instanceof StorageError)) throw error;
    entry.error = code;
    if (status === 501) console.error(`UNSUPPORTED ${request.method} ${url.pathname}: ${message}`);
    // The Storage API answers 400 and puts the real status in the body.
    return {
      status: 400,
      headers: { "content-type": "application/json" },
      text: JSON.stringify({ statusCode: String(status), error: code, message }),
    };
  }
}

/** The Edge Function applicant-file: its real code, with the service role's two functions and this stand-in's storage. */
async function applicantFile(request, url, body, entry, timing) {
  Object.assign(entry, { type: "function", name: "applicant-file" });
  const { handleFile } = await import("../../supabase/functions/_shared/applicant-file/handler.ts");
  const service = { role: "service_role" };
  const as = (work) =>
    restPool.transaction(
      async (query) => {
        await impersonate(query, schema, service, { method: "POST", path: "/", headers: {} });
        return work(query);
      },
      { timing },
    );
  const answer = await handleFile(
    new Request(url, {
      method: request.method,
      headers: Object.fromEntries(
        Object.entries(request.headers).filter(([k]) => /^(x-|content-)/.test(k)),
      ),
      body: request.method === "POST" ? body : undefined,
    }),
    {
      claim: async (ticket) =>
        JSON.parse(
          (await as((q) => q("select public.applicant_file_claim($1)", [ticket]))).rows[0][0] ??
            "null",
        ),
      upload: (path, bytes) =>
        as((q) =>
          storage.handle(q, {
            method: "POST",
            path: `object/applicant-files/${path}`,
            headers: { "content-type": "application/pdf" },
            body: Buffer.from(bytes),
            claims: service,
          }),
        ),
      stored: (id) => as((q) => q("select public.applicant_file_stored($1)", [id])),
      log: () => {},
    },
  );
  return {
    status: answer.status,
    headers: { "content-type": "application/json" },
    text: await answer.text(),
  };
}

/** The Edge Function fin-accounts: its real code, with the practice Xero only. Nothing goes out to a network. */
async function finAccounts(request, url, body, entry, timing) {
  Object.assign(entry, { type: "function", name: "fin-accounts" });
  const { handleAccounts } =
    await import("../../supabase/functions/_shared/fin-accounts/handler.ts");
  const rpcAs = (claims) => async (name, args) => {
    const given = Object.entries(args);
    const text = given.map(([, v]) =>
      v === null || typeof v !== "object"
        ? v === null
          ? null
          : String(v)
        : // an array of the database, not a list in JSON
          ["fin_link_keep_start", "fin_send_next", "fin_send_now"].includes(name) &&
            Array.isArray(v) &&
            typeof v[0] !== "object"
          ? `{${v.join(",")}}`
          : JSON.stringify(v),
    );
    const list = given.map(([k], i) => `${k} => $${i + 1}`).join(", ");
    try {
      const rows = await restPool.transaction(
        async (query) => {
          await impersonate(query, schema, claims, { method: "POST", path: "/", headers: {} });
          return (
            await query(
              name === "fin_link_take_key"
                ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.${name}(${list}) x`
                : `select to_jsonb(public.${name}(${list}))`,
              text,
            )
          ).rows;
        },
        { timing },
      );
      return { data: JSON.parse(rows[0][0] ?? "null"), error: null };
    } catch (error) {
      return { data: null, error: { code: error.code, message: error.message } };
    }
  };
  const answer = await handleAccounts(
    new Request(url, {
      method: request.method,
      headers: { authorization: request.headers.authorization ?? "" },
      body: request.method === "POST" ? body : undefined,
    }),
    {
      user: async (token) => auth.verify(token)?.sub ?? null,
      asUser: (token) => rpcAs(auth.verify(token)),
      asService: () => rpcAs({ role: "service_role" }),
      xero: null,
      siteUrl: null,
      transport: async () => {
        throw new Error("no network here");
      },
      photo: async (path) => {
        const file = storage.file("bill-files", path);
        // a seeded photo without a file: the practice keeps nothing of it
        if (!fs.existsSync(file)) return null;
        return {
          type: fs.readFileSync(`${file}.type`, "utf8"),
          bytes: new Uint8Array(fs.readFileSync(file)),
        };
      },
      log: (fields) => console.log(JSON.stringify(fields)),
    },
  );
  entry.status = answer.status;
  return {
    status: answer.status,
    headers: { "content-type": "application/json" },
    text: await answer.text(),
  };
}

/** /__local/*: used by ctl.mjs and by preload.mjs in the app's server. */
async function control(request, url, body) {
  const action = url.pathname.slice("/__local/".length);
  const json = body.length ? JSON.parse(body) : {};
  if (request.method === "GET" && action === "health")
    return { ok: true, faults: Object.fromEntries(faults) };
  if (request.method !== "POST") return null;
  if (action === "page") log({ kind: "page", ...json });
  else if (action === "fault") {
    if (json.clear) faults.clear();
    else setFault(json.name, json.mode, json.ms);
    if (json.clear) {
      hanging.forEach((release) => release());
      hanging.clear();
    }
  } else if (action === "reload") schema = await loadSchema(adminPool);
  else if (action === "reset-log") fs.writeFileSync(LOG_FILE, "", { mode: 0o600 });
  else return null;
  return { ok: true, faults: Object.fromEntries(faults) };
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${PORT}`);
  const send = ({ status, headers = {}, text = null }) => {
    const bytes = text === null ? null : Buffer.from(text);
    response.writeHead(status, {
      ...headers,
      ...(bytes ? { "content-length": bytes.length } : {}),
      "access-control-allow-origin": request.headers.origin ?? "*",
      "access-control-expose-headers": "content-range, x-supabase-api-version",
      vary: "origin",
    });
    response.end(request.method === "HEAD" ? null : bytes);
    return bytes?.length ?? 0;
  };
  try {
    if (request.method === "OPTIONS")
      return send({
        status: 204,
        headers: {
          "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS",
          "access-control-allow-headers": request.headers["access-control-request-headers"] ?? "*",
        },
      });
    const body = await readBody(request);
    if (url.pathname.startsWith("/__local/")) {
      // Only programs on this machine that are not web pages: browsers always send one of these.
      const fromBrowser = request.headers.origin || request.headers["sec-fetch-site"];
      let json = null;
      try {
        json = fromBrowser ? null : await control(request, url, body);
      } catch (error) {
        return send({ status: 400, text: JSON.stringify({ error: error.message }) });
      }
      return send({
        status: json ? 200 : 404,
        text: JSON.stringify(json ?? { error: "not found" }),
      });
    }

    const service = {
      "/rest/v1/": rest,
      "/auth/v1/": authRequest,
      "/storage/v1/": storageRequest,
      "/functions/v1/applicant-file": applicantFile,
      "/functions/v1/fin-accounts": finAccounts,
    };
    const handler = Object.entries(service).find(([prefix]) =>
      url.pathname.startsWith(prefix),
    )?.[1];
    if (!handler) {
      console.error(`UNSUPPORTED ${request.method} ${url.pathname}`);
      return send({
        status: 501,
        text: JSON.stringify({ message: "Not part of the local stand-in" }),
      });
    }
    const started = performance.now();
    const at = Date.now();
    const timing = {};
    const entry = {
      kind: "call",
      at,
      page: request.headers["x-local-page"] ?? null,
      method: request.method,
    };
    const answer = await handler(request, url, body, entry, timing);
    const bytes = send(answer);
    log({
      ...entry,
      status: answer.status,
      ms: round(performance.now() - started),
      dbMs: round(timing.dbMs),
      waitMs: round(timing.waitMs),
      bytes,
    });
  } catch (error) {
    console.error(`FAILED ${request.method} ${url.pathname}`, error);
    if (!response.headersSent)
      send({ status: 500, text: JSON.stringify({ message: "local server error" }) });
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`local-app: API on http://127.0.0.1:${PORT}`));
