import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { guideForPath, helpGuides } from "./guides";

const at = (rest: string) => guideForPath(`/app/oakmere${rest}`)?.slug;

describe("guideForPath (Phase A5: help on every page)", () => {
  it("finds the guide for a page and for the pages below it", () => {
    expect(at("/stock")).toBe("count-your-stock");
    expect(at("/stock/items/123")).toBe("count-your-stock");
    expect(at("/events/abc/sheet")).toBe("plan-an-event");
  });

  it("prefers the most specific route", () => {
    expect(at("/rota")).toBe("build-and-publish-the-rota");
    expect(at("/rota/me")).toBe("your-shifts-and-leave");
    expect(at("/rota/clocking")).toBe("use-the-clock-in-tablet");
    expect(at("/food-safety")).toBe("record-temperatures-cleaning-and-deliveries");
    expect(at("/food-safety/haccp/plan")).toBe("haccp-and-suppliers");
  });

  it("matches whole path segments only", () => {
    expect(at("/rotation")).toBeUndefined();
    expect(at("/spa-extra")).toBeUndefined();
  });

  it("gives Overview its own guide, only on the Overview itself", () => {
    expect(at("")).toBe("find-your-way-around");
    expect(at("/")).toBe("find-your-way-around");
  });

  it("covers the new guides", () => {
    expect(at("/spa")).toBe("spa-treatments-and-bookings");
    expect(at("/departments/abc")).toBe("your-department-dashboard");
    expect(at("/housekeeping/lost-property")).toBe("housekeeping-and-lost-property");
    expect(at("/kitchen")).toBe("restaurant-kitchen-and-bar");
    expect(at("/inbox")).toBe("my-work-and-search");
    expect(at("/search")).toBe("my-work-and-search");
    expect(at("/stock/costing")).toBe("cost-a-dish");
    expect(at("/stock")).toBe("count-your-stock");
  });

  it("gives nothing outside a workspace or for a page with no guide", () => {
    expect(guideForPath("/help")).toBeUndefined();
    expect(at("/nowhere")).toBeUndefined();
  });

  it("has a guide for every workspace page, so a new page cannot be forgotten", () => {
    const root = path.join(process.cwd(), "src/app/app/[orgSlug]");
    const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => path.basename(file) === "page.tsx")
      .map((file) => path.dirname(file))
      .filter((dir) => dir !== "[...unknown]")
      .map((dir) => (dir === "." ? "" : `/${dir.replace(/\[\w+\]/g, "abc")}`));
    expect(pages.length).toBeGreaterThan(100);
    expect(pages.filter((page) => !at(page))).toEqual([]);
  });

  it("only names pages that exist", () => {
    const root = path.join(process.cwd(), "src/app/app/[orgSlug]");
    const folders = new Set(
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name))),
    );
    const routes = helpGuides.flatMap((g) => g.routes ?? []).filter((route) => route !== "");
    expect(routes.filter((route) => !folders.has(route))).toEqual([]);
  });

  it("opens the guide for the job on the page, not a neighbour's", () => {
    const expected: Record<string, string> = {
      "/allergens": "check-allergens-for-a-guest",
      "/finance/count": "count-a-till",
      "/finance/daily-close": "close-the-day",
      "/finance/costs": "add-bills-and-monthly-costs",
      "/finance/costs/abc": "check-a-bill",
      "/finance/send-bill": "send-a-bill",
      "/finance/setup/bills": "approve-bills",
      "/finance/daily-close/abc/2026-11-06": "close-the-day",
      "/finance/setup/daily-close": "close-the-day",
      "/finance/setup": "set-up-finance",
      "/finance/gross-profit": "read-your-gross-profit",
      "/finance/money-held": "money-you-hold-for-guests",
      "/finance/cash-flow": "read-your-cash-flow",
      "/allergens/check": "check-allergens-for-a-guest",
      "/allergens/dishes/abc": "approve-allergen-information",
      "/approvals": "my-work-and-search",
      "/approvals/requests": "record-and-approve-leave",
      "/bar/refusals": "prep-86-and-refusals",
      "/briefings/new": "daily-briefings",
      "/checklists/runs/abc": "complete-a-checklist",
      "/checklists/templates/new": "create-checklists",
      "/clock": "clock-in-and-out",
      "/events/enquiries": "take-event-enquiries-on-your-website",
      "/events/settings": "plan-an-event",
      "/events/abc/documents/contract": "send-event-proposals-and-contracts",
      "/events/abc/documents/view/def": "send-event-proposals-and-contracts",
      "/events/abc/edit": "plan-an-event",
      "/events/settings/contracts": "send-event-proposals-and-contracts",
      "/events/abc/invoices/deposit/check": "send-event-invoices",
      "/events/invoices": "send-event-invoices",
      "/events/invoices/abc": "send-event-invoices",
      "/events/settings/invoices": "send-event-invoices",
      "/events/settings/prices": "send-event-proposals-and-contracts",
      "/events/settings/online": "take-event-enquiries-on-your-website",
      "/issues/abc": "deal-with-issues",
      "/issues/new": "report-an-issue",
      "/kitchen/prep": "prep-86-and-refusals",
      "/requests": "your-shifts-and-leave",
      "/rota/notice": "attendance-absence-and-shift-notice",
      "/rota/week-plan": "set-staffing-levels-and-budgets",
      "/settings": "set-up-properties-and-modules",
      "/settings/colours": "set-up-properties-and-modules",
      "/settings/people/import": "invite-your-team",
      "/settings/roles/abc": "roles-and-job-positions",
      "/sops/abc": "procedures-your-team-must-read",
      "/spa/setup/online": "take-spa-bookings-on-your-website",
      "/issues/accidents/abc": "keep-the-accident-record",
      "/me": "personalise-your-workspace",
      "/me/for-me": "for-me",
      "/me/letters/abc": "my-letters",
      "/me/speak-up": "speak-up",
      "/me/starter": "interviews-and-first-papers",
      "/me/survey/abc": "surveys-ask-hr-and-well-being",
      "/me/tips": "tips-and-benefits",
      "/settings/integrations": "connect-rezlynx",
      "/settings/integrations/hr": "hr-connections",
      "/staff/cases/abc": "record-cases-and-reports",
      "/staff/documents": "write-letters-and-contracts",
      "/staff/documents/letters/new": "write-letters-and-contracts",
      "/staff/goals/paths": "goals-and-one-to-ones",
      "/staff/hiring/abc": "hire-somebody",
      "/staff/hr-plan": "plan-your-team",
      "/staff/hr-plan/changes/abc": "plan-your-team",
      "/staff/hr-setup": "set-up-hr",
      "/staff/pay": "pay-and-personal-details",
      "/staff/pay/bands": "pay-bands-and-payroll-file",
      "/staff/pay/file/abc": "pay-bands-and-payroll-file",
      "/staff/surveys/questions": "surveys-and-questions",
      "/staff/tips/abc": "share-tips",
      "/staff/joiners-leavers": "staff-profiles-and-onboarding",
      "/staff/pay/sickness": "pay-and-personal-details",
      "/staff/skills": "certificates-and-skills",
      "/stock/waste": "order-receive-and-waste-stock",
    };
    for (const [page, slug] of Object.entries(expected)) expect(at(page), page).toBe(slug);
  });

  it("never gives two guides the same route", () => {
    const routes = helpGuides.flatMap((g) => g.routes ?? []);
    expect(new Set(routes).size).toBe(routes.length);
  });
});
