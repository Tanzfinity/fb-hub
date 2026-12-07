import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Input, Select } from "./form-controls";

describe("form controls", () => {
  it("Input is rounded-sm and 44px high", () => {
    const html = renderToStaticMarkup(<Input />);
    expect(html).toContain("rounded-sm");
    expect(html).toContain("h-11");
  });

  it("Input uses 16px text on phones and a stronger error border", () => {
    const html = renderToStaticMarkup(<Input />);
    expect(html).toContain("text-base");
    expect(html).toContain("sm:text-[15px]");
    expect(html).toContain("aria-invalid:border-2");
  });

  it("Select is rounded-sm and 44px high", () => {
    const html = renderToStaticMarkup(<Select />);
    expect(html).toContain("rounded-sm");
    expect(html).toContain("h-11");
  });
});
