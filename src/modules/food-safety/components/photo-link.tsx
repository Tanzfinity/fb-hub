import { Camera } from "lucide-react";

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
      className="text-primary inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline print:hidden"
    >
      <Camera className="size-4" aria-hidden />
      {label}
    </a>
  );
}
