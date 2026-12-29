import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";
import type { HaccpDraft } from "../../haccp/template";
import { PlanBuilder } from "./plan-builder";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock("../../haccp/actions", () => ({ saveDraft: vi.fn(), publishVersion: vi.fn() }));

const t = createTranslator({ locale: "en-GB", messages, namespace: "foodSafety.haccp" });
const draft: HaccpDraft = {
  scope: "Hot food",
  guide: "none",
  prerequisites: { cleaning: true, training: true, equipment: false, pest_control: "" },
  steps: [
    {
      name: "Delivery",
      description: "",
      hazards: [{ type: "allergen", description: "Wrong label", control: "Check it" }],
      ccp: {
        critical_limit: "8 °C or below",
        limit_value: 8,
        limit_unit: "°C",
        monitoring: "Probe",
        frequency: "Every delivery",
        responsible: "Chef",
        corrective_action: "Reject",
        verification: "",
        links: [],
      },
    },
    { name: "Storage", description: "", hazards: [], ccp: null },
  ],
};
const show = () =>
  drawn(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <PlanBuilder
        orgSlug="x"
        planId="p"
        versionId="v"
        savedAt="2026-12-29T09:00:00+00:00"
        initial={draft}
        equipment={[]}
        cleaningTasks={[]}
        publisherName="Priya"
        defaultReviewDate="2027-12-22"
        minReviewDate="2026-12-23"
        planHref="/"
      />
    </NextIntlClientProvider>,
  );

describe("HACCP plan editor", () => {
  it("keeps every step's fields in the page while its row is closed", async () => {
    // A closed row that took its fields away would lose what was typed in them.
    const html = await show();
    const rows = html.match(/<details[\s\S]*?<\/details>/g) ?? [];
    expect(rows).toHaveLength(2);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    for (const v of ["Delivery", "Wrong label", "Check it", "Every delivery", "Chef"])
      expect(rows[0]).toContain(`value="${v}"`);
    for (const v of ["8 °C or below", "Probe", "Reject"]) expect(rows[0]).toContain(`>${v}<`);
    expect(rows[1]).toContain('value="Storage"');
  });

  it("shows its starting point notice once, and a Save bar that covers nothing", async () => {
    const html = await show();
    expect(html.split(t("templateNote"))).toHaveLength(2);
    expect(html).toContain(t("builder.save"));
    expect(html).not.toContain("sticky");
  });
});
