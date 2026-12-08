/**
 * Questions about data the assistant never sees: pay, HR matters and anyone's health. They
 * are answered with a fixed statement and, in live mode, never sent to a model provider.
 *
 * "Health" on its own is protected, but health and safety, environmental health, health
 * inspections or visits, and health officers are operational subjects and are not.
 */
export const PROTECTED_TOPIC =
  /\b(pay|paid|wages?|salar\w*|payroll|hourly rate|pay rates?|national insurance|ni number|bank details?|tax code|sick\w*|medical|(?<!environmental\s)health(?!\s*(?:(?:and|&)\s*safety|inspect\w*|officers?|visits?|checks?|ratings?|certificates?))|injur\w*|disabilit\w*|pregnan\w*|disciplinar\w*|grievance|dismiss\w*)\b/i;

export function isProtectedTopic(question: string): boolean {
  return PROTECTED_TOPIC.test(question);
}
