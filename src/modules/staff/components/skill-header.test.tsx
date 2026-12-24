import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/modules/staff/actions", () => ({ renameSkill: vi.fn(), removeSkill: vi.fn() }));
vi.mock("@/components/forms/notices", () => ({ useNotice: () => null }));

const { SkillHeader } = await import("./skill-header");

const labels = {
  renameButton: "Rename",
  rename: "Rename Cocktails",
  newName: "New name for Cocktails",
  remove: "Remove Cocktails",
  removeConfirm: "Remove Cocktails? Past records are kept.",
  save: "Save",
  removeButton: "Remove",
  cancel: "Cancel",
};

describe("SkillHeader", () => {
  it("shows the name with a named rename and remove button", () => {
    const html = renderToStaticMarkup(
      <SkillHeader orgSlug="acme" skillId="s1" name="Cocktails" labels={labels} />,
    );
    expect(html).toContain(">Cocktails<");
    expect(html).toMatch(/<button[^>]*aria-label="Rename Cocktails"/);
    expect(html).toMatch(/<button[^>]*aria-label="Remove Cocktails"/);
    // Nothing is sent until the person opens a form and confirms.
    expect(html).not.toContain("<form");
  });
});
