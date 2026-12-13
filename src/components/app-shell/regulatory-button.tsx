"use client";

import { Suspense, use } from "react";
import { ChevronDown, Scale } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LoadNeedsYou } from "./area-bar";
import { useNeedsYou } from "./area-bar";
import { MenuPanel, menuButtonProps, useHeaderMenu } from "./header-menu";
import type { HeaderLabels } from "./header-menu-state";

type Props = {
  /** The Regulatory Intelligence page (`/app/<org>/regulatory`). */
  base: string;
  /** "Regulatory Intelligence": the button's name for screen readers. */
  label: string;
  /** Read after the name when there is a count, with {count} filled in (", 3 to review"). */
  countLabel: string;
  /** Started by the layout, not awaited: the badge fills in when it arrives (null: no badge). */
  count: Promise<number | null>;
  labels: HeaderLabels;
  load?: LoadNeedsYou;
  /** Replaces the clear glass on the button (the header band passes `band-control`). */
  buttonClassName?: string;
  /** Tests only. */
  initialOpen?: boolean;
};

const ID = "regulatory";

/**
 * The header's Regulatory button (owner, 12/12/2026; board 25): a navy glossy pill with the
 * scales disc and a red count, opening its pages and "Needs you" in the area-menu design.
 */
export function RegulatoryButton(props: Props) {
  const { open, toggle, close } = useHeaderMenu(ID, props.initialOpen);
  const needs = useNeedsYou(props.load);
  const r = props.labels.regulatory;
  return (
    <div data-header-menu-root={ID} className="relative shrink-0">
      <button
        {...menuButtonProps(ID, open)}
        title={props.label}
        onClick={() => {
          if (!open) needs.ensure(ID);
          toggle();
        }}
        className={cn(
          "relative flex h-11 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm font-bold",
          props.buttonClassName ?? "glass-tint tint-ink",
        )}
      >
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-full bg-(--tint)/15"
        >
          <Scale className="size-4" />
        </span>
        <span aria-hidden>{r.button}</span>
        <Suspense fallback={<Count {...props} value={null} />}>
          <Counted {...props} />
        </Suspense>
        <ChevronDown
          aria-hidden
          className={cn("size-3.5 opacity-80 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <MenuPanel
          id={ID}
          label={r.heading}
          colour="area-regulatory"
          heading={r.heading}
          align="right"
          onNavigate={close}
          pages={[
            { href: props.base, label: r.feed, line: r.feedLine, icon: "audits" },
            {
              href: `${props.base}?tab=library`,
              label: r.library,
              line: r.libraryLine,
              icon: "sops",
            },
            {
              href: `${props.base}/licences`,
              label: r.licences,
              line: r.licencesLine,
              icon: "haccp",
            },
            {
              href: `${props.base}/settings`,
              label: r.settings,
              line: r.settingsLine,
              icon: "settings",
            },
          ]}
          footer={<p className="text-muted-foreground mt-3 px-2 text-xs">{r.note}</p>}
          needs={{
            title: props.labels.needsYou,
            state: needs.stateOf(ID),
            labels: {
              loading: props.labels.loading,
              empty: props.labels.nothingNeedsYou,
              error: props.labels.loadError,
              retry: props.labels.retry,
            },
            onRetry: () => needs.retry(ID),
            action: { href: props.base, label: r.open },
          }}
        />
      ) : null}
    </div>
  );
}

function Counted(props: Props) {
  return <Count {...props} value={use(props.count)} />;
}

function Count({ label, countLabel, value }: Props & { value: number | null }) {
  const count = value ?? 0;
  return (
    <>
      <span className="sr-only">
        {count > 0 ? label + countLabel.replace("{count}", String(count)) : label}
      </span>
      {count > 0 ? (
        <span
          aria-hidden
          className="bg-danger-solid text-danger-solid-foreground absolute -top-1.5 -right-1.5 min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-extrabold tabular-nums ring-2 ring-white"
        >
          {count > 9 ? "9+" : count}
        </span>
      ) : null}
    </>
  );
}
