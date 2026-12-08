import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Input, Label, Select, Textarea } from "./form-controls";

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

  it("keeps 16px text on phones for every field, so iOS does not zoom", () => {
    for (const html of [renderToStaticMarkup(<Select />), renderToStaticMarkup(<Textarea />)]) {
      expect(html).toContain("text-base");
      expect(html).toContain("sm:text-[15px]");
    }
  });

  it("labels are 13px semibold (navy boards)", () => {
    const html = renderToStaticMarkup(<Label>Name</Label>);
    expect(html).toContain("text-[13px]");
    expect(html).toContain("font-semibold");
  });
});
