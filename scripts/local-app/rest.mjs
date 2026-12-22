// A stand-in for PostgREST that covers the syntax this app uses, and nothing else.
// LOCAL TEST ONLY. Anything it does not support is refused with HTTP 501 (code LOCAL501) and a
// line on stderr: it never guesses and never answers with an empty result.
//
// Like PostgREST, each request is one transaction as `authenticator` that switches to the
// token's role, so RLS, grants and the role's statement_timeout are the database's own.
import { PgError } from "./pg.mjs";

/** Supabase's "Max rows" setting: longer answers are cut off silently, as they are live. */
export const MAX_ROWS = 1000;

export class RestError extends Error {
  constructor(status, code, message, details = null, hint = null) {
    super(message);
    Object.assign(this, { status, code, details, hint });
  }
}
const unsupported = (what) =>
  new RestError(501, "LOCAL501", `Local PostgREST stand-in: ${what} is not supported.`);
const badRequest = (message, details) => new RestError(400, "PGRST100", message, details);

const id = (name) => `"${String(name).replaceAll('"', '""')}"`;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const checkName = (name, what) => {
  if (!NAME.test(name)) throw unsupported(`${what} "${name}"`);
  return name;
};

// Schema cache --------------------------------------------------------------------------------

export async function loadSchema(pool) {
  return pool.transaction(
    async (query) => {
      const json = async (sql) => JSON.parse((await query(sql)).rows[0][0] ?? "[]");
      const relations = await json(`
        select json_agg(json_build_object('name', c.relname, 'columns', (
          select json_object_agg(a.attname, format_type(a.atttypid, a.atttypmod))
          from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
          'pk', (select json_agg(a.attname order by array_position(i.indkey::int2[], a.attnum))
                 from pg_index i join pg_attribute a on a.attrelid = c.oid and a.attnum = any (i.indkey)
                 where i.indrelid = c.oid and i.indisprimary)))
        from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'f')`);
      const foreignKeys = await json(`
        select json_agg(json_build_object('name', k.conname, 'from', f.relname, 'to', t.relname,
          'fromCols', (select json_agg(a.attname order by x.n) from unnest(k.conkey) with ordinality x(num, n)
                       join pg_attribute a on a.attrelid = f.oid and a.attnum = x.num),
          'toCols', (select json_agg(a.attname order by x.n) from unnest(k.confkey) with ordinality x(num, n)
                     join pg_attribute a on a.attrelid = t.oid and a.attnum = x.num),
          'unique', exists (select 1 from pg_index i where i.indrelid = f.oid and i.indisunique
                            and i.indpred is null and i.indkey::int2[] <@ k.conkey and k.conkey <@ i.indkey::int2[])))
        from pg_constraint k join pg_class f on f.oid = k.conrelid join pg_class t on t.oid = k.confrelid
        where k.contype = 'f' and f.relnamespace = 'public'::regnamespace and t.relnamespace = 'public'::regnamespace`);
      const functions = await json(`
        select json_agg(json_build_object('name', p.proname, 'set', p.proretset,
          'void', p.prorettype = 'void'::regtype, 'volatile', p.provolatile = 'v', 'variadic', p.provariadic <> 0,
          'composite', t.typtype = 'c' or coalesce(p.proargmodes::text[] && '{t,b,o}', false),
          'args', (select coalesce(json_agg(json_build_object('name', p.proargnames[x.n],
                     'type', format_type(x.typ, null), 'optional', x.n > p.pronargs - p.pronargdefaults) order by x.n), '[]')
                   from unnest(p.proargtypes::oid[]) with ordinality x(typ, n))))
        from pg_proc p join pg_type t on t.oid = p.prorettype
        where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'`);
      const roleSettings = await json(`
        select json_agg(json_build_object('role', r.rolname, 'name', split_part(s, '=', 1),
          'value', substr(s, strpos(s, '=') + 1)))
        from pg_db_role_setting d join pg_roles r on r.oid = d.setrole, unnest(d.setconfig) s
        where r.rolname in ('anon', 'authenticated')`);
      const byName = new Map();
      for (const f of functions) byName.set(f.name, [...(byName.get(f.name) ?? []), f]);
      return {
        relations: new Map(relations.map((r) => [r.name, r])),
        foreignKeys,
        functions: byName,
        roleSettings,
      };
    },
    { readOnly: true },
  );
}

// Parsing -------------------------------------------------------------------------------------

/** Splits on commas outside brackets and double quotes. */
function splitTop(text, separator = ",") {
  const parts = [];
  let depth = 0;
  let quoted = false;
  let part = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === "\\") {
      part += c + (text[++i] ?? "");
      continue;
    }
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "(" || c === "{")) depth++;
    else if (!quoted && (c === ")" || c === "}")) depth--;
    if (depth < 0) throw badRequest(`Unbalanced brackets in "${text}"`);
    if (c === separator && !quoted && depth === 0) {
      parts.push(part);
      part = "";
    } else part += c;
  }
  if (quoted || depth !== 0) throw badRequest(`Unbalanced quotes or brackets in "${text}"`);
  parts.push(part);
  return parts;
}

const unquote = (value) =>
  value.length >= 2 && value.startsWith('"') && value.endsWith('"')
    ? value.slice(1, -1).replace(/\\(.)/g, "$1")
    : value;

/** `column`, `column->key`, `column->>key` */
function parseField(text) {
  const [name, ...path] = text.split(/(->>|->)/);
  checkName(name, "column");
  const steps = [];
  for (let i = 0; i < path.length; i += 2) {
    if (!/^[A-Za-z0-9_]+$/.test(path[i + 1] ?? "")) throw unsupported(`JSON path "${text}"`);
    steps.push({ op: path[i], key: path[i + 1] });
  }
  return { name, steps };
}

function parseSelect(text) {
  const items = splitTop(text.replace(/\s+/g, ""));
  if (items.length === 1 && items[0] === "") return [];
  return items.map((item) => {
    if (item === "*") return { type: "all" };
    if (item.startsWith("...")) throw unsupported("a spread embed (...)");
    const bracket = item.indexOf("(");
    if (bracket >= 0) {
      if (!item.endsWith(")")) throw unsupported(`select item "${item}"`);
      let head = item.slice(0, bracket);
      let alias = null;
      if (head.includes(":")) [alias, head] = head.split(":");
      if (head.includes(".")) throw unsupported(`the aggregate "${item}"`);
      const [target, ...hints] = head.split("!");
      const inner = hints.includes("inner");
      const hint = hints.filter((h) => h !== "inner" && h !== "left");
      if (hint.length > 1) throw unsupported(`embed hints "${item}"`);
      checkName(target, "embedded table");
      return {
        type: "embed",
        target,
        hint: hint[0] ?? null,
        inner,
        key: checkName(alias ?? target, "alias"),
        select: parseSelect(item.slice(bracket + 1, -1)),
      };
    }
    const match = /^(?:([A-Za-z_]\w*):(?!:))?([^:]+?)(?:::([a-z_0-9 ]+(?:\[\])?))?$/.exec(item);
    if (!match) throw unsupported(`select item "${item}"`);
    const field = parseField(match[2]);
    const alias = match[1] ?? field.steps.at(-1)?.key ?? null;
    return { type: "column", field, alias, cast: match[3] ?? null };
  });
}

const COMPARE = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
const PATTERN = { like: "like", ilike: "ilike" };
const ARRAY = { cs: "@>", cd: "<@", ov: "&&" };

/** `op.value`, `not.op.value` */
function parseCondition(field, text) {
  let rest = text;
  let not = false;
  if (rest.startsWith("not.")) {
    not = true;
    rest = rest.slice(4);
  }
  const dot = rest.indexOf(".");
  if (dot < 0) throw badRequest(`"failed to parse filter (${text})"`);
  const op = rest.slice(0, dot);
  if (!(op in COMPARE || op in PATTERN || op in ARRAY || op === "in" || op === "is"))
    throw unsupported(`the filter operator "${op}"`);
  return { type: "condition", field: parseField(field), not, op, value: rest.slice(dot + 1) };
}

/** The inside of or=(…) / and=(…) */
function parseLogic(kind, text, not = false) {
  if (!text.startsWith("(") || !text.endsWith(")"))
    throw badRequest(`"failed to parse logic tree (${text})"`);
  const parts = splitTop(text.slice(1, -1)).map((part) => {
    const nested = /^(not\.)?(and|or)(\(.*\))$/s.exec(part);
    if (nested) return parseLogic(nested[2], nested[3], Boolean(nested[1]));
    const dot = part.indexOf(".");
    if (dot < 0) throw badRequest(`"failed to parse logic tree (${text})"`);
    const condition = parseCondition(part.slice(0, dot), part.slice(dot + 1));
    if (condition.op !== "in") condition.value = unquote(condition.value);
    return condition;
  });
  return { type: "logic", kind, not, parts };
}

function parseOrder(text) {
  return splitTop(text).map((term) => {
    const [field, ...mods] = term.split(".");
    if (field.includes("(")) throw unsupported(`ordering by an embedded table "${term}"`);
    let direction = "";
    let nulls = "";
    for (const mod of mods) {
      if (mod === "asc" || mod === "desc") direction = ` ${mod}`;
      else if (mod === "nullsfirst") nulls = " nulls first";
      else if (mod === "nullslast") nulls = " nulls last";
      else throw badRequest(`"failed to parse order (${text})"`);
    }
    return { field: parseField(field), sql: `${direction}${nulls}` };
  });
}

const wholeNumber = (text, name) => {
  if (!/^\d+$/.test(text)) throw badRequest(`"${name}" must be a whole number, got "${text}"`);
  return Number(text);
};

const newScope = () => ({ where: [], order: [], limit: null, offset: 0, embeds: new Map() });

/** Query string → a tree of scopes (the table, then each embedded table by its key). */
function parseQuery(searchParams, select, reserved) {
  const root = newScope();
  const embedKeys = (items) =>
    new Map(items.filter((i) => i.type === "embed").map((i) => [i.key, i]));
  const scopeFor = (path) => {
    let scope = root;
    let items = select;
    for (const key of path) {
      const embeds = embedKeys(items);
      const found = embeds.get(key) ?? [...embeds.values()].find((e) => e.target === key);
      if (!found)
        throw new RestError(
          400,
          "PGRST108",
          `'${key}' is not an embedded resource in this request`,
        );
      if (!scope.embeds.has(found.key)) scope.embeds.set(found.key, newScope());
      scope = scope.embeds.get(found.key);
      items = found.select;
    }
    return scope;
  };
  for (const [name, value] of searchParams) {
    if (reserved.has(name)) continue;
    const path = name.split(".");
    const last = path.pop();
    if (last === "order") scopeFor(path).order = parseOrder(value);
    else if (last === "limit") scopeFor(path).limit = wholeNumber(value, "limit");
    else if (last === "offset") scopeFor(path).offset = wholeNumber(value, "offset");
    else if (last === "or" || last === "and") {
      const not = path.at(-1) === "not";
      if (not) path.pop();
      scopeFor(path).where.push(parseLogic(last, value, not));
    } else scopeFor(path).where.push(parseCondition(last, value));
  }
  return root;
}

// SQL -----------------------------------------------------------------------------------------

class Builder {
  constructor(schema) {
    this.schema = schema;
    this.values = [];
    this.aliases = 0;
  }

  param(value) {
    this.values.push(value);
    return `$${this.values.length}`;
  }

  field({ name, steps }, alias) {
    let sql = `${alias}.${id(name)}`;
    if (!steps.length) return sql;
    sql = `to_jsonb(${sql})`;
    for (const { op, key } of steps) sql += op + (/^\d+$/.test(key) ? key : `'${key}'`);
    return `(${sql})`;
  }

  condition(node, alias) {
    if (node.type === "logic") {
      if (!node.parts.length) throw badRequest("Empty logic tree");
      const inner = node.parts.map((p) => this.condition(p, alias)).join(` ${node.kind} `);
      return `${node.not ? "not " : ""}(${inner})`;
    }
    const { op, value } = node;
    const left = this.field(node.field, alias);
    let sql;
    if (op in COMPARE) sql = `${left} ${COMPARE[op]} ${this.param(value)}`;
    else if (op in PATTERN) sql = `${left} ${op} ${this.param(value.replaceAll("*", "%"))}`;
    else if (op in ARRAY) {
      if (op === "ov" && /^[[(]/.test(value)) throw unsupported("a range overlap");
      sql = `${left} ${ARRAY[op]} ${this.param(value)}`;
    } else if (op === "is") {
      const word = value.toLowerCase();
      if (!["null", "not_null", "true", "false", "unknown"].includes(word))
        throw badRequest(`"failed to parse filter (is.${value})"`);
      sql = word === "not_null" ? `${left} is not null` : `${left} is ${word}`;
    } else {
      if (!value.startsWith("(") || !value.endsWith(")"))
        throw badRequest(`"failed to parse filter (in.${value})"`);
      const inside = value.slice(1, -1);
      const list = inside === "" ? [] : splitInList(inside).map(unquote);
      const literal = `{${list.map((v) => `"${v.replace(/(["\\])/g, "\\$1")}"`).join(",")}}`;
      sql = `${left} = any (${this.param(literal)})`;
    }
    return node.not ? `not (${sql})` : sql;
  }

  relationship(from, embed) {
    const { target, hint } = embed;
    const found = [];
    for (const fk of this.schema.foreignKeys) {
      const matches = (table, cols) =>
        (table === target || fk.name === target) &&
        (!hint || fk.name === hint || cols.includes(hint) || fk.fromCols.join() === hint);
      if (fk.from === from && matches(fk.to, fk.toCols))
        found.push({ table: fk.to, one: true, local: fk.fromCols, remote: fk.toCols, fk: fk.name });
      if (fk.to === from && matches(fk.from, fk.fromCols))
        found.push({
          table: fk.from,
          one: fk.unique,
          local: fk.toCols,
          remote: fk.fromCols,
          fk: fk.name,
        });
    }
    if (!found.length)
      throw new RestError(
        400,
        "PGRST200",
        `Could not find a relationship between '${from}' and '${target}' in the schema cache`,
        "The local stand-in does not follow many-to-many links or views.",
      );
    if (found.length > 1)
      throw new RestError(
        300,
        "PGRST201",
        `Could not embed because more than one relationship was found for '${from}' and '${target}'`,
        found.map((f) => f.fk).join(", "),
      );
    return found[0];
  }

  /** Columns, joins, conditions for one table (`table` null: a function's rows). */
  parts(table, alias, items, scope) {
    const columns = [];
    const joins = [];
    const where = scope.where.map((c) => this.condition(c, alias));
    for (const item of items) {
      if (item.type === "all") columns.push(`${alias}.*`);
      else if (item.type === "column") {
        let sql = this.field(item.field, alias);
        if (item.cast) sql = `cast(${sql} as ${item.cast})`;
        columns.push(
          item.alias || item.cast ? `${sql} as ${id(item.alias ?? item.field.name)}` : sql,
        );
      } else {
        if (!table) throw unsupported("embedding in a function's result");
        const link = this.relationship(table, item);
        const child = `t${++this.aliases}`;
        const join = `j${this.aliases}`;
        const childScope = scope.embeds.get(item.key) ?? newScope();
        const inside = this.parts(link.table, child, item.select, childScope);
        const on = link.local.map((c, i) => `${child}.${id(link.remote[i])} = ${alias}.${id(c)}`);
        const body =
          `select ${inside.columns.join(", ") || "1 as _"} from public.${id(link.table)} ${child} ` +
          `${inside.joins.join(" ")} where ${[...on, ...inside.where].join(" and ")}` +
          this.tail(childScope, child, link.one ? 1 : null);
        const kind = item.inner ? "inner join" : "left join";
        if (link.one) {
          joins.push(`${kind} lateral (${body}) ${join} on true`);
          if (inside.columns.length) columns.push(`row_to_json(${join}.*) as ${id(item.key)}`);
        } else {
          joins.push(
            `${kind} lateral (select json_agg(x) as rows from (${body}) x) ${join} on ` +
              (item.inner ? `${join}.rows is not null` : "true"),
          );
          if (inside.columns.length)
            columns.push(`coalesce(${join}.rows, '[]') as ${id(item.key)}`);
        }
      }
    }
    return { columns, joins, where };
  }

  tail(scope, alias, max) {
    const order = scope.order.map((o) => this.field(o.field, alias) + o.sql).join(", ");
    const limit = Math.min(scope.limit ?? Infinity, max ?? Infinity);
    return (
      (order ? ` order by ${order}` : "") +
      (Number.isFinite(limit) ? ` limit ${limit}` : "") +
      (scope.offset ? ` offset ${scope.offset}` : "")
    );
  }
}

/** The inside of in.(…): commas split, double quotes protect; brackets are plain characters. */
function splitInList(text) {
  const parts = [];
  let part = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === "\\") part += c + (text[++i] ?? "");
    else if (c === "," && !quoted) {
      parts.push(part);
      part = "";
    } else {
      if (c === '"') quoted = !quoted;
      part += c;
    }
  }
  if (quoted) throw badRequest(`"failed to parse filter (in.(${text}))"`);
  return [...parts, part];
}

// Requests ------------------------------------------------------------------------------------

function parsePrefer(header) {
  const prefer = { return: "minimal", count: null, resolution: null };
  for (const part of (header ?? "").split(",").map((p) => p.trim())) {
    if (!part) continue;
    const [name, value] = part.split("=");
    if (name === "count" && value !== "exact") throw unsupported(`Prefer: ${part}`);
    if (name === "return" && value === "headers-only") throw unsupported(`Prefer: ${part}`);
    if (!["return", "count", "resolution"].includes(name)) throw unsupported(`Prefer: ${part}`);
    prefer[name] = value;
  }
  return prefer;
}

function parseAccept(header) {
  const accept = (header ?? "*/*").split(",")[0].trim();
  if (accept === "application/vnd.pgrst.object+json") return { single: true };
  if (accept === "*/*" || accept === "application/json") return { single: false };
  throw unsupported(`Accept: ${accept}`);
}

function findFunction(schema, name, given) {
  const overloads = schema.functions.get(name) ?? [];
  const matching = overloads.filter(
    (f) =>
      given.every((g) => f.args.some((a) => a.name === g)) &&
      f.args.every((a) => a.optional || given.includes(a.name)),
  );
  if (!matching.length)
    throw new RestError(
      404,
      "PGRST202",
      `Could not find the function public.${name}(${given.join(", ")}) in the schema cache`,
      `Searched for the function public.${name} with ${given.length ? `parameters ${given.join(", ")}` : "no parameters"}, but no matches were found in the schema cache.`,
    );
  if (matching.length > 1)
    throw new RestError(
      300,
      "PGRST203",
      `Could not choose the best candidate function for ${name}`,
    );
  if (matching[0].variadic) throw unsupported("a variadic function");
  return matching[0];
}

const parseBody = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    throw new RestError(400, "PGRST102", "Empty or invalid json");
  }
};

/** Turns one HTTP request into SQL. Throws RestError for anything it cannot express exactly. */
export function plan(schema, { method, resource, searchParams, headers, body }) {
  for (const h of ["accept-profile", "content-profile"])
    if (headers[h] && headers[h] !== "public")
      throw new RestError(406, "PGRST106", `Invalid schema: ${headers[h]}`);
  if (headers.range) throw unsupported("the Range header");
  const prefer = parsePrefer(headers.prefer);
  const { single } = parseAccept(headers.accept);
  const read = method === "GET" || method === "HEAD";
  const select = parseSelect(searchParams.get("select") ?? "*");
  const builder = new Builder(schema);
  const base = {
    single,
    count: Boolean(prefer.count),
    head: method === "HEAD",
    values: builder.values,
  };

  // Rows of `from`, as PostgREST selects them: one row (body, row count, total count).
  const readSql = (table, from, items, scope, { withSql = "", max = MAX_ROWS } = {}) => {
    const p = builder.parts(table, "t0", items, scope);
    const where = p.where.length ? ` where ${p.where.join(" and ")}` : "";
    const joined = `from ${from} t0 ${p.joins.join(" ")}${where}`;
    const total = prefer.count ? `(select count(*) from (select 1 ${joined}) c)` : "null";
    return (
      `${withSql}select coalesce(json_agg(s), '[]')::text, count(*), ${total} ` +
      `from (select ${p.columns.join(", ") || "1 as _"} ${joined}${builder.tail(scope, "t0", max)}) s`
    );
  };

  if (resource.startsWith("rpc/")) {
    const name = resource.slice(4);
    if (!read && method !== "POST")
      throw new RestError(405, "PGRST101", `Cannot use the ${method} method on RPC`);
    let call;
    let fn;
    let withSql = "";
    const reserved = new Set(["select"]);
    if (read) {
      const known = new Set(
        (schema.functions.get(name) ?? []).flatMap((f) => f.args.map((a) => a.name)),
      );
      const given = [...searchParams.keys()].filter((k) => known.has(k));
      fn = findFunction(schema, name, given);
      given.forEach((g) => reserved.add(g));
      call = given.map((g) => `${id(g)} := ${builder.param(searchParams.get(g))}`).join(", ");
    } else {
      const args = body.trim() === "" ? {} : parseBody(body);
      if (args === null || typeof args !== "object" || Array.isArray(args))
        throw unsupported("a function body that is not an object");
      const given = Object.keys(args);
      fn = findFunction(schema, name, given);
      if (given.length) {
        const types = fn.args.filter((a) => given.includes(a.name));
        withSql =
          `with args as (select * from json_to_record(${builder.param(body)}) ` +
          `as _(${types.map((a) => `${id(a.name)} ${a.type}`).join(", ")})) `;
        call = types.map((a) => `${id(a.name)} := (select ${id(a.name)} from args)`).join(", ");
      } else call = "";
    }
    const target = `public.${id(name)}(${call})`;
    const extra = { ...base, readOnly: read || !fn.volatile, okStatus: 200 };
    if (fn.composite) {
      const scope = parseQuery(searchParams, select, reserved);
      const sql = readSql(null, target, select, scope, { withSql });
      return { ...extra, sql, offset: scope.offset, unwrap: !fn.set };
    }
    const leftover = [...searchParams.keys()].filter((k) => !reserved.has(k));
    if (leftover.length) throw unsupported(`"${leftover[0]}" on a function that returns one value`);
    if (searchParams.has("select"))
      throw unsupported("select on a function that returns one value");
    return {
      ...extra,
      sql:
        `${withSql}select coalesce(json_agg(s.v), '[]')::text, count(*), count(*) ` +
        `from (select ${target} as v${fn.set ? ` limit ${MAX_ROWS}` : ""}) s`,
      offset: 0,
      unwrap: !fn.set,
      scalar: true,
      void: fn.void,
    };
  }

  const relation = schema.relations.get(resource);
  if (!relation)
    throw new RestError(
      404,
      "PGRST205",
      `Could not find the table 'public.${resource}' in the schema cache`,
    );
  const table = `public.${id(resource)}`;

  if (read) {
    const scope = parseQuery(searchParams, select, new Set(["select"]));
    return {
      ...base,
      sql: readSql(resource, table, select, scope),
      offset: scope.offset,
      readOnly: true,
      okStatus: 200,
    };
  }

  // Writes. RETURNING names only the columns asked for, because column grants apply to it.
  if (prefer.count) throw unsupported("count on a write");
  const representation = prefer.return === "representation";
  const reserved = new Set(["select", "columns", "on_conflict"]);
  const scope = parseQuery(searchParams, select, reserved);
  if (scope.order.length || scope.limit !== null || scope.offset)
    throw unsupported("order or limit on a write");
  const typed = (columns) =>
    columns
      .map((c) => {
        if (!(c in relation.columns))
          throw new RestError(
            400,
            "PGRST204",
            `Could not find the '${c}' column of '${resource}' in the schema cache`,
          );
        return `${id(c)} ${relation.columns[c]}`;
      })
      .join(", ");

  let write;
  let status;
  if (method === "POST") {
    if (scope.where.length) throw unsupported("a filter on an insert");
    const rows = [parseBody(body)].flat();
    let columns = searchParams.has("columns")
      ? splitTop(searchParams.get("columns")).map(unquote)
      : Object.keys(rows[0] ?? {});
    columns = [...new Set(columns)];
    if (!searchParams.has("columns"))
      for (const row of rows)
        if (Object.keys(row).sort().join() !== [...columns].sort().join())
          throw new RestError(400, "PGRST102", "All object keys must match");
    const list = columns.map(id).join(", ");
    if (columns.length)
      write =
        `insert into ${table} as t0 (${list}) select ${list} ` +
        `from json_to_recordset(${builder.param(JSON.stringify(rows))}) as _(${typed(columns)})`;
    else if (rows.length === 1) write = `insert into ${table} as t0 default values`;
    else if (rows.length === 0) write = null;
    else throw unsupported("inserting several empty rows");
    if (prefer.resolution && write) {
      const target = (searchParams.get("on_conflict")?.split(",") ?? relation.pk ?? []).map((c) =>
        id(checkName(c, "column")),
      );
      if (!target.length) throw unsupported("an upsert without a primary key or on_conflict");
      write += ` on conflict (${target.join(", ")}) do `;
      write +=
        prefer.resolution === "ignore-duplicates"
          ? "nothing"
          : `update set ${columns.map((c) => `${id(c)} = excluded.${id(c)}`).join(", ")}`;
    }
    status = 201;
  } else if (method === "PATCH") {
    const change = parseBody(body);
    const columns = Object.keys(change ?? {});
    if (!columns.length) write = null;
    else {
      const from = `json_to_record(${builder.param(body)}) as body(${typed(columns)})`;
      write = `update ${table} as t0 set ${columns.map((c) => `${id(c)} = body.${id(c)}`).join(", ")} from ${from}`;
    }
    status = representation ? 200 : 204;
  } else if (method === "DELETE") {
    write = `delete from ${table} as t0`;
    status = representation ? 200 : 204;
  } else throw new RestError(405, "PGRST117", `Unsupported HTTP method: ${method}`);

  const extra = { ...base, readOnly: false, okStatus: status, offset: 0 };
  if (!write) return { ...extra, empty: true, noBody: !representation };
  if (scope.where.length)
    write += ` where ${scope.where.map((c) => builder.condition(c, "t0")).join(" and ")}`;
  if (!representation) return { ...extra, sql: write, noBody: true };

  const needed = new Set();
  for (const item of select) {
    if (item.type === "all") needed.add("*");
    else if (item.type === "column") needed.add(item.field.name);
    else builder.relationship(resource, item).local.forEach((c) => needed.add(c));
  }
  const returning = needed.has("*") ? "t0.*" : [...needed].map((c) => `t0.${id(c)}`).join(", ");
  const readScope = { ...newScope(), embeds: scope.embeds };
  return {
    ...extra,
    sql: readSql(resource, "written", select, readScope, {
      withSql: `with written as (${write} returning ${returning || "1"}) `,
      max: null,
    }),
  };
}

const STATUS_BY_CODE = {
  42501: 403,
  "42P17": 500,
  42883: 404,
  "42P01": 404,
  23503: 409,
  23505: 409,
  25006: 405,
  P0001: 400,
  57014: 500,
};
const STATUS_BY_CLASS = {
  "08": 503,
  "09": 500,
  "0L": 403,
  "0P": 403,
  25: 500,
  28: 403,
  "2D": 500,
  38: 500,
  39: 500,
  "3B": 500,
  40: 500,
  53: 503,
  54: 500,
  55: 500,
  57: 500,
  58: 500,
  F0: 500,
  HV: 500,
  XX: 500,
};

/** HTTP status for a database error, by PostgREST's table. */
export function statusFor(code, anonymous) {
  if (code === "42501" && anonymous) return 401;
  if (/^PT\d{3}$/.test(code)) return Number(code.slice(2));
  return STATUS_BY_CODE[code] ?? STATUS_BY_CLASS[code.slice(0, 2)] ?? 400;
}

export function errorResponse(error, anonymous) {
  if (error instanceof RestError)
    return {
      status: error.status,
      body: { code: error.code, message: error.message, details: error.details, hint: error.hint },
    };
  if (error instanceof PgError)
    return {
      status: statusFor(error.code, anonymous),
      body: { code: error.code, message: error.message, details: error.detail, hint: error.hint },
    };
  if (error.poolTimeout)
    return {
      status: 504,
      body: { code: "PGRST003", message: error.message, details: null, hint: null },
    };
  throw error;
}

/** Sets the role, claims, search_path and the role's own settings for this transaction. */
export async function impersonate(query, schema, claims, request) {
  const settings = [
    ["search_path", '"public", "extensions"'],
    ["role", claims.role],
    ["request.jwt.claims", JSON.stringify(claims)],
    ["request.method", request.method],
    ["request.path", request.path],
    ["request.headers", JSON.stringify(request.headers)],
    ...schema.roleSettings.filter((s) => s.role === claims.role).map((s) => [s.name, s.value]),
  ];
  await query(
    `select ${settings.map((_, i) => `set_config($${i * 2 + 1}, $${i * 2 + 2}, true)`).join(", ")}`,
    settings.flat(),
  );
}

export async function run(pool, schema, planned, claims, request, timing, before) {
  return pool.transaction(
    async (query) => {
      await impersonate(query, schema, claims, request);
      if (before) await before(query);
      const { rows } = planned.empty
        ? { rows: [["[]", "0", null]] }
        : await query(planned.sql, planned.values);
      if (planned.noBody) return { status: planned.okStatus, text: null, headers: {} };
      if (planned.void) return { status: 204, text: null, headers: {} };
      let [text, count, total] = rows[0];
      count = Number(count);
      total = total === null || !planned.count ? null : Number(total);
      const headers = {
        "content-range": `${count ? `${planned.offset}-${planned.offset + count - 1}` : "*"}/${total ?? "*"}`,
      };
      if (planned.unwrap) text = firstElement(text);
      else if (planned.single && !planned.scalar) {
        if (count !== 1)
          throw new RestError(
            406,
            "PGRST116",
            "Cannot coerce the result to a single JSON object",
            `The result contains ${count} rows`,
          );
        text = firstElement(text);
      }
      if (total !== null && planned.offset > total && planned.offset > 0)
        throw new RestError(416, "PGRST103", "Requested range not satisfiable");
      const partial = total !== null && count < total && planned.okStatus === 200;
      return {
        status: partial ? 206 : planned.okStatus,
        text: planned.head ? null : text,
        headers,
      };
    },
    { readOnly: planned.readOnly, timing },
  );
}

/** `[x]` → `x` without parsing, so numbers keep the database's exact digits. */
const firstElement = (text) => {
  const inner = text.trim().slice(1, -1).trim();
  return inner === "" ? "null" : inner;
};
