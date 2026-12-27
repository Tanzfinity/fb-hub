/**
 * Where a figure of Home goes, under the workspace. With "All properties" the pages behind them
 * show one property only, so it opens Reports, whose figures add every property up as Home does.
 * Reports shows them only to someone who sees whole properties (`whole`).
 */
export function figureHref(
  figure: { to: string; oneProperty?: boolean },
  all: boolean,
  whole: boolean,
): string {
  return all && whole && figure.oneProperty ? "/reports#reports-figures" : figure.to;
}
