import "server-only";

import { inflateRawSync } from "node:zlib";

/** The most an .xlsx may hold once unpacked. */
export const UNPACKED_MAX_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 1000;
const MAX_MERGED_CELLS = 100_000;
const LAST_ROW = 1_048_576;

/** The parts needed to read cells. Pictures, themes, comments and the rest are never unpacked. */
const NEEDED =
  /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/sheet\d+\.xml)$/;

/** The workbook would take too much memory or time to open. */
export class WorkbookTooLarge extends Error {}

const bad = () => new Error("not a readable workbook");

/**
 * Checks an uploaded .xlsx (a zip) and gives back a plain, uncompressed zip with only the parts
 * needed to read cells. A small file can unpack to gigabytes, and its own list of sizes can lie,
 * so both the list and the real unpacking are capped. The reader gets the new zip, never the
 * upload, so it cannot see anything that was not checked here.
 */
export function safeWorkbook(upload: Buffer): Buffer {
  const end = upload.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + 22 > upload.length) throw bad();
  const count = upload.readUInt16LE(end + 10);
  if (count > MAX_ENTRIES) throw new WorkbookTooLarge();

  const parts = new Map<string, { method: number; packed: Buffer; crc: number }>();
  let declared = 0;
  let at = upload.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    // Reads past the end of the file throw, which callers treat as unreadable.
    if (upload.readUInt32LE(at) !== 0x02014b50) throw bad();
    const nameLength = upload.readUInt16LE(at + 28);
    const name = upload.toString("utf8", at + 46, at + 46 + nameLength).replace(/^\//, "");
    if (NEEDED.test(name)) {
      if (parts.has(name)) throw bad();
      const packedSize = upload.readUInt32LE(at + 20);
      declared += upload.readUInt32LE(at + 24);
      const local = upload.readUInt32LE(at + 42);
      if (upload.readUInt32LE(local) !== 0x04034b50) throw bad();
      const from = local + 30 + upload.readUInt16LE(local + 26) + upload.readUInt16LE(local + 28);
      if (from + packedSize > upload.length) throw bad();
      parts.set(name, {
        method: upload.readUInt16LE(at + 10),
        packed: upload.subarray(from, from + packedSize),
        crc: upload.readUInt32LE(at + 16),
      });
    }
    at += 46 + nameLength + upload.readUInt16LE(at + 30) + upload.readUInt16LE(at + 32);
  }
  if (declared > UNPACKED_MAX_BYTES) throw new WorkbookTooLarge();

  let left = UNPACKED_MAX_BYTES;
  const unpacked = [...parts].map(([name, { method, packed, crc }]) => {
    const data = unpack(method, packed, left);
    left -= data.length;
    if (name.startsWith("xl/worksheets/")) checkSheet(data.toString("utf8"));
    return { name: Buffer.from(name), data, crc };
  });
  return plainZip(unpacked);
}

function unpack(method: number, packed: Buffer, most: number): Buffer {
  if (method === 0) {
    if (packed.length > most) throw new WorkbookTooLarge();
    return packed;
  }
  if (method !== 8) throw bad();
  if (most < 1) throw new WorkbookTooLarge();
  try {
    return inflateRawSync(packed, { maxOutputLength: most });
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw new WorkbookTooLarge();
    throw e;
  }
}

const column = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

/** The attributes of every `<name …>`: a ">" inside quotes does not end the tag. */
const tags = (xml: string, name: string) =>
  xml.matchAll(new RegExp(`<${name}\\b((?:[^>"']|"[^"]*"|'[^']*')*)`, "g"));

/** A few bytes can ask for billions of cells: a huge merged block, or a row number in the billions. */
function checkSheet(text: string) {
  const xml = text.replace(/^\uFEFF?<\?xml[^<>]*\?>/, "");
  // Comments and the like never appear in a saved sheet, and could hide a tag from this check.
  if (xml.includes("<!") || xml.includes("<?")) throw bad();
  for (const [, attributes] of tags(xml, "row")) {
    for (const [, r] of attributes.matchAll(/\sr\s*=\s*["']([^"']*)/g)) {
      if (!/^\d{1,7}$/.test(r) || Number(r) < 1 || Number(r) > LAST_ROW) throw bad();
    }
  }
  let merged = 0;
  for (const [, attributes] of tags(xml, "mergeCell")) {
    const refs = [...attributes.matchAll(/\sref\s*=\s*["']([^"']*)/g)];
    const m = refs.length === 1 && /^([A-Z]{1,3})(\d{1,7}):([A-Z]{1,3})(\d{1,7})$/.exec(refs[0][1]);
    if (!m) throw bad();
    merged +=
      (Math.abs(column(m[3]) - column(m[1])) + 1) * (Math.abs(Number(m[4]) - Number(m[2])) + 1);
    if (merged > MAX_MERGED_CELLS) throw new WorkbookTooLarge();
  }
}

/** A zip with nothing compressed. */
function plainZip(parts: { name: Buffer; data: Buffer; crc: number }[]): Buffer {
  const files: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, data, crc } of parts) {
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    files.push(local, name, data);
    list.push(entry, name);
    at += 30 + name.length + data.length;
  }
  const entries = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, entries, end]);
}
