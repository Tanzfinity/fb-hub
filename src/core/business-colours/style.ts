import type { BusinessColours } from "./choice";
import { themeTokens, type Mode, type ThemeTokens } from "./theme";

/**
 * On the workspace beside `data-look="sunrise"` when the business has chosen colours. The rules
 * below name it, so they are stronger than Sunrise's own and stop at the edge of the workspace:
 * sign-in, account pages and another business are never coloured by them.
 */
const ROOT = ':has([data-look="sunrise"][data-colours])';

export type BusinessStyle = { css: string; bar: Record<Mode, string> };

const block = (selector: string, tokens: ThemeTokens) =>
  `${selector}{${Object.entries(tokens)
    .map(([name, value]) => `--${name}:${value}`)
    .join(";")}}`;

/**
 * The colours of a business as CSS, and the colour of the browser's bar. Null is Sunrise: the page
 * is then exactly as it was before this feature. Made only of values that `themeTokens` worked out;
 * no stored text is ever written into the page. Screens only, like Sunrise: print stays white.
 */
export function businessStyle(choice: BusinessColours | null): BusinessStyle | null {
  if (!choice) return null;
  let light: ThemeTokens;
  let dark: ThemeTokens;
  try {
    light = themeTokens(choice, "light");
    dark = themeTokens(choice, "dark");
  } catch {
    return null; // Never a page that cannot be read, or an error page for a colour.
  }
  const css = [
    "@media screen{",
    block(`:root${ROOT}`, light),
    block(`:root[data-theme="dark"]${ROOT}`, dark),
    "@media (prefers-color-scheme:dark){",
    block(`:root:not([data-theme="light"])${ROOT}`, dark),
    "}}",
  ].join("");
  return { css, bar: { light: light.header, dark: dark.header } };
}
