import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeviceFrame } from "./device-frame";

describe("DeviceFrame", () => {
  it("renders a phone with hidden chrome and the screen content", () => {
    const html = renderToStaticMarkup(
      <DeviceFrame kind="phone" width="194px" time="09:30">
        <p>Screen</p>
      </DeviceFrame>,
    );
    expect(html).toContain("--w:194px");
    expect(html).toContain("<p>Screen</p>");
    expect(html).toMatch(/aria-hidden="true"[^>]*>[\s\S]*09:30/);
  });

  it("renders the laptop menu bar clock and browser title", () => {
    const html = renderToStaticMarkup(
      <DeviceFrame
        kind="laptop"
        menuClock="Sun 6 Dec 14:20"
        menuItems={["File", "Edit", "View", "History"]}
        browserTitle="Taventra Hub"
      >
        <div />
      </DeviceFrame>,
    );
    expect(html).toContain("Sun 6 Dec 14:20");
    expect(html).toContain("Taventra Hub");
    expect(html).toContain(
      "<span>File</span><span>Edit</span><span>View</span><span>History</span>",
    );
  });

  it("wraps laptop children in the fixed-size screen", () => {
    const html = renderToStaticMarkup(
      <DeviceFrame kind="laptop">
        <p>Dash</p>
      </DeviceFrame>,
    );
    expect(html).toMatch(/screenFixed[\s\S]*<p>Dash<\/p>/);
  });

  it("applies className and renders tablet children", () => {
    const html = renderToStaticMarkup(
      <DeviceFrame kind="tablet" className="extra" time="14:20">
        <p>Tab</p>
      </DeviceFrame>,
    );
    expect(html).toContain("extra");
    expect(html).toContain("<p>Tab</p>");
  });

  it("sizes a tablet from --w and omits the status strip without a time", () => {
    const html = renderToStaticMarkup(
      <DeviceFrame kind="tablet" width="480px">
        <p>Tab</p>
      </DeviceFrame>,
    );
    expect(html).toContain("--w:480px");
    expect(html).not.toMatch(/tabletStatus/);
    expect(
      renderToStaticMarkup(
        <DeviceFrame kind="tablet" time="14:20">
          <p>Tab</p>
        </DeviceFrame>,
      ),
    ).toMatch(/tabletStatus/);
  });

  it.each(["phone", "laptop", "tablet"] as const)(
    "%s markup never names Apple products",
    (kind) => {
      const html = renderToStaticMarkup(
        <DeviceFrame kind={kind}>
          <div />
        </DeviceFrame>,
      );
      expect(html).not.toMatch(/iphone|macbook|apple|dynamic.?island/i);
    },
  );
});
