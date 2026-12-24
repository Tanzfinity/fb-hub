"use client";

import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { removeSkill, renameSkill } from "@/modules/staff/actions";

const WORD_BUTTON =
  "text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline";

/**
 * A skills-matrix column heading for people with `staff.manage`: the name with a rename
 * and a remove button under it. Rename edits the name in place; remove asks first and
 * only archives the skill. The server actions check the permission again.
 */
export function SkillHeader({
  orgSlug,
  skillId,
  name,
  labels,
}: {
  orgSlug: string;
  skillId: string;
  name: string;
  labels: {
    renameButton: string;
    rename: string;
    newName: string;
    remove: string;
    removeConfirm: string;
    save: string;
    removeButton: string;
    cancel: string;
  };
}) {
  const [mode, setMode] = useState<"view" | "rename" | "remove">("view");
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="skillId" value={skillId} />
    </>
  );

  if (mode === "rename")
    return (
      <ActionForm
        action={renameSkill}
        onSuccess={() => setMode("view")}
        className="flex-row flex-wrap items-center gap-1.5"
      >
        {hidden}
        <Input
          name="name"
          defaultValue={name}
          aria-label={labels.newName}
          required
          minLength={2}
          maxLength={80}
          autoFocus
          className="w-40"
        />
        <SubmitButton size="md">{labels.save}</SubmitButton>
        <Button type="button" variant="ghost" size="md" onClick={() => setMode("view")}>
          {labels.cancel}
        </Button>
      </ActionForm>
    );

  if (mode === "remove")
    return (
      <ActionForm
        action={removeSkill}
        onSuccess={() => setMode("view")}
        className="w-56 gap-2 font-normal whitespace-normal"
      >
        {hidden}
        <p className="text-foreground text-[13px] leading-snug">{labels.removeConfirm}</p>
        <div className="flex flex-wrap gap-1.5">
          <SubmitButton size="md" variant="destructive">
            {labels.removeButton}
          </SubmitButton>
          <Button type="button" variant="ghost" size="md" onClick={() => setMode("view")}>
            {labels.cancel}
          </Button>
        </div>
      </ActionForm>
    );

  return (
    <span className="flex flex-col whitespace-nowrap">
      <span>{name}</span>
      <span className="flex gap-3">
        <button
          type="button"
          aria-label={labels.rename}
          className={WORD_BUTTON}
          onClick={() => setMode("rename")}
        >
          {labels.renameButton}
        </button>
        <button
          type="button"
          aria-label={labels.remove}
          className={WORD_BUTTON}
          onClick={() => setMode("remove")}
        >
          {labels.removeButton}
        </button>
      </span>
    </span>
  );
}
