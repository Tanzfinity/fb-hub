import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/en-GB.json";

vi.mock("./actions", () => ({ requestAccess: vi.fn(), newAccessChallenge: vi.fn() }));

const { RequestAccessForm } = await import("./request-access-form");

function render(node: React.ReactNode) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
}

const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

describe("RequestAccessForm ids", () => {
  it("keeps the ra- ids with no prefix (the /request-access page is unchanged)", () => {
    const html = render(<RequestAccessForm challenge={null} />);
    for (const id of [
      "ra-business",
      "ra-contact",
      "ra-email",
      "ra-phone",
      "ra-message",
      "ra-website",
    ]) {
      expect(ids(html)).toContain(id);
    }
    expect(html).toContain('for="ra-business"');
  });

  it("gives two forms on one page no shared ids", () => {
    const a = ids(render(<RequestAccessForm challenge={null} idPrefix="lp1" />));
    const b = ids(render(<RequestAccessForm challenge={null} idPrefix="lp2" />));
    expect(a).toContain("lp1-business");
    expect(b).toContain("lp2-website");
    expect(a.filter((id) => b.includes(id))).toEqual([]);
  });
});
