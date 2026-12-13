import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProgressTrack } from "./progress-track";

describe("ProgressTrack", () => {
  it("is a named progress bar with its values", () => {
    const html = renderToStaticMarkup(<ProgressTrack value={2} max={5} label="Checks done" />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-label="Checks done"');
    expect(html).toContain('aria-valuenow="2"');
    expect(html).toContain('aria-valuemax="5"');
    expect(html).toContain("width:40%");
  });

  it("fills with the blue-to-teal strip on the pale track", () => {
    const html = renderToStaticMarkup(<ProgressTrack value={1} max={2} label="x" />);
    expect(html).toContain("bg-chart-track");
    expect(html).toContain("bg-(image:--strip-1)");
  });

  it("keeps the fill between 0% and 100%, and 0% when there is nothing to do", () => {
    expect(renderToStaticMarkup(<ProgressTrack value={9} max={3} label="x" />)).toContain(
      "width:100%",
    );
    expect(renderToStaticMarkup(<ProgressTrack value={0} max={0} label="x" />)).toContain(
      "width:0%",
    );
  });
});
