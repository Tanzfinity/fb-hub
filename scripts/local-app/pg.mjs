// A very small PostgreSQL client (wire protocol 3, Unix socket, trust sign-in) and pool.
// LOCAL TEST ONLY: it can only open a Unix socket, so it cannot reach a remote database.
// Written here so the tool adds no dependency to the product.
import net from "node:net";
import path from "node:path";

export class PgError extends Error {
  constructor(fields) {
    super(fields.M ?? "unknown database error");
    this.code = fields.C ?? "XX000";
    this.detail = fields.D ?? null;
    this.hint = fields.H ?? null;
  }
}

const cstr = (s) => Buffer.from(`${s}\0`, "utf8");
const i16 = (n) => {
  const b = Buffer.alloc(2);
  b.writeInt16BE(n);
  return b;
};
const i32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
};
const message = (type, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(type), i32(body.length + 4), body]);
};

class Connection {
  constructor(socketDir, port, user) {
    this.buffer = Buffer.alloc(0);
    this.current = null;
    this.dead = false;
    this.socket = net.connect(path.join(socketDir, `.s.PGSQL.${port}`));
    this.ready = new Promise((resolve, reject) => {
      this.current = { rows: [], tag: "", error: null, resolve, reject };
    });
    this.socket.on("connect", () => {
      const body = Buffer.concat([
        i32(196608),
        cstr("user"),
        cstr(user),
        cstr("database"),
        cstr("postgres"),
        cstr("application_name"),
        cstr("taventra-local-app"),
        Buffer.from([0]),
      ]);
      this.socket.write(Buffer.concat([i32(body.length + 4), body]));
    });
    this.socket.on("data", (chunk) => this.receive(chunk));
    const lost = (error) => {
      this.dead = true;
      const failed = this.current;
      this.current = null;
      failed?.reject(error ?? new PgError({ M: "database connection closed", C: "08006" }));
    };
    this.socket.on("error", lost);
    this.socket.on("close", () => lost());
  }

  receive(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.buffer.length >= 5) {
      const length = this.buffer.readInt32BE(1);
      if (this.buffer.length < length + 1) return;
      const type = String.fromCharCode(this.buffer[0]);
      const body = this.buffer.subarray(5, length + 1);
      this.buffer = this.buffer.subarray(length + 1);
      this.handle(type, body);
    }
  }

  handle(type, body) {
    const query = this.current;
    // Closed by the server while idle: the pool opens another connection next time.
    if (!query) {
      if (type === "E") this.dead = true;
      return;
    }
    if (type === "D") {
      const row = [];
      let at = 2;
      for (let n = body.readInt16BE(0); n > 0; n--) {
        const size = body.readInt32BE(at);
        at += 4;
        row.push(size < 0 ? null : body.toString("utf8", at, at + size));
        if (size > 0) at += size;
      }
      query.rows.push(row);
    } else if (type === "C") {
      query.tag = body.toString("utf8", 0, body.length - 1);
    } else if (type === "E") {
      const fields = {};
      let at = 0;
      while (body[at]) {
        const end = body.indexOf(0, at + 1);
        fields[String.fromCharCode(body[at])] = body.toString("utf8", at + 1, end);
        at = end + 1;
      }
      query.error = new PgError(fields);
    } else if (type === "R" && body.readInt32BE(0) !== 0) {
      query.error = new PgError({ M: "only trust sign-in is supported", C: "28000" });
    } else if (type === "Z") {
      this.current = null;
      if (query.error) query.reject(query.error);
      else query.resolve({ rows: query.rows, tag: query.tag });
    }
  }

  send(...messages) {
    if (this.dead)
      return Promise.reject(new PgError({ M: "database connection closed", C: "08006" }));
    if (this.current) throw new Error("pg.mjs: one query at a time per connection");
    return new Promise((resolve, reject) => {
      this.current = { rows: [], tag: "", error: null, resolve, reject };
      this.socket.write(Buffer.concat(messages));
    });
  }

  /** Values are sent as text with no type, so the server infers it (as PostgREST does). */
  query(sql, values = []) {
    const params = values.map((v) => {
      if (v === null || v === undefined) return i32(-1);
      const bytes = Buffer.from(String(v), "utf8");
      return Buffer.concat([i32(bytes.length), bytes]);
    });
    return this.send(
      message("P", cstr(""), cstr(sql), i16(0)),
      message("B", cstr(""), cstr(""), i16(0), i16(values.length), ...params, i16(0)),
      message("E", cstr(""), i32(0)),
      message("S"),
    );
  }
}

export class Pool {
  constructor({ socketDir, port, user, size, acquireTimeoutMs = 10_000 }) {
    Object.assign(this, { socketDir, port, user, size, acquireTimeoutMs });
    this.idle = [];
    this.open = 0;
    this.waiting = [];
  }

  async acquire() {
    let connection;
    while ((connection = this.idle.pop())) if (!connection.dead) return connection;
    if (this.open < this.size) {
      this.open++;
      try {
        connection = new Connection(this.socketDir, this.port, this.user);
        await connection.ready;
        connection.socket.on("close", () => {
          this.open--;
          this.wake();
        });
        return connection;
      } catch (error) {
        this.open--;
        throw error;
      }
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject };
      waiter.timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(waiter), 1);
        reject(
          Object.assign(new Error("Timed out acquiring connection from connection pool."), {
            poolTimeout: true,
          }),
        );
      }, this.acquireTimeoutMs);
      this.waiting.push(waiter);
    });
  }

  wake() {
    const waiter = this.waiting.shift();
    if (!waiter) return;
    clearTimeout(waiter.timer);
    this.acquire().then(waiter.resolve, waiter.reject);
  }

  release(connection) {
    if (connection.dead) return;
    this.idle.push(connection);
    this.wake();
  }

  /**
   * Runs `work(query)` in one transaction and commits, or rolls back when it throws.
   * `timing.waitMs` / `timing.dbMs`, when given, are filled in for the request log.
   */
  async transaction(work, { readOnly = false, timing = {} } = {}) {
    const asked = performance.now();
    const connection = await this.acquire();
    const started = performance.now();
    timing.waitMs = started - asked;
    try {
      await connection.query(
        `begin isolation level read committed read ${readOnly ? "only" : "write"}`,
      );
      const result = await work((sql, values) => connection.query(sql, values));
      await connection.query("commit");
      return result;
    } catch (error) {
      if (!connection.dead) await connection.query("rollback").catch(() => {});
      throw error;
    } finally {
      timing.dbMs = performance.now() - started;
      this.release(connection);
    }
  }
}
