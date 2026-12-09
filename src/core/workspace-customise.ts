import {
  applyPreference,
  type LayoutDoc,
  type PreferenceDoc,
  type ResolvedTemplate,
} from "./workspace-prefs-core";

/**
 * Customise mode for a page of cards (pure; used by the client editor and its tests). The editor
 * only ever holds keys from `allowed` (cards already filtered by permission and module), so a
 * saved layout can reorder or hide them and nothing else. Mandatory keys (the page's own plus
 * the business templates') cannot be hidden.
 */

export type EditableCard = { key: string; hidden: boolean; mandatory: boolean };

function isEmpty(doc: LayoutDoc | null | undefined): boolean {
  return !doc || ((doc.order?.length ?? 0) === 0 && (doc.hidden?.length ?? 0) === 0);
}

/**
 * Every allowed card, in the order the person sees them (their preference, else the template),
 * with the hidden ones marked rather than removed, so they can be shown again.
 */
export function editableLayout(
  allowed: { key: string }[],
  template: ResolvedTemplate,
  pref: LayoutDoc | null,
  pageMandatory: readonly string[] = [],
): EditableCard[] {
  const source = isEmpty(pref) ? template.doc : pref;
  const mandatory = new Set([...pageMandatory, ...template.mandatoryKeys]);
  const ordered = applyPreference(allowed, { order: source?.order ?? [] }, []);
  const hidden = new Set(source?.hidden ?? []);
  return ordered.map((c) => ({
    key: c.key,
    mandatory: mandatory.has(c.key),
    hidden: hidden.has(c.key) && !mandatory.has(c.key),
  }));
}

export function moveCard(cards: EditableCard[], key: string, by: -1 | 1): EditableCard[] {
  const i = cards.findIndex((c) => c.key === key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= cards.length) return cards;
  const out = [...cards];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function toggleCard(cards: EditableCard[], key: string): EditableCard[] {
  return cards.map((c) => (c.key === key && !c.mandatory ? { ...c, hidden: !c.hidden } : c));
}

/** The document savePreference stores: the full order and the hidden (never mandatory) keys. */
export function layoutDoc(cards: EditableCard[]): PreferenceDoc {
  return {
    order: cards.map((c) => c.key),
    hidden: cards.filter((c) => c.hidden && !c.mandatory).map((c) => c.key),
  };
}
