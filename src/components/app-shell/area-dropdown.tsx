"use client";

import { MenuPanel } from "./header-menu";
import type { HeaderArea } from "./header-areas";
import { fill, type HeaderLabels, type NeedsYouState } from "./header-menu-state";

/** One area's dropdown: its pages beside its "Needs you" items and the dashboard button. */
export function AreaDropdown({
  area,
  labels,
  needsYou,
  onRetry,
  align,
  onNavigate,
}: {
  area: HeaderArea;
  labels: HeaderLabels;
  needsYou: NeedsYouState;
  onRetry: () => void;
  align?: "left" | "right";
  onNavigate?: () => void;
}) {
  const name = labels.names[area.key];
  return (
    <MenuPanel
      id={area.key}
      label={fill(labels.pagesOf, name)}
      colour={`area-${area.key}`}
      heading={fill(labels.pagesOf, name)}
      align={align}
      newTab={labels.newTab}
      onNavigate={onNavigate}
      pages={area.pages.map((p) => ({
        href: p.href,
        label: p.label,
        line: labels.lines[p.icon],
        icon: p.icon,
        count: p,
      }))}
      needs={{
        title: labels.needsYou,
        state: needsYou,
        labels: {
          loading: labels.loading,
          empty: labels.nothingNeedsYou,
          error: labels.loadError,
          retry: labels.retry,
        },
        onRetry,
        action: { href: area.home.href, label: fill(labels.openDashboard, name) },
      }}
    />
  );
}
