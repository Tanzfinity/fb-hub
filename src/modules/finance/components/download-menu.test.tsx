import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));

import { DownloadMenu } from "./download-menu";

/** Every form of address the Finance pages pass. */
const ADDRESSES = {
  "cash flow, one company": "/app/oak/finance/cash-flow/download",
  "cash flow, several companies": "/app/oak/finance/cash-flow/download?company=c1",
  "profit and loss": "/app/oak/finance/profit-and-loss/download?month=2026-12&view=property",
  "gross profit": "/app/oak/finance/gross-profit/download?month=2026-12",
  "key figures": "/app/oak/finance/key-figures/download?",
  "money held": "/app/oak/finance/money-held/download?month=2026-12",
  "big purchases": "/app/oak/finance/capex/download?what=purchases&year=2026&property=all",
  "what we own": "/app/oak/finance/capex/download?what=items&property=all",
  "a budget": "/app/oak/finance/budgets/b1/download?v=2",
};

describe("DownloadMenu", () => {
  it.each(Object.entries(ADDRESSES))("%s: three addresses that open the route", async (_, href) => {
    const html = renderToStaticMarkup(await DownloadMenu({ href, name: "Page" }));
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
    const given = new URL(href, "http://x");
    expect(links).toHaveLength(3);
    links.forEach((link, i) => {
      const url = new URL(link, "http://x");
      expect(url.pathname).toBe(given.pathname);
      expect(url.searchParams.get("format")).toBe(["xlsx", "csv", "pdf"][i]);
      for (const [k, v] of given.searchParams) expect(url.searchParams.get(k)).toBe(v);
    });
  });
});
