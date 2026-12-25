import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RotaHead } from "./rota-head";

// The "?" panel has its own tests (page-help.test.tsx); here it stands in as a marker.
vi.mock("@/components/help/page-help", () => ({ PageHelp: () => <span data-page-help-stub /> }));

describe("RotaHead", () => {
  it("has one help button, straight after the title", () => {
    const html = renderToStaticMarkup(
      <RotaHead title="Rota" line="Week 52" actions={<b>Print</b>} />,
    );
    expect(html.match(/data-page-help-stub/g)).toHaveLength(1);
    expect(html).toContain("</h1><span data-page-help-stub");
  });
});
