import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { GLOBAL_ERROR_TEXT } from "./global-error-text";

vi.mock("./globals.css", () => ({}));
const { default: GlobalError } = await import("./global-error");

describe("the page shown when the layout itself fails", () => {
  it("has the same words as the other error pages", () => {
    const { errorTitle, errorBody, retry } = messages.errors;
    expect(GLOBAL_ERROR_TEXT).toEqual({ errorTitle, errorBody, retry });
  });

  it("draws a whole page with no provider around it", () => {
    const html = renderToStaticMarkup(<GlobalError />);
    expect(html).toMatch(/^<html lang="en-GB"/);
    expect(html).toContain("<main");
    expect(html).toContain(GLOBAL_ERROR_TEXT.retry);
  });
});
