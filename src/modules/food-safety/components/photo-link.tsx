import { Camera } from "lucide-react";

/** Opens a record's photo evidence (a signed link that expires after 10 minutes). */
export function PhotoLink({ url, label }: { url: string | null | undefined; label: string }) {
  if (!url) return null;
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
