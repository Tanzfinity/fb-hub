import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setCurrentProperty = vi.hoisted(() => vi.fn<(f: FormData) => Promise<void>>(async () => {}));
vi.mock("@/core/property-actions", () => ({ setCurrentProperty }));

import { safeTarget, viaProperty } from "../../_lib/property-link";
import { GET } from "./route";

const click = (
  url: string,
  headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
) =>
  GET(new NextRequest(`https://hub.test${url}`, { headers }), {
    params: Promise.resolve({ orgSlug: "hotel", departmentId: "d1" }),
  });

beforeEach(() => setCurrentProperty.mockClear());

describe("opening a page at the department's own property", () => {
  it("chooses the property, then goes on with the query and the place on the page", async () => {
    const res = await click(
      viaProperty("/app/hotel", "d1", "l2", "/app/hotel/spa/diary?view=day#spa-book"),
    );
    const sent = setCurrentProperty.mock.calls[0][0];
    expect(Object.fromEntries(sent)).toEqual({ orgSlug: "hotel", propertyId: "l2" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/app/hotel/spa/diary?view=day#spa-book");
  });

  it("changes nothing for another site, a typed address or a prefetch, but still goes on", async () => {
    const url = viaProperty("/app/hotel", "d1", "l2", "/app/hotel/rota");
    for (const headers of [
      { "sec-fetch-site": "cross-site" },
      {},
      { "sec-fetch-site": "same-origin", "sec-purpose": "prefetch" },
      { "sec-fetch-site": "same-origin", "next-router-prefetch": "1" },
    ] as Record<string, string>[]) {
      expect((await click(url, headers)).headers.get("location")).toBe("/app/hotel/rota");
    }
    expect(setCurrentProperty).not.toHaveBeenCalled();
  });

  it("never leaves this business", async () => {
    for (const to of [
      "https://evil.test/app/hotel/rota",
      "//evil.test/app/hotel/",
      "/app/y/rota",
      "/app/hotel/../y/rota",
      "/app/hotel/..\\..\\\\evil.test",
      "/app/hotel/departments/d1/open?at=l2&to=/app/hotel/rota",
      "",
    ]) {
      expect(safeTarget("/app/hotel", to), to).toBeNull();
      const res = await click(viaProperty("/app/hotel", "d1", "l2", to));
      expect(res.headers.get("location"), to).toBe("/app/hotel");
    }
  });
});
