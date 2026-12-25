import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Select } from "@/components/ui/form-controls";
import { assignShift } from "../planning-actions";

export type AssignOption = { membershipId: string; name: string };

/**
 * Lets a manager put a named person from their team on an open shift, instead
 * of leaving it for anyone to claim. People in the shift's department come
 * first; managers who plan every department can also pick someone else to cover.
 */
export function AssignOpenShift({
  orgSlug,
  shiftId,
  team,
  others = [],
  labels,
}: {
  orgSlug: string;
  shiftId: string;
  team: AssignOption[];
  others?: AssignOption[];
  labels: { assignTo: string; choose: string; assign: string; team: string; others: string };
}) {
  if (!team.length && !others.length) return null;
  const id = `assign-${shiftId}`;
  const option = (p: AssignOption) => (
    <option key={p.membershipId} value={p.membershipId}>
      {p.name}
    </option>
  );
  return (
    <ActionForm action={assignShift} className="flex flex-col gap-1">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="shiftId" value={shiftId} />
      <label htmlFor={id} className="sr-only">
        {labels.assignTo}
      </label>
      <Select
        id={id}
        name="membershipId"
        required
        defaultValue=""
        className="h-11 px-2 pr-7 text-base [--select-arrow-gap:0.375rem] sm:h-9 sm:text-xs"
      >
        <option value="" disabled>
          {labels.choose}
        </option>
        {others.length ? (
          <>
            <optgroup label={labels.team}>{team.map(option)}</optgroup>
            <optgroup label={labels.others}>{others.map(option)}</optgroup>
          </>
        ) : (
          team.map(option)
        )}
      </Select>
      <SubmitButton size="sm" variant="secondary" className="h-11 w-full text-xs sm:h-8">
        {labels.assign}
      </SubmitButton>
    </ActionForm>
  );
}
