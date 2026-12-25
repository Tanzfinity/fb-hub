// A stand-in for Supabase Auth: password sign-in, refresh, the user, sign-out and authenticator
// apps (TOTP). LOCAL TEST ONLY. Everything else answers 501 (error_code local_not_supported).
// Tokens are real ES256 JWTs; the signing key is made when the server starts and never saved,
// so sessions end when it restarts.
import crypto from "node:crypto";

const TOKEN_SECONDS = 3600;

export class AuthError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}

const b64 = (value) => Buffer.from(value).toString("base64url");
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(text) {
  let bits = "";
  for (const c of text) bits += BASE32.indexOf(c).toString(2).padStart(5, "0");
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}

/** RFC 6238, 30 seconds, 6 digits, SHA-1: what authenticator apps use. */
export function totp(secret, step = Math.floor(Date.now() / 30_000)) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export class Auth {
  constructor(pool, issuer) {
    this.pool = pool;
    this.issuer = issuer;
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = privateKey;
    this.publicKey = publicKey;
    this.kid = crypto.randomUUID();
    this.jwks = {
      keys: [
        {
          ...publicKey.export({ format: "jwk" }),
          alg: "ES256",
          use: "sig",
          key_ops: ["verify"],
          ext: true,
          kid: this.kid,
        },
      ],
    };
  }

  sign(claims) {
    const input = `${b64(JSON.stringify({ alg: "ES256", kid: this.kid, typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
    const signature = crypto.sign("sha256", Buffer.from(input), {
      key: this.privateKey,
      dsaEncoding: "ieee-p1363",
    });
    return `${input}.${signature.toString("base64url")}`;
  }

  /** The claims of a valid token, or null. */
  verify(token) {
    const [head, body, signature] = (token ?? "").split(".");
    if (!signature) return null;
    try {
      if (JSON.parse(Buffer.from(head, "base64url")).alg !== "ES256") return null;
      const genuine = crypto.verify(
        "sha256",
        Buffer.from(`${head}.${body}`),
        { key: this.publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      );
      const claims = JSON.parse(Buffer.from(body, "base64url"));
      return genuine && claims.exp > Date.now() / 1000 ? claims : null;
    } catch {
      return null;
    }
  }

  transaction(work, timing) {
    // As the superuser: supabase_auth_admin may not use pgcrypto here (the real Auth service
    // checks passwords in its own code).
    return this.pool.transaction(work, { timing });
  }

  async user(query, userId) {
    const { rows } = await query(
      `select json_build_object('id', u.id, 'aud', u.aud, 'role', u.role, 'email', u.email,
         'email_confirmed_at', u.email_confirmed_at, 'confirmed_at', u.confirmed_at, 'phone', coalesce(u.phone, ''),
         'last_sign_in_at', u.last_sign_in_at, 'app_metadata', coalesce(u.raw_app_meta_data, '{}'),
         'user_metadata', coalesce(u.raw_user_meta_data, '{}'), 'identities', '[]'::json,
         'created_at', u.created_at, 'updated_at', u.updated_at, 'is_anonymous', u.is_anonymous,
         'factors', (select json_agg(json_build_object('id', f.id, 'friendly_name', f.friendly_name,
             'factor_type', f.factor_type, 'status', f.status, 'created_at', f.created_at, 'updated_at', f.updated_at))
           from auth.mfa_factors f where f.user_id = u.id))
       from auth.users u where u.id = $1 and u.deleted_at is null`,
      [userId],
    );
    if (!rows[0])
      throw new AuthError(403, "user_not_found", "User from sub claim in JWT does not exist");
    const user = JSON.parse(rows[0][0]);
    if (!user.factors) delete user.factors;
    return user;
  }

  /** A session answer: a new access token plus a new refresh token. */
  async session(query, userId, sessionId, aal, parent = null) {
    const user = await this.user(query, userId);
    const now = Math.floor(Date.now() / 1000);
    const refreshToken = crypto.randomBytes(12).toString("base64url");
    await query(
      `insert into auth.refresh_tokens (token, user_id, revoked, created_at, updated_at, parent, session_id)
       values ($1, $2, false, now(), now(), $3, $4)`,
      [refreshToken, userId, parent, sessionId],
    );
    const accessToken = this.sign({
      iss: this.issuer,
      sub: userId,
      aud: "authenticated",
      exp: now + TOKEN_SECONDS,
      iat: now,
      email: user.email,
      phone: user.phone,
      app_metadata: user.app_metadata,
      user_metadata: user.user_metadata,
      role: "authenticated",
      aal,
      amr: [
        { method: "password", timestamp: now },
        ...(aal === "aal2" ? [{ method: "totp", timestamp: now }] : []),
      ],
      session_id: sessionId,
      is_anonymous: user.is_anonymous,
    });
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: TOKEN_SECONDS,
      expires_at: now + TOKEN_SECONDS,
      refresh_token: refreshToken,
      user,
    };
  }

  /** Handles /auth/v1/<path>. Returns { status, json }. */
  async handle({ method, path, searchParams, body, token, timing }) {
    if (method === "GET" && path === ".well-known/jwks.json")
      return { status: 200, json: this.jwks };
    const input = body ? JSON.parse(body) : {};

    if (method === "POST" && path === "token") {
      const grant = searchParams.get("grant_type");
      if (grant === "password") return this.password(input, timing);
      if (grant === "refresh_token") return this.refresh(input, timing);
    }

    const factorPath = /^factors(?:\/([0-9a-f-]{36})(?:\/(challenge|verify))?)?$/.exec(path);
    if (!["user", "logout"].includes(path) && !factorPath)
      throw new AuthError(
        501,
        "local_not_supported",
        `Local Auth stand-in: ${method} /${path} is not supported.`,
      );

    const claims = this.verify(token);
    if (!claims)
      throw new AuthError(403, "bad_jwt", "invalid JWT: unable to parse or verify signature");
    return this.transaction(async (query) => {
      const live = await query("select aal from auth.sessions where id = $1", [claims.session_id]);
      if (!live.rows[0])
        throw new AuthError(
          403,
          "session_not_found",
          "Session from session_id claim in JWT does not exist",
        );
      if (path === "user" && method === "GET")
        return { status: 200, json: await this.user(query, claims.sub) };
      if (path === "user" && method === "PUT") {
        const others = Object.keys(input).filter(
          // current_password is not checked, as on Supabase with its "require current password" rule off.
          (k) => !["password", "current_password", "data"].includes(k) && input[k],
        );
        if (others.some((k) => !k.startsWith("code_challenge")))
          throw new AuthError(
            501,
            "local_not_supported",
            `Local Auth stand-in: cannot change ${others}.`,
          );
        if (input.password)
          await query(
            `update auth.users set encrypted_password = extensions.crypt($1, extensions.gen_salt('bf', 6)),
               updated_at = now() where id = $2`,
            [input.password, claims.sub],
          );
        if (input.data)
          await query(
            `update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || $1::jsonb,
               updated_at = now() where id = $2`,
            [JSON.stringify(input.data), claims.sub],
          );
        return { status: 200, json: await this.user(query, claims.sub) };
      }
      if (path === "logout" && method === "POST") {
        const scope = searchParams.get("scope") ?? "global";
        await query(
          `delete from auth.sessions where user_id = $1 and case $3 when 'local' then id = $2::uuid
             when 'others' then id <> $2::uuid else true end`,
          [claims.sub, claims.session_id, scope],
        );
        return { status: 204 };
      }
      if (factorPath) return this.factor(query, method, factorPath, input, claims);
      throw new AuthError(
        405,
        "local_not_supported",
        `Local Auth stand-in: ${method} /${path} is not supported.`,
      );
    }, timing);
  }

  password({ email, password }, timing) {
    return this.transaction(async (query) => {
      const { rows } = await query(
        `select id, email_confirmed_at is not null from auth.users
         where lower(email) = lower($1) and deleted_at is null and encrypted_password <> ''
           and encrypted_password = extensions.crypt($2, encrypted_password)`,
        [email ?? "", password ?? ""],
      );
      if (!rows[0]) throw new AuthError(400, "invalid_credentials", "Invalid login credentials");
      const [userId, confirmed] = rows[0];
      if (confirmed !== "t") throw new AuthError(400, "email_not_confirmed", "Email not confirmed");
      const sessionId = crypto.randomUUID();
      await query("update auth.users set last_sign_in_at = now() where id = $1", [userId]);
      await query(
        "insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ($1, $2, now(), now(), 'aal1')",
        [sessionId, userId],
      );
      return { status: 200, json: await this.session(query, userId, sessionId, "aal1") };
    }, timing);
  }

  refresh({ refresh_token: token }, timing) {
    return this.transaction(async (query) => {
      // A token may be used again for 10 seconds, as on Supabase (parallel requests).
      const { rows } = await query(
        `select t.user_id, t.session_id, s.aal,
                t.revoked and t.updated_at < now() - interval '10 seconds'
         from auth.refresh_tokens t join auth.sessions s on s.id = t.session_id where t.token = $1`,
        [token ?? ""],
      );
      if (!rows[0])
        throw new AuthError(
          400,
          "refresh_token_not_found",
          "Invalid Refresh Token: Refresh Token Not Found",
        );
      const [userId, sessionId, aal, stale] = rows[0];
      if (stale === "t")
        throw new AuthError(
          400,
          "refresh_token_already_used",
          "Invalid Refresh Token: Already Used",
        );
      await query(
        "update auth.refresh_tokens set revoked = true, updated_at = now() where token = $1 and not revoked",
        [token],
      );
      return { status: 200, json: await this.session(query, userId, sessionId, aal, token) };
    }, timing);
  }

  async factor(query, method, [, factorId, step], input, claims) {
    if (method === "POST" && !factorId) {
      if (input.factor_type !== "totp")
        throw new AuthError(
          501,
          "local_not_supported",
          "Local Auth stand-in: only authenticator apps.",
        );
      const secret = [...crypto.randomBytes(32)].map((b) => BASE32[b % 32]).join("");
      const id = crypto.randomUUID();
      await query(
        "insert into auth.mfa_factors (id, user_id, friendly_name, status, secret) values ($1, $2, $3, 'unverified', $4)",
        [id, claims.sub, input.friendly_name ?? "", secret],
      );
      const uri = `otpauth://totp/local:${encodeURIComponent(claims.email)}?algorithm=SHA1&digits=6&issuer=local&period=30&secret=${secret}`;
      const qr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>`;
      return {
        status: 200,
        json: {
          id,
          type: "totp",
          friendly_name: input.friendly_name ?? "",
          totp: { qr_code: qr, secret, uri },
        },
      };
    }
    const { rows } = await query(
      "select secret, status from auth.mfa_factors where id = $1 and user_id = $2",
      [factorId ?? null, claims.sub],
    );
    if (!rows[0]) throw new AuthError(404, "mfa_factor_not_found", "Factor not found");
    const [secret, status] = rows[0];
    if (method === "POST" && step === "challenge")
      return {
        status: 200,
        json: {
          id: crypto.randomUUID(),
          type: "totp",
          expires_at: Math.floor(Date.now() / 1000) + 300,
        },
      };
    if (method === "POST" && step === "verify") {
      const now = Math.floor(Date.now() / 30_000);
      if (![now - 1, now, now + 1].some((n) => totp(secret, n) === input.code))
        throw new AuthError(422, "mfa_verification_failed", "Invalid TOTP code entered");
      await query(
        "update auth.mfa_factors set status = 'verified', updated_at = now() where id = $1",
        [factorId],
      );
      await query(
        "update auth.sessions set aal = 'aal2', factor_id = $1, updated_at = now() where id = $2",
        [factorId, claims.session_id],
      );
      return {
        status: 200,
        json: await this.session(query, claims.sub, claims.session_id, "aal2"),
      };
    }
    if (method === "DELETE" && !step) {
      if (status === "verified" && claims.aal !== "aal2")
        throw new AuthError(422, "insufficient_aal", "AAL2 required to unenroll verified factor");
      await query("delete from auth.mfa_factors where id = $1", [factorId]);
      if (status === "verified")
        await query("update auth.sessions set aal = 'aal1', factor_id = null where id = $1", [
          claims.session_id,
        ]);
      return { status: 200, json: { id: factorId } };
    }
    throw new AuthError(
      501,
      "local_not_supported",
      "Local Auth stand-in: unsupported factor request.",
    );
  }
}
