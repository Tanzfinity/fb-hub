// Taventra Hub · applicant-file Edge Function: the one PDF of somebody who applies for a job.
// Deploy with JWT verification off: applicants have no account. The function trusts nothing in a request; the one-time
// ticket from public.job_public_apply is claimed through public.applicant_file_claim (service role only, once, 15 minutes),
// which also gives the path. Everything else is in ../_shared/applicant-file/handler.ts, where it is tested.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { handleFile } from "../_shared/applicant-file/handler.ts";

function serviceKey(): string | undefined {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

Deno.serve((req) => {
  const db = () => {
    const url = Deno.env.get("SUPABASE_URL");
    const key = serviceKey();
    if (!url || !key) throw new Error("config");
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  };
  return handleFile(req, {
    claim: async (ticket) => {
      const { data, error } = await db().rpc("applicant_file_claim", { p_ticket: ticket });
      if (error) throw error;
      return data;
    },
    upload: async (path, bytes) => {
      const { error } = await db()
        .storage.from("applicant-files")
        .upload(path, bytes, { contentType: "application/pdf", upsert: false });
      if (error) throw error;
    },
    stored: async (id) => {
      const { error } = await db().rpc("applicant_file_stored", { p_id: id });
      if (error) throw error;
    },
    log: (fields) => console.log(JSON.stringify(fields)),
  });
});
