import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge Tailwind class names, letting later classes win. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Returns a safe internal redirect path, or the fallback.
 * Blocks open redirects such as "//evil.com" or "https://evil.com".
 */
export function safeNextPath(value: unknown, fallback = "/app"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.length > 512) return fallback;
  // Browsers drop tabs and newlines and treat "\\" as "/", so "/\t/evil.com"
  // would leave the site. Refuse control characters and backslashes outright,
  // then make sure the path still resolves to this origin.
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  try {
    if (new URL(value, "http://internal.invalid").origin !== "http://internal.invalid")
      return fallback;
  } catch {
    return fallback;
  }
  return value;
}

/** Turns an organisation name into a URL-friendly slug suggestion. */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}
