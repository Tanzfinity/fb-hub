"use client";

import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { removeSkill, renameSkill } from "@/modules/staff/actions";

const ICON_BUTTON =
  "text-muted-foreground hover:bg-surface-muted hover:text-foreground border-border bg-surface inline-flex size-8 shrink-0 items-center justify-center rounded-lg border [&_svg]:size-3.5";

/**
 * A skills-matrix column heading for people with `staff.manage`: the name with a rename
 * (pencil) and a remove (bin) button. Rename edits the name in place; remove asks first and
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
          className="h-9 w-40 px-3 text-sm sm:text-sm"
        />
        <SubmitButton size="sm">{labels.save}</SubmitButton>
        <Button type="button" variant="ghost" size="sm" onClick={() => setMode("view")}>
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
          <SubmitButton size="sm" variant="destructive">
            {labels.removeButton}
          </SubmitButton>
          <Button type="button" variant="ghost" size="sm" onClick={() => setMode("view")}>
            {labels.cancel}
          </Button>
        </div>
      </ActionForm>
    );

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="mr-0.5">{name}</span>
      <button
        type="button"
        aria-label={labels.rename}
        title={labels.rename}
        className={ICON_BUTTON}
        onClick={() => setMode("rename")}
      >
        <Pencil aria-hidden />
      </button>
      <button
        type="button"
        aria-label={labels.remove}
        title={labels.remove}
        className={ICON_BUTTON}
        onClick={() => setMode("remove")}
      >
        <Trash2 aria-hidden />
      </button>
    </span>
  );
}
