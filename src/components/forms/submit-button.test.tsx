import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const status = vi.hoisted(() => ({ pending: false }));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: () => status,
}));

import { SubmitButton } from "./submit-button";

describe("SubmitButton", () => {
  afterEach(() => void (status.pending = false));

  it("keeps the focus while it saves: switched off for people, not for the browser", () => {
    status.pending = true;
    const html = renderToStaticMarkup(<SubmitButton>Approve</SubmitButton>);
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it("does nothing when pressed again while it saves", () => {
    const press = (pending: boolean) => {
      status.pending = pending;
      const onClick = vi.fn();
      const preventDefault = vi.fn();
      SubmitButton({ children: "Approve", onClick }).props.onClick({ preventDefault });
      return { calls: onClick.mock.calls.length, stopped: preventDefault.mock.calls.length };
    };
    expect(press(true)).toEqual({ calls: 0, stopped: 1 });
    expect(press(false)).toEqual({ calls: 1, stopped: 0 });
  });

  it("is really disabled when the caller says so", () => {
    expect(renderToStaticMarkup(<SubmitButton disabled>Save</SubmitButton>)).toMatch(
      /\sdisabled=""/,
    );
  });
});
