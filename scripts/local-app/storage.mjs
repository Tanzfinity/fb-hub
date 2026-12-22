// A stand-in for Supabase Storage: upload, list, remove and signed links on private buckets.
// LOCAL TEST ONLY. RLS on storage.objects decides, as live; bytes live in the run directory.
// A row with no bytes (the demo's seeded photos) is served as a small grey placeholder image.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#c8c8c8"/></svg>`;

export class StorageError extends Error {
  constructor(status, error, message) {
    super(message);
    Object.assign(this, { status, error });
  }
}
const missing = () => new StorageError(404, "not_found", "Object not found");

export class Storage {
  constructor(directory) {
    this.directory = directory;
    this.secret = crypto.randomBytes(32);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  }

  file(bucket, name) {
    const hash = crypto.createHash("sha256").update(`${bucket}/${name}`).digest("hex");
    return path.join(this.directory, hash);
  }

  sign(bucket, name, seconds) {
    const payload = Buffer.from(
      JSON.stringify({
        url: `${bucket}/${name}`,
        exp: Math.floor(Date.now() / 1000) + Number(seconds),
      }),
    ).toString("base64url");
    const mac = crypto.createHmac("sha256", this.secret).update(payload).digest("base64url");
    const encoded = name.split("/").map(encodeURIComponent).join("/");
    return `/object/sign/${bucket}/${encoded}?token=${payload}.${mac}`;
  }

  /** GET /object/sign/<bucket>/<name>?token=… (no sign-in: the token is the permission). */
  open(target, token) {
    const [payload, mac] = (token ?? "").split(".");
    const expected = crypto
      .createHmac("sha256", this.secret)
      .update(payload ?? "")
      .digest("base64url");
    if (
      !mac ||
      mac.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
    )
      throw new StorageError(400, "InvalidJWT", "invalid signature");
    const { url, exp } = JSON.parse(Buffer.from(payload, "base64url"));
    if (url !== target || exp < Date.now() / 1000)
      throw new StorageError(400, "InvalidJWT", "the link has expired or is for another file");
    const slash = target.indexOf("/");
    const file = this.file(target.slice(0, slash), target.slice(slash + 1));
    if (!fs.existsSync(file)) return { type: "image/svg+xml", bytes: Buffer.from(PLACEHOLDER) };
    return { type: fs.readFileSync(`${file}.type`, "utf8"), bytes: fs.readFileSync(file) };
  }

  /** Everything else runs inside a transaction that already has the person's role and claims. */
  async handle(query, { method, path: target, headers, body, claims }) {
    const one = async (sql, values) =>
      JSON.parse((await query(sql, values)).rows[0]?.[0] ?? "null");
    let m;
    if (method === "POST" && (m = /^object\/sign\/([^/]+)$/.exec(target))) {
      const { expiresIn, paths } = JSON.parse(body);
      const seen = new Set(
        await one(
          `select coalesce(json_agg(name), '[]') from storage.objects where bucket_id = $1
             and name in (select json_array_elements_text($2::json))`,
          [m[1], JSON.stringify(paths)],
        ),
      );
      return paths.map((p) =>
        seen.has(p)
          ? { path: p, error: null, signedURL: this.sign(m[1], p, expiresIn) }
          : {
              path: p,
              error: "Either the object does not exist or you do not have access to it",
              signedURL: null,
            },
      );
    }
    if (method === "POST" && (m = /^object\/sign\/([^/]+)\/(.+)$/.exec(target))) {
      if (
        !(await one(
          "select to_json(name) from storage.objects where bucket_id = $1 and name = $2",
          [m[1], m[2]],
        ))
      )
        throw missing();
      return { signedURL: this.sign(m[1], m[2], JSON.parse(body).expiresIn) };
    }
    if (method === "POST" && (m = /^object\/list\/([^/]+)$/.exec(target))) {
      const { prefix = "", limit = 100, offset = 0 } = JSON.parse(body);
      const folder = prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix;
      return one(
        `select coalesce(json_agg(o), '[]') from (
           select substr(name, length($2) + 1) as name, id, updated_at, created_at, last_accessed_at, metadata
           from storage.objects where bucket_id = $1 and starts_with(name, $2)
             and strpos(substr(name, length($2) + 1), '/') = 0
           order by name limit $3::int offset $4::int) o`,
        [m[1], folder, limit, offset],
      );
    }
    if (method === "DELETE" && (m = /^object\/([^/]+)$/.exec(target))) {
      const { prefixes } = JSON.parse(body);
      await query("select set_config('storage.allow_delete_query', 'true', true)");
      const removed = await one(
        `with gone as (delete from storage.objects where bucket_id = $1
           and name in (select json_array_elements_text($2::json)) returning bucket_id, name, id)
         select coalesce(json_agg(gone), '[]') from gone`,
        [m[1], JSON.stringify(prefixes)],
      );
      for (const { name } of removed)
        for (const end of ["", ".type"]) fs.rmSync(this.file(m[1], name) + end, { force: true });
      return removed;
    }
    if (
      method === "POST" &&
      (m = /^object\/([^/]+)\/(.+)$/.exec(target)) &&
      !["copy", "move"].includes(m[1])
    ) {
      if (headers["x-upsert"] === "true") throw this.unsupported("replacing a file (upsert)");
      let bytes = body;
      let type = headers["content-type"] ?? "application/octet-stream";
      if (type.startsWith("multipart/form-data")) {
        const form = await new Response(body, { headers: { "content-type": type } }).formData();
        const file = [...form.values()].find((v) => typeof v !== "string");
        type = file.type;
        bytes = Buffer.from(await file.arrayBuffer());
      }
      const bucket = await this.bucket(m[1]);
      if (bucket.limit && bytes.length > bucket.limit)
        throw new StorageError(
          413,
          "Payload too large",
          "The object exceeded the maximum allowed size",
        );
      if (bucket.types && !bucket.types.includes(type))
        throw new StorageError(415, "invalid_mime_type", `mime type ${type} is not supported`);
      const id = crypto.randomUUID();
      await query(
        `insert into storage.objects (id, bucket_id, name, owner, owner_id, metadata) values ($1, $2, $3, $4::text::uuid, $4::text, $5)`,
        [
          id,
          m[1],
          m[2],
          claims.sub ?? null,
          JSON.stringify({ size: bytes.length, mimetype: type }),
        ],
      );
      fs.writeFileSync(this.file(m[1], m[2]), bytes, { mode: 0o600 });
      fs.writeFileSync(`${this.file(m[1], m[2])}.type`, type, { mode: 0o600 });
      return { Id: id, Key: `${m[1]}/${m[2]}` };
    }
    throw this.unsupported(`${method} /${target}`);
  }

  unsupported(what) {
    return new StorageError(
      501,
      "local_not_supported",
      `Local Storage stand-in: ${what} is not supported.`,
    );
  }
}
