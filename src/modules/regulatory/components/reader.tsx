"use client";

import { useId, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form-controls";
import { officialLink } from "../links";

export type ReaderSection = { anchor: string; heading: string | null; body: string };

type Labels = {
  contents: string;
  search: string;
  noMatches: string;
  official: string;
  opensInNewTab: string;
  changed: string;
};

/** Anchors become element ids: letters, digits, dots, dashes and underscores only. */
const idFor = (anchor: string) => `reg-${anchor.replace(/[^A-Za-z0-9._-]/g, "-")}`;

/**
 * The official text, section by section, with a contents list and a search within the loaded
 * sections. Everything fetched is rendered as text (React escapes it); the only link is the
 * official one, and only when it is https on the item's own host.
 */
export function Reader({
  sections,
  officialUrl,
  canonicalUrl,
  changedAnchors,
  labels,
}: {
  sections: ReaderSection[];
  officialUrl: string | null;
  canonicalUrl: string;
  changedAnchors: string[];
  labels: Labels;
}) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const changed = useMemo(() => new Set(changedAnchors), [changedAnchors]);
  const q = query.trim().toLowerCase();
  const shown = q
    ? sections.filter(
        (s) => s.body.toLowerCase().includes(q) || (s.heading ?? "").toLowerCase().includes(q),
      )
    : sections;
  const link = officialLink(officialUrl, canonicalUrl);

  return (
    <div className="flex flex-col gap-4">
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent-text inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold hover:underline"
        >
          {labels.official}
          <ExternalLink className="size-4" aria-hidden />
          <span className="sr-only"> {labels.opensInNewTab}</span>
        </a>
      ) : null}
      <div className="flex flex-col gap-1">
        <label htmlFor={searchId} className="text-sm font-semibold">
          {labels.search}
        </label>
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-md"
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        {sections.length > 1 ? (
          <nav aria-label={labels.contents} className="lg:sticky lg:top-24 lg:self-start">
            <p className="mb-2 text-sm font-semibold">{labels.contents}</p>
            <ol className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm">
              {sections.map((s) => (
                <li key={s.anchor}>
                  <a
                    href={`#${idFor(s.anchor)}`}
                    className="text-accent-text inline-flex min-h-11 items-center hover:underline lg:min-h-8"
                  >
                    {s.heading ?? s.anchor}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <div className="flex min-w-0 flex-col gap-5">
          {shown.length === 0 ? (
            <p className="text-muted-foreground text-sm" role="status">
              {labels.noMatches}
            </p>
          ) : (
            shown.map((s) => (
              <section
                key={s.anchor}
                id={idFor(s.anchor)}
                className="flex scroll-mt-24 flex-col gap-2"
              >
                {s.heading ? (
                  <h3 className="flex flex-wrap items-center gap-2 text-base font-bold">
                    {s.heading}
                    {changed.has(s.anchor) ? <Badge tone="warning">{labels.changed}</Badge> : null}
                  </h3>
                ) : changed.has(s.anchor) ? (
                  <Badge tone="warning">{labels.changed}</Badge>
                ) : null}
                <p className="text-sm leading-relaxed break-words whitespace-pre-line">{s.body}</p>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
