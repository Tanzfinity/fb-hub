#!/usr/bin/env node
// Checks the running Supabase stand-in through the real supabase-js client. LOCAL TEST ONLY.
//   node scripts/local-app/check.mjs
// It adds and removes a few rows of its own and clears any fault at the end.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createClient } from "@supabase/supabase-js";
import { totp } from "./auth.mjs";

const runDir = process.env.LOCAL_APP_RUN_DIR ?? `${process.env.TAVENTRA_DB_DIR}-app`;
const people = JSON.parse(fs.readFileSync(path.join(runDir, "users.json"), "utf8"));
const API = `http://127.0.0.1:${process.env.LOCAL_API_PORT ?? Number(process.env.LOCAL_APP_PORT ?? 3100) + 1}`;
const KEY = "sb_publishable_local_stand_in_only";
const client = () =>
  createClient(API, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const signIn = async (key) => {
  const person = people.find((p) => p.key === key);
  const supabase = client();
  const { error } = await supabase.auth.signInWithPassword({
    email: person.email,
    password: person.password,
  });
  assert.ifError(error);
  return { supabase, person };
};
const ok = async (query) => {
  const result = await query;
  assert.equal(result.error, null, JSON.stringify(result.error));
  return result;
};
const control = (action, body) =>
  fetch(`${API}/__local/${action}`, { method: "POST", body: JSON.stringify(body) });

let passed = 0;
let failed = 0;
const check = async (name, work) => {
  try {
    await work();
    passed++;
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${error.stack.split("\n").slice(0, 4).join("\n      ")}`);
  }
};

const { supabase: owner } = await signIn("owner");
const org = (await ok(owner.from("organisations").select("id").eq("slug", "oakmere-demo").single()))
  .data.id;
const locations = (await ok(owner.from("locations").select("id, name").order("name"))).data;
const house = locations.find((l) => l.name === "Oakmere House").id;

const levels = {};
await check("everyone can sign in; workspace_context answers for their business only", async () => {
  for (const p of people) {
    const { supabase } = await signIn(p.key);
    const { data } = await ok(supabase.rpc("workspace_context", { p_slug: p.business }));
    assert.equal(data.organisation.slug, p.business);
    levels[p.key] = data.workspace_level;
    const other = p.business === "harbour-inn" ? "oakmere-demo" : "harbour-inn";
    const hidden = await ok(supabase.rpc("workspace_context", { p_slug: other }));
    assert.equal(hidden.data?.organisation ?? null, null);
  }
});
await check("every seeded role holds exactly its template's permissions", async () => {
  const keys = async (table, column, value) =>
    (await ok(owner.from(table).select("permission_key").eq(column, value))).data
      .map((r) => r.permission_key)
      .sort();
  for (const role of (await ok(owner.from("roles").select("id, key").eq("organisation_id", org)))
    .data) {
    const template = await keys("role_template_permissions", "role_key", role.key);
    assert.ok(template.length > 0, `${role.key} has an empty template`);
    assert.deepEqual(await keys("role_permissions", "role_id", role.id), template, role.key);
  }
});

await check("no session: tables refuse the anon role", async () => {
  const { error, status } = await client().from("shifts").select("id");
  assert.equal(error.code, "42501");
  assert.equal(status, 401);
});
await check("a forged or altered token is refused", async () => {
  const { data } = await owner.auth.getSession();
  const [head, body, signature] = data.session.access_token.split(".");
  const claims = JSON.parse(Buffer.from(body, "base64url"));
  const forged = Buffer.from(JSON.stringify({ ...claims, role: "service_role" })).toString(
    "base64url",
  );
  const response = await fetch(`${API}/rest/v1/shifts?select=id`, {
    headers: { apikey: KEY, authorization: `Bearer ${head}.${forged}.${signature}` },
  });
  assert.equal(response.status, 401);
});
await check("a member of another business reads nothing from this one", async () => {
  const { supabase } = await signIn("other-business-owner");
  for (const table of ["shifts", "memberships", "spa_bookings", "tasks"]) {
    const { count } = await ok(
      supabase.from(table).select("id", { count: "exact", head: true }).eq("organisation_id", org),
    );
    assert.equal(count, 0, table);
  }
});

await check(
  "answers stop at 1,000 rows; count=exact sees them all; range pages through",
  async () => {
    const { data, count } = await ok(
      owner.from("audit_logs").select("id", { count: "exact" }).order("id"),
    );
    assert.ok(count > 1000, `only ${count} audit rows to test with`);
    assert.equal(data.length, 1000);
    const next = await ok(owner.from("audit_logs").select("id").order("id").range(1000, 1009));
    assert.equal(next.data.length, Math.min(10, count - 1000));
    assert.ok(!data.some((r) => r.id === next.data[0].id));
  },
);
await check("embeds: to-one, to-many, !inner with a filter on the embedded table", async () => {
  const items = (
    await ok(
      owner
        .from("handover_items")
        .select("id, h:handovers!inner(location_id)")
        .eq("h.location_id", house),
    )
  ).data;
  assert.ok(items.length > 0 && items.every((i) => i.h.location_id === house));
  const parents = (
    await ok(owner.from("handovers").select("id, handover_items(id, kind)").limit(5))
  ).data;
  assert.ok(parents.length > 0 && parents.every((p) => Array.isArray(p.handover_items)));
  const ids = (await ok(owner.from("handover_items").select("id").eq("handover_id", parents[0].id)))
    .data;
  assert.equal(parents[0].handover_items.length, ids.length);
});
await check(
  "filters: in, not in, or with nested and, is null, contains, gte, order nulls last",
  async () => {
    const all = (
      await ok(
        owner.from("shifts").select("id, status, membership_id, starts_at").limit(1000).order("id"),
      )
    ).data;
    const some = all.slice(0, 3).map((s) => s.id);
    assert.equal((await ok(owner.from("shifts").select("id").in("id", some))).data.length, 3);
    assert.equal((await ok(owner.from("shifts").select("id").in("id", []))).data.length, 0);
    const named = await ok(
      owner.from("departments").select("name").in("name", ["Front of house", 'a "b", (c)']),
    );
    assert.ok(named.data.length > 0 && named.data.every((d) => d.name === "Front of house"));
    const drafts = (
      await ok(owner.from("shifts").select("status").not("status", "in", "(published)"))
    ).data;
    assert.ok(drafts.every((s) => s.status !== "published"));
    const at = all[1].starts_at;
    const either = (
      await ok(
        owner
          .from("shifts")
          .select("id, membership_id, starts_at")
          .or(`membership_id.is.null,and(starts_at.eq.${at},id.eq.${all[1].id})`)
          .limit(1000),
      )
    ).data;
    assert.ok(either.some((s) => s.id === all[1].id));
    assert.ok(either.every((s) => s.membership_id === null || s.id === all[1].id));
    const tasks = (
      await ok(owner.from("tasks").select("due_at").order("due_at", { nullsFirst: false }))
    ).data;
    const firstNull = tasks.findIndex((t) => t.due_at === null);
    assert.ok(firstNull < 0 || tasks.slice(firstNull).every((t) => t.due_at === null));
    await ok(
      owner.from("reg_items").select("id, categories").contains("categories", ["food_safety"]),
    );
    const person = all.find((s) => s.membership_id).membership_id;
    const path = `membership_id.eq.${person},published_version->>membership_id.eq.${person}`;
    assert.ok((await ok(owner.from("shifts").select("id").or(path))).data.length > 0);
  },
);
await check("single() on no rows is 406 PGRST116; maybeSingle() is null", async () => {
  const nobody = "00000000-0000-4000-8000-000000000000";
  const one = await owner.from("tasks").select("id").eq("id", nobody).single();
  assert.equal(one.status, 406);
  assert.equal(one.error.code, "PGRST116");
  assert.equal(
    (await ok(owner.from("tasks").select("id").eq("id", nobody).maybeSingle())).data,
    null,
  );
});
await check(
  "writes: insert, update, upsert, delete, with and without the row returned",
  async () => {
    const name = `Local check ${Date.now()}`;
    const made = (
      await ok(
        owner
          .from("rota_tags")
          .insert({ organisation_id: org, name })
          .select("id, name, colour")
          .single(),
      )
    ).data;
    assert.deepEqual([made.name, made.colour], [name, "slate"]);
    const twice = await owner.from("rota_tags").insert({ organisation_id: org, name });
    assert.deepEqual([twice.status, twice.error.code], [409, "23505"]);
    const quiet = await ok(owner.from("rota_tags").update({ colour: "teal" }).eq("id", made.id));
    assert.deepEqual([quiet.data, quiet.status], [null, 204]);
    assert.equal(
      (await ok(owner.from("rota_tags").select("colour").eq("id", made.id).single())).data.colour,
      "teal",
    );
    assert.equal(
      (await ok(owner.from("rota_tags").delete().eq("id", made.id).select("id"))).data.length,
      1,
    );
    assert.equal((await ok(owner.from("rota_tags").select("id").eq("id", made.id))).data.length, 0);

    const days = ["2031-01-01", "2031-01-02"].map((holiday_on) => ({
      organisation_id: org,
      holiday_on,
      name,
    }));
    const upsert = (rows) =>
      owner
        .from("bank_holidays")
        .upsert(rows, { onConflict: "organisation_id,holiday_on", ignoreDuplicates: true })
        .select("holiday_on");
    assert.equal((await ok(upsert(days.slice(0, 1)))).data.length, 1);
    assert.deepEqual((await ok(upsert(days))).data, [{ holiday_on: "2031-01-02" }]);
    await ok(owner.from("bank_holidays").delete().eq("name", name));
  },
);
await check("a write the role may not make is refused (staff adding a rota tag)", async () => {
  const { supabase } = await signIn("staff");
  const { error, status } = await supabase
    .from("rota_tags")
    .insert({ organisation_id: org, name: "No" });
  assert.deepEqual([status, error.code], [403, "42501"]);
});
await check(
  "unknown functions, tables and columns fail; unsupported syntax is 501, never empty",
  async () => {
    assert.equal((await owner.rpc("no_such_function", {})).error.code, "PGRST202");
    assert.equal((await owner.from("no_such_table").select("id")).error.code, "PGRST205");
    assert.equal((await owner.from("tasks").select("no_such_column")).error.code, "42703");
    for (const query of [
      owner.from("tasks").select("id").textSearch("title", "x"),
      owner.from("tasks").select("id.count()"),
      owner.from("tasks").select("id", { count: "planned" }),
      owner.from("tasks").select("id").csv(),
    ]) {
      const { error, status, data } = await query;
      assert.equal(status, 501);
      assert.equal(error.code, "LOCAL501");
      assert.equal(data, null);
    }
  },
);

await check("faults: fail, a real 8-second statement timeout (57014), slow, clear", async () => {
  const call = () => owner.rpc("action_centre", { p_org: org });
  const timed = async () => {
    const started = performance.now();
    const result = await call();
    return { ...result, ms: performance.now() - started };
  };
  try {
    await control("fault", { name: "action_centre", mode: "fail" });
    assert.equal((await call()).status, 500);
    await control("fault", { name: "action_centre", mode: "timeout" });
    const late = await timed();
    assert.equal(late.error.code, "57014");
    assert.ok(late.ms > 7900 && late.ms < 9500, `${late.ms} ms`);
    await control("fault", { name: "action_centre", mode: "slow", ms: 1000 });
    assert.ok((await timed()).ms > 1000);
    await control("fault", { name: "action_centre", mode: "hang" });
    const hung = call().then((result) => result);
    assert.equal(
      await Promise.race([hung, new Promise((r) => setTimeout(r, 500, "waiting"))]),
      "waiting",
    );
    await control("fault", { clear: true });
    assert.equal((await hung).status, 500);
  } finally {
    await control("fault", { clear: true });
  }
  const { error } = await call();
  assert.notEqual(error?.code, "57014");
});

await check(
  "Auth: wrong password, claims verified locally, getUser, refresh, sign-out",
  async () => {
    const wrong = await client().auth.signInWithPassword({
      email: people[0].email,
      password: "not-the-password",
    });
    assert.equal(wrong.error.code, "invalid_credentials");
    const { supabase, person } = await signIn("staff");
    const claims = (await ok(supabase.auth.getClaims())).data.claims;
    assert.equal(claims.email, person.email);
    assert.equal(claims.aal, "aal1");
    assert.equal((await ok(supabase.auth.getUser())).data.user.email, person.email);
    await ok(supabase.auth.refreshSession());
    await ok(supabase.from("shifts").select("id").limit(1));
    const token = (await supabase.auth.getSession()).data.session.access_token;
    await supabase.auth.signOut();
    assert.ok((await client().auth.getUser(token)).error);
  },
);
await check("Auth: an authenticator app raises the session to aal2, then is removed", async () => {
  const { supabase } = await signIn("spa-therapist");
  const factor = (await ok(supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "check" })))
    .data;
  const bad = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: "abcdef" });
  assert.ok(bad.error);
  await ok(
    supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }),
  );
  assert.equal((await ok(supabase.auth.getClaims())).data.claims.aal, "aal2");
  const again = (await signIn("spa-therapist")).supabase;
  const level = (await ok(again.auth.mfa.getAuthenticatorAssuranceLevel())).data;
  assert.deepEqual([level.currentLevel, level.nextLevel], ["aal1", "aal2"]);
  await ok(supabase.auth.mfa.unenroll({ factorId: factor.id }));
});
await check("Storage: RLS decides uploads and links; a signed link serves the bytes", async () => {
  const { supabase: outsider } = await signIn("other-business-owner");
  const name = `${org}/${house}/local-check-${Date.now()}.jpg`;
  const file = new Blob([new Uint8Array([255, 216, 255, 224, 1, 2, 3])], { type: "image/jpeg" });
  assert.ok(
    (await outsider.storage.from("evidence").upload(name, file, { contentType: "image/jpeg" }))
      .error,
  );
  await ok(owner.storage.from("evidence").upload(name, file, { contentType: "image/jpeg" }));
  const link = (await ok(owner.storage.from("evidence").createSignedUrl(name, 60))).data.signedUrl;
  const served = await fetch(link);
  assert.equal(served.status, 200);
  assert.equal((await served.arrayBuffer()).byteLength, 7);
  assert.notEqual((await fetch(link.replace("token=", "token=x"))).status, 200);
  assert.ok((await outsider.storage.from("evidence").createSignedUrl(name, 60)).error);
  const many = (await ok(outsider.storage.from("evidence").createSignedUrls([name], 60))).data;
  assert.ok(many[0].error && !many[0].signedUrl);
});

console.log("\nworkspace level by person:", levels);
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
