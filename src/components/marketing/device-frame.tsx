import type { CSSProperties, ReactNode } from "react";

import styles from "./landing.module.css";

type DeviceKind = "phone" | "laptop" | "tablet";

type DeviceFrameProps = {
  kind: DeviceKind;
  /** CSS length for the device width, set as --w; e.g. "194px". Laptop ignores it (fills its column). */
  width?: string;
  /** Phone/tablet status-bar time, e.g. "09:30". */
  time?: string;
  /** Laptop menu bar: app name and clock text, e.g. "Sun 6 Dec 14:20". */
  menuClock?: string;
  /** Laptop menu bar items after the app name, e.g. ["File", "Edit", "View", "History"]. */
  menuItems?: string[];
  /** Laptop browser bar text, e.g. "Taventra Hub". */
  browserTitle?: string;
  className?: string;
  children: ReactNode; // the screen
};

function join(...parts: Array<string | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function StatusIcons() {
  return (
    <span className={styles.statusIcons} aria-hidden="true">
      <svg viewBox="0 0 18 12" width="1.3em" height=".9em" aria-hidden="true">
        <rect x="0" y="8" width="3" height="4" rx="1" fill="currentColor" />
        <rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="currentColor" />
        <rect x="10" y="3" width="3" height="9" rx="1" fill="currentColor" />
        <rect x="15" y="0" width="3" height="12" rx="1" fill="currentColor" />
      </svg>
      <svg viewBox="0 0 16 12" width="1.2em" height=".9em" aria-hidden="true">
        <path
          d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0z M3.4 6.8a6.5 6.5 0 0 1 9.2 0l-1.3 1.3a4.7 4.7 0 0 0-6.6 0z M1.1 4.5a9.8 9.8 0 0 1 13.8 0l-1.3 1.3a8 8 0 0 0-11.2 0z"
          fill="currentColor"
        />
      </svg>
      <svg viewBox="0 0 27 13" width="1.9em" height=".95em" aria-hidden="true">
        <rect
          x=".5"
          y=".5"
          width="23"
          height="12"
          rx="3.5"
          fill="none"
          stroke="currentColor"
          opacity=".45"
        />
        <rect x="2" y="2" width="17" height="9" rx="2" fill="currentColor" />
        <path d="M25 4.5v4c.8-.3 1.5-1 1.5-2s-.7-1.7-1.5-2z" fill="currentColor" opacity=".5" />
      </svg>
    </span>
  );
}

function MenuBarIcons() {
  return (
    <>
      <svg viewBox="0 0 16 12" width="1.2em" height="0.9em" aria-hidden="true">
        <path
          d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0zM3.4 6.8a6.5 6.5 0 0 1 9.2 0l-1.2 1.2a4.8 4.8 0 0 0-6.8 0zM1.2 4.6a9.6 9.6 0 0 1 13.6 0l-1.2 1.2a7.9 7.9 0 0 0-11.2 0z"
          fill="currentColor"
        />
      </svg>
      <svg viewBox="0 0 26 12" width="2em" height="0.9em" aria-hidden="true">
        <rect
          x=".5"
          y=".5"
          width="22"
          height="11"
          rx="3"
          fill="none"
          stroke="currentColor"
          opacity=".5"
        />
        <rect x="2" y="2" width="16" height="8" rx="1.6" fill="currentColor" />
        <rect x="23.5" y="4" width="1.8" height="4" rx=".8" fill="currentColor" opacity=".5" />
      </svg>
    </>
  );
}

export function DeviceFrame({
  kind,
  width,
  time,
  menuClock,
  menuItems,
  browserTitle,
  className,
  children,
}: DeviceFrameProps) {
  if (kind === "phone") {
    const style = width ? ({ "--w": width } as CSSProperties) : undefined;
    return (
      <div className={join(styles.phone, className)} style={style}>
        <div className={styles.phoneScreen}>
          <div className={styles.camera} aria-hidden="true" />
          <div className={styles.statusBar} aria-hidden="true">
            <span>{time}</span>
            <StatusIcons />
          </div>
          <div className={styles.phoneBody}>{children}</div>
          <div className={styles.homeBar} aria-hidden="true" />
          <div className={styles.glare} aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (kind === "laptop") {
    return (
      <div className={join(styles.laptop, className)}>
        <div className={styles.lid}>
          <div className={styles.screenFixed}>
            <div className={styles.screenInner}>
              <div className={styles.menuBar} aria-hidden="true">
                <div className={styles.menuLeft}>
                  <b>{browserTitle}</b>
                  {menuItems?.map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
                <div className={styles.notch} />
                <div className={styles.menuRight}>
                  <MenuBarIcons />
                  <span>{menuClock}</span>
                </div>
              </div>
              <div className={styles.browserBar} aria-hidden="true">
                <i />
                <i />
                <i />
                <span className={styles.browserTitle}>{browserTitle}</span>
              </div>
              <div className={styles.laptopBody}>{children}</div>
            </div>
          </div>
          <div className={styles.glare} aria-hidden="true" />
        </div>
        <div className={styles.base} aria-hidden="true" />
      </div>
    );
  }

  const style = width ? ({ "--w": width } as CSSProperties) : undefined;
  return (
    <div className={join(styles.tablet, className)} style={style}>
      <div className={styles.tabletScreen}>
        {time ? (
          <div className={styles.tabletStatus} aria-hidden="true">
            <span>{time}</span>
          </div>
        ) : null}
        {children}
        <div className={styles.glare} aria-hidden="true" />
      </div>
    </div>
  );
}
