/** Hex colours (#rgb, #rgba, #rrggbb, #rrggbbaa) in a source file, in order of appearance. */
export function hexColoursIn(source: string): string[] {
  return source.match(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi) ?? [];
}
