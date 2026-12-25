import "server-only";

import { crc32, inflateRawSync } from "node:zlib";

/** The most an .xlsx may hold once unpacked. */
export const UNPACKED_MAX_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 1000;
/** In the whole workbook. The reader compares every merged block with every other. */
const MAX_MERGED_CELLS = 100_000;
const MAX_MERGES = 5000;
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
  const parts = new Map<string, Part>();
  for (const part of listParts(upload)) parts.set(part.name, part);
  const declared = [...parts.values()].reduce((sum, p) => sum + p.size, 0);
  if (declared > UNPACKED_MAX_BYTES) throw new WorkbookTooLarge();

  const merged = { blocks: 0, cells: 0 };
  let left = UNPACKED_MAX_BYTES;
  const unpacked = [...parts].map(([name, { method, packed }]) => {
    const data = unpack(method, packed, left);
    left -= data.length;
    if (name.startsWith("xl/worksheets/")) checkSheet(data.toString("utf8"), merged);
    if (name === "xl/workbook.xml")
      return { name: Buffer.from(name), data: withoutNames(data.toString("utf8")) };
    return { name: Buffer.from(name), data };
  });
  return plainZip(unpacked);
}

type Part = { name: string; method: number; packed: Buffer; size: number };

const signature = (kind: number, version: number) => Buffer.from([0x50, 0x4b, kind, version]);
const END = signature(5, 6);
const BIG_END = signature(6, 6);
const BIG_END_PLACE = signature(6, 7);
/** "Look in the zip64 field instead": for files over 4 GB, or programs that always write it. */
const IN_BIG_FIELD = 0xffffffff;

/** An 8-byte number. One too large to be a place in the file fails wherever it is used. */
const int64 = (b: Buffer, at: number) => Number(b.readBigUInt64LE(at));

/**
 * The needed parts, from the zip's list at its end. Like the reader used before (JSZip), it takes
 * zip64 files and files with something in front of the zip. Reads past the end of the file throw,
 * which callers treat as unreadable. No size here is trusted: see `unpack`.
 */
function listParts(upload: Buffer): Part[] {
  const end = upload.lastIndexOf(END);
  if (end < 0) throw bad();
  let length = upload.readUInt32LE(end + 12);
  let start = upload.readUInt32LE(end + 16);
  let listEnd = end;
  const count = upload.readUInt16LE(end + 10);
  if (count === 0xffff || length === IN_BIG_FIELD || start === IN_BIG_FIELD) {
    const place = upload.lastIndexOf(BIG_END_PLACE, end);
    if (place < 0) throw bad();
    // Where it says it is or, with something in front of the zip, the last one before.
    let big = int64(upload, place + 8);
    if (!upload.subarray(big, big + 4).equals(BIG_END)) big = upload.lastIndexOf(BIG_END, place);
    if (big < 0) throw bad();
    length = int64(upload, big + 40);
    start = int64(upload, big + 48);
    listEnd = big;
  }
  // Places are counted from the start of the zip, which may not be the start of the file.
  const zero = listEnd - length - start;
  if (zero < 0) throw bad();

  const parts: Part[] = [];
  let at = zero + start;
  // The entries themselves are counted: the number the file gives can be wrong.
  for (let entries = 1; at < listEnd && upload.readUInt32LE(at) === 0x02014b50; entries++) {
    if (entries > MAX_ENTRIES) throw new WorkbookTooLarge();
    const nameEnd = at + 46 + upload.readUInt16LE(at + 28);
    const extraEnd = nameEnd + upload.readUInt16LE(at + 30);
    const name = upload.toString("utf8", at + 46, nameEnd).replace(/^\//, "");
    if (NEEDED.test(name)) {
      if (upload.readUInt16LE(at + 8) & 1) throw bad(); // encrypted
      const { size, packedSize, local } = whereIs(upload, at, nameEnd, extraEnd);
      const head = zero + local;
      if (upload.readUInt32LE(head) !== 0x04034b50) throw bad();
      const from = head + 30 + upload.readUInt16LE(head + 26) + upload.readUInt16LE(head + 28);
      if (from + packedSize > upload.length) throw bad();
      parts.push({
        name,
        method: upload.readUInt16LE(at + 10),
        packed: upload.subarray(from, from + packedSize),
        size,
      });
    }
    at = extraEnd + upload.readUInt16LE(at + 32);
  }
  return parts;
}

/** An entry's sizes and place, from its zip64 field where the normal ones say so. */
function whereIs(upload: Buffer, at: number, extraStart: number, extraEnd: number) {
  let size = upload.readUInt32LE(at + 24);
  let packedSize = upload.readUInt32LE(at + 20);
  let local = upload.readUInt32LE(at + 42);
  for (let f = extraStart; f + 4 <= extraEnd; f += 4 + upload.readUInt16LE(f + 2)) {
    if (upload.readUInt16LE(f) !== 1) continue;
    // Only the values that did not fit are here, in this order.
    let next = f + 4;
    const take = () => int64(upload, (next += 8) - 8);
    if (size === IN_BIG_FIELD) size = take();
    if (packedSize === IN_BIG_FIELD) packedSize = take();
    if (local === IN_BIG_FIELD) local = take();
    break;
  }
  return { size, packedSize, local };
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

/** Parts of an XML text that hold no tags, whatever is written in them. */
const NOT_TAGS = [
  ["<!--", "-->"],
  ["<![CDATA[", "]]>"],
  ["<?", "?>"],
];
const TAG = /<([^\s<>"'=]+?)((?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?)>/y;

/**
 * Every tag of an XML text with its attributes, in one pass, as an XML reader sees them: a ">" in
 * quotes does not end a tag, and comments, CDATA and instructions are stepped over whole.
 * Anything that does not read this way (or a DOCTYPE, never in a saved sheet) is refused.
 */
function* tags(
  xml: string,
): Generator<[name: string, attributes: string, from: number, to: number]> {
  for (let at = xml.indexOf("<"); at >= 0; at = xml.indexOf("<", at)) {
    const skip = NOT_TAGS.find(([open]) => xml.startsWith(open, at));
    if (skip) {
      const end = xml.indexOf(skip[1], at + skip[0].length);
      if (end < 0) throw bad();
      at = end + skip[1].length;
      continue;
    }
    TAG.lastIndex = at;
    const m = xml[at + 1] === "!" ? null : TAG.exec(xml);
    if (!m) throw bad();
    yield [m[1].replace(/\/$/, ""), m[2], at, at + m[0].length];
    at += m[0].length;
  }
}

/** The values of one attribute, read from the start so that quoted text is never taken for one. */
const values = (attributes: string, name: string) =>
  [...attributes.matchAll(/([^\s=]+)\s*=\s*("[^"]*"|'[^']*')/g)]
    .filter((m) => m[1] === name)
    .map((m) => m[2].slice(1, -1));

/** A few bytes can ask for billions of cells: a huge merged block, or a row number in the billions. */
function checkSheet(xml: string, merged: { blocks: number; cells: number }) {
  for (const [name, attributes] of tags(xml)) {
    if (name === "row") {
      for (const r of values(attributes, "r"))
        if (!/^\d{1,7}$/.test(r) || Number(r) < 1 || Number(r) > LAST_ROW) throw bad();
    } else if (name === "mergeCell") {
      // "A1:B2", also written "$A$1:$B$2", or one cell.
      const refs = values(attributes, "ref");
      const m = /^([A-Z]{1,3})(\d{1,7})(?::([A-Z]{1,3})(\d{1,7}))?$/.exec(
        refs.length === 1 ? refs[0].replaceAll("$", "") : "",
      );
      if (!m) throw bad();
      const [, left, top, right = left, bottom = top] = m;
      if (Math.max(Number(top), Number(bottom)) > LAST_ROW) throw bad();
      merged.blocks++;
      merged.cells +=
        (Math.abs(column(right) - column(left)) + 1) * (Math.abs(Number(bottom) - Number(top)) + 1);
      if (merged.cells > MAX_MERGED_CELLS || merged.blocks > MAX_MERGES)
        throw new WorkbookTooLarge();
    }
  }
}

/**
 * The workbook without its named cells. Imports never use them, and the reader makes a cell for
 * every one: a single name can cover a whole sheet.
 */
function withoutNames(xml: string): Buffer {
  let kept = "";
  let copied = 0;
  let open = -1;
  for (const [name, , from, to] of tags(xml)) {
    if (name === "definedNames" && open < 0 && xml[to - 2] !== "/") open = from;
    if (name === "/definedNames" && open >= 0) {
      kept += xml.slice(copied, open);
      copied = to;
      open = -1;
    }
  }
  if (open >= 0) throw bad();
  return Buffer.from(kept + xml.slice(copied));
}

/** A zip with nothing compressed. */
function plainZip(parts: { name: Buffer; data: Buffer }[]): Buffer {
  const files: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, data } of parts) {
    const crc = crc32(data);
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
