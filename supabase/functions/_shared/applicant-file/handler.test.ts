import { describe, expect, it, vi } from "vitest";
import { MAX_FILE_BYTES, checkPdf, handleFile, isTicket } from "./handler";

const bytes = (text: string) => new TextEncoder().encode(text);
const pdf = bytes("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const ticket = "a1".repeat(24);

const deps = () => ({
  claim: vi.fn(async () => ({ id: "one", path: "org/person/one.pdf" })),
  upload: vi.fn(async () => {}),
  stored: vi.fn(async () => {}),
  log: vi.fn(),
});
const send = (body: BodyInit | null, headers: Record<string, string> = {}, method = "POST") =>
  new Request("https://files.example/applicant-file", {
    method,
    body,
    headers: { "x-file-ticket": ticket, ...headers },
  });

describe("checkPdf", () => {
  it("takes a PDF and nothing that only looks like one", () => {
    expect(checkPdf(pdf)).toBeNull();
    expect(checkPdf(new Uint8Array())).toBe("empty");
    // renamed files: a web page, a program, a picture, an Office file
    for (const wrong of [
      "<html><script>alert(1)</script>",
      "MZ\u0090",
      "\u0089PNG",
      "PK\u0003\u0004",
    ])
      expect(checkPdf(bytes(wrong))).toBe("not_pdf");
    // a PDF hidden behind a web page, and a header with no end
    expect(checkPdf(bytes(`<html>%PDF-1.7 ... %%EOF`))).toBe("not_pdf");
    expect(checkPdf(bytes(` %PDF-1.7 ... %%EOF`))).toBe("not_pdf");
    expect(checkPdf(bytes("%PDF-1.7 <script>alert(1)</script>"))).toBe("not_pdf");
    expect(checkPdf(bytes("%PDF-"))).toBe("not_pdf");
  });

  it("has a limit of 5 MB", () => {
    const big = new Uint8Array(MAX_FILE_BYTES);
    big.set(bytes("%PDF-1.7"), 0);
    big.set(bytes("%%EOF"), big.length - 5);
    expect(checkPdf(big)).toBeNull();
    const over = new Uint8Array(MAX_FILE_BYTES + 1);
    over.set(big, 0);
    expect(checkPdf(over)).toBe("too_large");
  });
});

describe("isTicket", () => {
  it("takes 48 small hex letters only", () => {
    expect(isTicket(ticket)).toBe(true);
    for (const wrong of [null, "", ticket.toUpperCase(), ticket + "a", "../../x", "' or 1=1 --"])
      expect(isTicket(wrong)).toBe(false);
  });
});

describe("handleFile", () => {
  it("stores the file under the path that the database gives", async () => {
    const d = deps();
    const r = await handleFile(send(pdf, { "x-path": "somebody/else.pdf" }), d);
    expect(r.status).toBe(200);
    expect(d.claim).toHaveBeenCalledExactlyOnceWith(ticket);
    expect(d.upload).toHaveBeenCalledExactlyOnceWith("org/person/one.pdf", expect.any(Uint8Array));
    expect(d.stored).toHaveBeenCalledExactlyOnceWith("one");
  });

  it("does not use up the ticket for a file that is refused", async () => {
    const d = deps();
    expect((await handleFile(send("<html></html>"), d)).status).toBe(400);
    expect((await handleFile(send(null), d)).status).toBe(400);
    expect((await handleFile(send(pdf, { "x-file-ticket": "no" }), d)).status).toBe(400);
    expect((await handleFile(send(null, {}, "GET"), d)).status).toBe(405);
    expect(d.claim).not.toHaveBeenCalled();
  });

  it("stops reading at the limit when the length is not given", async () => {
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        sent += 1_000_000;
        c.enqueue(new Uint8Array(1_000_000));
      },
    });
    const d = deps();
    const req = new Request("https://files.example", {
      method: "POST",
      body,
      headers: { "x-file-ticket": ticket },
      duplex: "half",
    } as RequestInit);
    expect((await handleFile(req, d)).status).toBe(413);
    expect(sent).toBeLessThan(9_000_000);
    expect(d.claim).not.toHaveBeenCalled();
  });

  it("refuses a used ticket, and a failure says no more than its step", async () => {
    const used = { ...deps(), claim: vi.fn(async () => null) };
    expect((await handleFile(send(pdf), used)).status).toBe(403);
    expect(used.upload).not.toHaveBeenCalled();
    const broken = {
      ...deps(),
      upload: vi.fn(async () => {
        throw new Error("org/person/one.pdf exists");
      }),
    };
    const r = await handleFile(send(pdf), broken);
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "upload_failed" });
    expect(JSON.stringify(broken.log.mock.calls)).not.toMatch(/person|a1a1/);
    expect(broken.stored).not.toHaveBeenCalled();
  });

  it("answers the browser's question before the upload", async () => {
    const r = await handleFile(send(null, {}, "OPTIONS"), deps());
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-headers")).toContain("x-file-ticket");
  });
});
