/** Colour sums for a business's colours: hex in, hex out. Lightness and hue are OKLCH. */

type Lch = readonly [lightness: number, chroma: number, hue: number];

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function lch(hex: string): Lch {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    Math.hypot(a, c),
    Math.atan2(c, a),
  ];
}

/** The nearest colour a screen can show: the chroma gives way, never the lightness or the hue. */
export function fromLch(lightness: number, chroma: number, hue: number): string {
  for (let c = chroma; ; c = Math.max(0, c - 0.002)) {
    const a = c * Math.cos(hue);
    const b = c * Math.sin(hue);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (c === 0 || rgb.every((x) => x > -0.0005 && x < 1.0005))
      return `#${rgb
        .map((x) => Math.round(fromLinear(Math.min(1, Math.max(0, x))) * 255))
        .map((x) => Math.min(255, Math.max(0, x)).toString(16).padStart(2, "0"))
        .join("")}`;
  }
}

/** The hue of `hex` at another lightness, with at most `chroma` and at most `vivid` times its own. */
export function at(hex: string, lightness: number, chroma = 1, vivid = 1): string {
  const [, c, h] = lch(hex);
  return fromLch(lightness, Math.min(chroma, c * vivid), h);
}

/** How far apart two colours look (CIE76, as in contrast.test.ts): above about 25 is easy to tell. */
export function difference(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = channels(hex).map(toLinear);
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
}

/** `hex` made darker (-1) or lighter (1) in small steps until it passes. */
export function until(hex: string, step: -1 | 1, passes: (hex: string) => boolean): string {
  const [start, c, h] = lch(hex);
  let lightness = start;
  let value = hex;
  while (!passes(value)) {
    lightness += step * 0.005;
    if (step < 0 ? lightness < 0.05 : lightness > 0.999) {
      const end = step < 0 ? "#000000" : "#ffffff";
      if (passes(end)) return end;
      throw new Error("No readable shade");
    }
    value = fromLch(lightness, c, h);
  }
  return value;
}

/** "#0F5C6E" or "0f5c6e", as a person or a brand sheet writes it, to "#0f5c6e"; else null. */
export function readHex(text: string): string | null {
  const hex = `#${text.trim().replace(/^#/, "").toLowerCase()}`;
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : null;
}
