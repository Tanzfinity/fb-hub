import type { CSSProperties } from "react";

import { DeviceFrame } from "./device-frame";
import styles from "./landing.module.css";

/** Already-translated strings for the hero preview (`marketing.preview` in the messages file). */
export type PreviewText = {
  menuClock: string;
  menu: Record<"file" | "edit" | "view" | "history", string>;
  browserTitle: string;
  rail: Record<"home" | "shift" | "safety" | "people" | "property" | "reports", string>;
  dateLine: string;
  greeting: string;
  arrivals: string;
  covers: string;
  onShift: string;
  checks: string;
  needsYou: string;
  alertFridge: string;
  alertFridgeMeta: string;
  alertLeave: string;
  alertLeaveMeta: string;
  alertSheet: string;
  alertSheetMeta: string;
  chartTitle: string;
  days: Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "today", string>;
  phoneTime: string;
  briefingTitle: string;
  briefingHeading: string;
  briefingBody: string;
  briefingRows: Record<"lunch" | "dinner" | "bar", string>;
  confirmed: string;
  tabs: Record<"home" | "checks" | "briefing" | "me", string>;
  description: string;
};

const RAIL = ["home", "shift", "safety", "people", "property", "reports"] as const;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "today"] as const;
/** Oakmere demo sample: share of checks done on time, Monday to today. */
const BARS = [82, 78, 88, 74, 91, 84, 62];
const TABS = ["home", "checks", "briefing", "me"] as const;

/** A counter that counts up from 0 to `to`; the final value is in the markup for no-JS and reduced motion. */
function Count({ to }: { to: number }) {
  return <span className={styles.count} style={{ "--to": to } as CSSProperties} />;
}

function Kpi({ label, to, delay }: { label: string; to: number; delay: string }) {
  return (
    <div className={styles.kpi} style={{ animationDelay: delay }}>
      <small>{label}</small>
      <Count to={to} />
    </div>
  );
}

export function HeroPreview({ t }: { t: PreviewText }) {
  return (
    <div className={styles.heroPreview} role="img" aria-label={t.description}>
      <div className={styles.heroLaptop} aria-hidden="true">
        <DeviceFrame
          kind="laptop"
          menuClock={t.menuClock}
          menuItems={[t.menu.file, t.menu.edit, t.menu.view, t.menu.history]}
          browserTitle={t.browserTitle}
        >
          <div className={styles.rail}>
            {RAIL.map((key) => (
              <span key={key} className={key === "home" ? styles.railOn : undefined}>
                {t.rail[key]}
              </span>
            ))}
          </div>
          <div className={styles.dash}>
            <div className={styles.dashDate}>{t.dateLine}</div>
            <div className={styles.dashGreeting}>{t.greeting}</div>
            <div className={styles.kpis}>
              <Kpi label={t.arrivals} to={23} delay=".5s" />
              <Kpi label={t.covers} to={140} delay=".6s" />
              <Kpi label={t.onShift} to={37} delay=".7s" />
              <div className={styles.kpi} style={{ animationDelay: ".8s" }}>
                <small>{t.checks}</small>
                <div className={styles.kpiPercent}>
                  <Count to={86} />
                  <span>%</span>
                </div>
              </div>
            </div>
            <div className={styles.dashRow}>
              <div className={styles.panel}>
                <div className={styles.panelTitle}>{t.needsYou}</div>
                <div className={`${styles.alert} ${styles.alertDanger}`}>
                  <span className={`${styles.dot} ${styles.dotPulse}`} />
                  <span>
                    <b>{t.alertFridge}</b>
                    <br />
                    <span className={styles.alertMeta}>{t.alertFridgeMeta}</span>
                  </span>
                </div>
                <div className={`${styles.alert} ${styles.alertWarning}`}>
                  <span className={styles.dot} />
                  <span>
                    <b>{t.alertLeave}</b> {t.alertLeaveMeta}
                  </span>
                </div>
                <div className={`${styles.alert} ${styles.alertInfo}`}>
                  <span className={styles.dot} />
                  <span>
                    <b>{t.alertSheet}</b> {t.alertSheetMeta}
                  </span>
                </div>
              </div>
              <div className={`${styles.panel} ${styles.chart}`}>
                <div className={styles.panelTitle}>{t.chartTitle}</div>
                <div className={styles.bars}>
                  {BARS.map((height, i) => (
                    <i
                      key={DAYS[i]}
                      style={{ height: `${height}%`, animationDelay: `${0.9 + i * 0.05}s` }}
                    />
                  ))}
                </div>
                <div className={styles.barLabels}>
                  {DAYS.map((key) => (
                    <span key={key}>{t.days[key]}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </DeviceFrame>
      </div>

      <div className={styles.heroPhoneSlot} aria-hidden="true">
        <DeviceFrame kind="phone" time={t.phoneTime} className={styles.heroPhone}>
          <div className={styles.appHeader}>
            <small>{t.briefingTitle}</small>
            <b>{t.briefingHeading}</b>
          </div>
          <div className={styles.appBody}>
            <div className={styles.briefingNote}>{t.briefingBody}</div>
            <div className={styles.briefingRows}>
              <b>{t.days.today}</b>
              <br />
              {t.briefingRows.lunch}
              <br />
              {t.briefingRows.dinner}
              <br />
              {t.briefingRows.bar}
            </div>
            <div className={styles.toast}>{t.confirmed}</div>
          </div>
          <div className={styles.appTabs}>
            {TABS.map((key) => (
              <span key={key} className={key === "briefing" ? styles.appTabOn : undefined}>
                {t.tabs[key]}
              </span>
            ))}
          </div>
        </DeviceFrame>
      </div>
    </div>
  );
}
