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

export type EditableCard = {
  key: string;
  hidden: boolean;
  mandatory: boolean;
  /** Full width (true) or half (false); absent on pages without card sizes. */
  wide?: boolean;
};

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
  opts?: { defaultWide?: readonly string[] },
): EditableCard[] {
  const source = isEmpty(pref) ? template.doc : pref;
  const mandatory = new Set([...pageMandatory, ...template.mandatoryKeys]);
  const ordered = applyPreference(allowed, { order: source?.order ?? [] }, []);
  const hidden = new Set(source?.hidden ?? []);
  // Sizes: the person's saved list of wide cards, else the page's defaults.
  const wide = opts?.defaultWide ? new Set(pref?.wide ?? opts.defaultWide) : null;
  return ordered.map((c) => ({
    key: c.key,
    mandatory: mandatory.has(c.key),
    hidden: hidden.has(c.key) && !mandatory.has(c.key),
    ...(wide ? { wide: wide.has(c.key) } : {}),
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

/** Drag and drop: the dragged card takes the place of the card it lands on. */
export function moveCardTo(cards: EditableCard[], key: string, onto: string): EditableCard[] {
  const from = cards.findIndex((c) => c.key === key);
  const to = cards.findIndex((c) => c.key === onto);
  if (from < 0 || to < 0 || from === to) return cards;
  const out = [...cards];
  const [card] = out.splice(from, 1);
  out.splice(to, 0, card);
  return out;
}

/**
 * Up or down among the cards that are shown (pages that list hidden cards separately): the card
 * jumps over hidden cards to take its shown neighbour's place.
 */
export function moveAmongShown(cards: EditableCard[], key: string, by: -1 | 1): EditableCard[] {
  const shown = cards.filter((c) => !c.hidden);
  const i = shown.findIndex((c) => c.key === key);
  const neighbour = i < 0 ? undefined : shown[i + by];
  return neighbour ? moveCardTo(cards, key, neighbour.key) : cards;
}

/** "Add widgets": shows a hidden card again, at the end of the list. */
export function addCard(cards: EditableCard[], key: string): EditableCard[] {
  const card = cards.find((c) => c.key === key);
  if (!card || !card.hidden) return cards;
  return [...cards.filter((c) => c.key !== key), { ...card, hidden: false }];
}

/** Full width ⇄ half width (pages with card sizes only). */
export function toggleWide(cards: EditableCard[], key: string): EditableCard[] {
  return cards.map((c) => (c.key === key && c.wide !== undefined ? { ...c, wide: !c.wide } : c));
}

export function toggleCard(cards: EditableCard[], key: string): EditableCard[] {
  return cards.map((c) => (c.key === key && !c.mandatory ? { ...c, hidden: !c.hidden } : c));
}

/** The document savePreference stores: the full order and the hidden (never mandatory) keys. */
export function layoutDoc(cards: EditableCard[]): PreferenceDoc {
  return {
    order: cards.map((c) => c.key),
    hidden: cards.filter((c) => c.hidden && !c.mandatory).map((c) => c.key),
    ...(cards.some((c) => c.wide !== undefined)
      ? { wide: cards.filter((c) => c.wide).map((c) => c.key) }
      : {}),
  };
}
