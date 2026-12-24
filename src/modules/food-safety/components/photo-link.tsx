/**
 * Opens a record's photo evidence (a signed link that expires after 10 minutes). `missing` is what
 * to say when the record has a photo but its link could not be made, so evidence never vanishes.
 */
export function PhotoLink({
  url,
  label,
  missing,
}: {
  url: string | null | undefined;
  label: string;
  missing?: string;
}) {
  if (!url)
    return missing ? <span className="text-muted-foreground text-sm">{missing}</span> : null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-accent-text inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline-offset-4 hover:underline sm:min-h-0 print:hidden"
    >
      {label}
    </a>
  );
}
