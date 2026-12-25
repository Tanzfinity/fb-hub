import { contrastRatio } from "@/lib/contrast";

/** The two text colours a button in the business's own colour can have (white, and Sunrise's darkest ground). */
const LIGHT = "#ffffff";
const DARK = "#1e141b";

export const textOnAccent = (hex: string) =>
  contrastRatio(LIGHT, hex) >= contrastRatio(DARK, hex) ? LIGHT : DARK;

/** False for the mid-tones on which neither text colour reaches 4.5:1 (WCAG 1.4.3). */
export const accentIsReadable = (hex: string) =>
  /^#[0-9a-f]{6}$/i.test(hex) && contrastRatio(textOnAccent(hex), hex) >= 4.5;

/** The main button's colours, for the guest screens only. Nothing when the business chose no colour. */
export function accentStyle(accent: string | null): React.CSSProperties | undefined {
  if (!accent || !accentIsReadable(accent)) return undefined;
  return {
    "--cta": accent,
    "--cta-hover": accent,
    "--cta-foreground": textOnAccent(accent),
  } as React.CSSProperties;
}
