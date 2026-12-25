// Runs public/embed/spa.js and events.js, the scripts businesses put on their own websites, against a small
// stand-in for a web page.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const HUB = "https://hub.example.com";

type Frame = {
  src: string;
  title: string;
  allow: string;
  style: Record<string, string>;
  contentWindow: object;
};
type Box = {
  getAttribute: (n: string) => string | null;
  setAttribute: (n: string, v: string) => void;
  frames: Frame[];
  appendChild: (f: Frame) => void;
};

function page(form: string, names: string[]) {
  const SCRIPT = readFileSync(`public/embed/${form}.js`, "utf8");
  const boxes: Box[] = names.map((name) => {
    const attributes: Record<string, string> = { [`data-taventra-${form}`]: name };
    const frames: Frame[] = [];
    return {
      frames,
      getAttribute: (n) => attributes[n] ?? null,
      setAttribute: (n, v) => void (attributes[n] = v),
      appendChild: (f) => void frames.push(f),
    };
  });
  const listeners: ((e: { origin: string; source: object; data: unknown }) => void)[] = [];
  const window = {
    location: { origin: "https://www.hotel.co.uk" },
    addEventListener: (_: string, fn: (typeof listeners)[number]) => listeners.push(fn),
  };
  const document = {
    readyState: "complete",
    currentScript: { src: `${HUB}/embed/${form}.js` },
    querySelectorAll: () => boxes,
    createElement: () => ({ style: {}, contentWindow: {}, setAttribute() {} }),
    addEventListener() {},
  };
  const run = () => vm.runInNewContext(SCRIPT, { window, document, URL, encodeURIComponent });
  const say = (origin: string, source: object, data: unknown) =>
    listeners.forEach((fn) => fn({ origin, source, data }));
  return { boxes, run, say };
}

describe.each(["spa", "events"])("embed/%s.js", (form) => {
  const height = (value: unknown) => ({ type: `taventra-${form}-height`, height: value });

  it("adds one titled frame to each box, and none twice", () => {
    const p = page(form, ["oak-spa", "ash-spa"]);
    p.run();
    p.run();
    expect(p.boxes.map((b) => b.frames.length)).toEqual([1, 1]);
    const frame = p.boxes[0].frames[0];
    expect(frame.src).toBe(`${HUB}/embed/${form}/oak-spa?site=https%3A%2F%2Fwww.hotel.co.uk`);
    expect(frame.title).toBeTruthy();
  });

  it("ignores a box whose name is not a page name", () => {
    const p = page(form, ["../app", "", "Oak Spa"]);
    p.run();
    expect(p.boxes.map((b) => b.frames.length)).toEqual([0, 0, 0]);
  });

  it("follows the height sent by its own frame only, within limits", () => {
    const p = page(form, ["oak-spa", "ash-spa"]);
    p.run();
    const [a, b] = p.boxes.map((x) => x.frames[0]);
    p.say(HUB, a.contentWindow, height(640));
    expect(a.style.height).toBe("640px");
    expect(b.style.height).not.toBe("640px");
    p.say("https://evil.example", a.contentWindow, height(900));
    p.say(HUB, {}, height(900));
    p.say(HUB, a.contentWindow, { type: "other", height: 900 });
    p.say(HUB, a.contentWindow, height("900"));
    p.say(HUB, a.contentWindow, height(NaN));
    expect(a.style.height).toBe("640px");
    p.say(HUB, a.contentWindow, height(99999));
    expect(a.style.height).toBe("5000px");
    p.say(HUB, a.contentWindow, height(1));
    expect(a.style.height).toBe("200px");
  });
});
