"use client";

import { useRef, useState, useSyncExternalStore } from "react";

import styles from "./landing.module.css";
import { nextTabIndex } from "./tab-keys";

function subscribeNever() {
  return () => {};
}

export type ModuleTabGroup = {
  id: string;
  label: string;
  items: { title: string; body: string }[];
};

/**
 * Module groups as accessible tabs. Before hydration (and with JavaScript off) the tablist is
 * hidden and every group shows stacked with its heading; once mounted, one panel shows at a time.
 */
export function ModuleTabs({ groups, ariaLabel }: { groups: ModuleTabGroup[]; ariaLabel: string }) {
  const [active, setActive] = useState(0);
  // false on the server and during hydration, true once mounted (no setState in an effect).
  const ready = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const next = nextTabIndex(index, event.key, groups.length);
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  const offsets = groups.map((_, i) =>
    groups.slice(0, i).reduce((sum, g) => sum + g.items.length, 0),
  );

  return (
    <div className={styles.modTabs} data-ready={ready ? "true" : undefined}>
      <div role="tablist" aria-label={ariaLabel} className={styles.modTablist}>
        {groups.map((group, index) => (
          <button
            key={group.id}
            type="button"
            role="tab"
            id={`module-tab-${group.id}`}
            aria-selected={index === active}
            aria-controls={`module-panel-${group.id}`}
            tabIndex={index === active ? 0 : -1}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            className={styles.modTab}
            onClick={() => setActive(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {group.label}
          </button>
        ))}
      </div>
      {groups.map((group, index) => (
        <div
          key={`${group.id}-${index === active ? "on" : "off"}`}
          role="tabpanel"
          tabIndex={0}
          id={`module-panel-${group.id}`}
          aria-labelledby={`module-tab-${group.id}`}
          hidden={ready && index !== active}
          className={styles.modPanel}
        >
          <h3 className={styles.modGroupHeading}>{group.label}</h3>
          <div className={styles.modGrid}>
            {group.items.map((item, itemIndex) => {
              return (
                <div key={item.title} className={styles.modRow}>
                  <span className={styles.modNum} aria-hidden="true">
                    {String(offsets[index] + itemIndex + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <h4>{item.title}</h4>
                    <p>{item.body}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
