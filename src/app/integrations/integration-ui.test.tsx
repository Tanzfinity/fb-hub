import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getIntegration } from "./integrations";
import { IntegrationLogo } from "./integration-ui";

const withLogo = getIntegration("opera_cloud")!;
const lettermarkOnly = getIntegration("payroll_csv")!;

describe("IntegrationLogo", () => {
  it("is decorative on a tile, where the name is already visible", () => {
    const html = renderToStaticMarkup(<IntegrationLogo integration={withLogo} alt="" />);
    expect(html).toContain('alt=""');
  });

  it("keeps a meaningful alt for a real logo on the detail page", () => {
    const html = renderToStaticMarkup(<IntegrationLogo integration={withLogo} alt="Oracle logo" />);
    expect(html).toContain('alt="Oracle logo"');
  });

  it("hides a lettermark from assistive technology", () => {
    const html = renderToStaticMarkup(<IntegrationLogo integration={lettermarkOnly} alt="x" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain("aria-label");
  });
});
