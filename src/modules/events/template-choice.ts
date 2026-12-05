/** Template picker rule for the booking form: pure helper (no server code). */
import type { EventType } from "./constants";

type Choice = { id: string; event_type: EventType | null };

/**
 * The template to pre-select for an event type: the only active template of that type, or none.
 * Never overrides a template the person picked by hand.
 */
export function suggestedTemplateId(
  choices: Choice[],
  eventType: string,
  current: string,
  pickedByHand: boolean,
): string {
  if (pickedByHand) return current;
  const matches = choices.filter((c) => c.event_type === eventType);
  return matches.length === 1 ? matches[0].id : "";
}
