/** Reader anchors become element ids: letters, digits, dots, dashes and underscores only. Pure. */
export const readerAnchorId = (anchor: string) => `reg-${anchor.replace(/[^A-Za-z0-9._-]/g, "-")}`;
