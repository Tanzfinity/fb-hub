import { DeviceFrame } from "./device-frame";
import styles from "./landing.module.css";

/** Already-translated strings for the manager tablet (`marketing.tablet` in the messages file). */
export type TabletText = {
  time: string;
  title: string;
  houseName: string;
  houseStatus: string;
  brasserieName: string;
  brasserieStatus: string;
  occupancy: string;
  covers: string;
  onShift: string;
  checklists: string;
  checklistsValue: string;
  labour: string;
  labourValue: string;
  approvals: string;
  repairs: string;
  events: string;
  description: string;
};

/** Already-translated strings for the two team phones (`marketing.phones` in the messages file). */
export type PhonesText = {
  temperaturesTime: string;
  temperaturesPlace: string;
  temperaturesTitle: string;
  hotCupboardRule: string;
  withinLimits: string;
  fridge1: string;
  fridge2: string;
  freezer: string;
  walkIn: string;
  barFridge: string;
  blastChiller: string;
  blastChillerDue: string;
  record: string;
  reportTime: string;
  reportPlace: string;
  reportTitle: string;
  categories: Record<"maintenance" | "accident" | "foodSafety" | "complaint" | "stock", string>;
  addPhoto: string;
  reportNote: string;
  send: string;
  tabs: Record<"home" | "checks" | "rota" | "report" | "me", string>;
  temperaturesDescription: string;
  reportDescription: string;
};

const CATEGORIES = ["maintenance", "accident", "foodSafety", "complaint", "stock"] as const;

/** Oakmere demo sample readings; the walk-in is out of range. */
const READINGS = [
  { key: "fridge1", value: "3.1°C", bad: false },
  { key: "fridge2", value: "4.0°C", bad: false },
  { key: "freezer", value: "-19.4°C", bad: false },
  { key: "walkIn", value: "6.8°C", bad: true },
  { key: "barFridge", value: "3.6°C", bad: false },
] as const;

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div className={styles.statValue}>{value}</div>
      <div className={styles.statLabel}>{label}</div>
    </div>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className={styles.tile}>
      <div>{label}</div>
      <b>{value}</b>
    </div>
  );
}

export function PropertiesTablet({ t }: { t: TabletText }) {
  return (
    <div className={styles.featureTablet} role="img" aria-label={t.description}>
      <div aria-hidden="true">
        <DeviceFrame kind="tablet" time={t.time}>
          <div className={styles.tabletTitle}>{t.title}</div>
          <div className={styles.tabletBody}>
            <div className={styles.propertyGrid}>
              <div className={`${styles.property} ${styles.propertyDanger}`}>
                <div className={styles.propertyHead}>
                  <b>{t.houseName}</b>
                  <span className={`${styles.pill} ${styles.pillDanger}`}>{t.houseStatus}</span>
                </div>
                <div className={styles.stats}>
                  <Stat value="85%" label={t.occupancy} />
                  <Stat value="37" label={t.onShift} />
                </div>
                <div className={styles.propertyFoot}>
                  <span>{t.checklists}</span>
                  <b className={styles.valueDanger}>{t.checklistsValue}</b>
                </div>
              </div>
              <div className={`${styles.property} ${styles.propertySuccess}`}>
                <div className={styles.propertyHead}>
                  <b>{t.brasserieName}</b>
                  <span className={`${styles.pill} ${styles.pillSuccess}`}>
                    {t.brasserieStatus}
                  </span>
                </div>
                <div className={styles.stats}>
                  <Stat value="140" label={t.covers} />
                  <Stat value="8" label={t.onShift} />
                </div>
                <div className={styles.propertyFoot}>
                  <span>{t.labour}</span>
                  <b>{t.labourValue}</b>
                </div>
              </div>
            </div>
            <div className={styles.tiles}>
              <Tile value="13" label={t.approvals} />
              <Tile value="6" label={t.repairs} />
              <Tile value="3" label={t.events} />
            </div>
          </div>
        </DeviceFrame>
      </div>
    </div>
  );
}

function PhoneTabs({ t, active }: { t: PhonesText; active: "checks" | "report" }) {
  const keys = ["home", "checks", active === "report" ? "report" : "rota", "me"] as const;
  return (
    <div className={styles.appTabs}>
      {keys.map((key) => (
        <span key={key} className={key === active ? styles.appTabOn : undefined}>
          {t.tabs[key]}
        </span>
      ))}
    </div>
  );
}

export function TeamPhones({ t }: { t: PhonesText }) {
  return (
    <div className={styles.teamPhones}>
      <div role="img" aria-label={t.temperaturesDescription}>
        <div aria-hidden="true">
          <DeviceFrame
            kind="phone"
            time={t.temperaturesTime}
            className={`${styles.teamPhone} ${styles.teamPhoneLeft}`}
          >
            <div className={styles.appHeader}>
              <small>{t.temperaturesPlace}</small>
              <b>{t.temperaturesTitle}</b>
            </div>
            <div className={styles.appBody}>
              <div className={styles.reading}>
                <div className={styles.readingRule}>{t.hotCupboardRule}</div>
                <div className={styles.readingValue}>66°C</div>
                <div className={styles.readingStatus}>{t.withinLimits}</div>
              </div>
              <div className={styles.readings}>
                {READINGS.map(({ key, value, bad }) => (
                  <div key={key}>
                    <span>{t[key]}</span>
                    <b className={bad ? styles.valueDanger : undefined}>{value}</b>
                  </div>
                ))}
                <div>
                  <span>{t.blastChiller}</span>
                  <span className={styles.muted}>{t.blastChillerDue}</span>
                </div>
              </div>
              <div className={styles.appButton}>{t.record}</div>
            </div>
            <PhoneTabs t={t} active="checks" />
          </DeviceFrame>
        </div>
      </div>

      <div role="img" aria-label={t.reportDescription}>
        <div aria-hidden="true">
          <DeviceFrame
            kind="phone"
            time={t.reportTime}
            className={`${styles.teamPhone} ${styles.teamPhoneRight}`}
          >
            <div className={styles.appHeader}>
              <small>{t.reportPlace}</small>
              <b>{t.reportTitle}</b>
            </div>
            <div className={styles.appBody}>
              <div className={styles.categories}>
                {CATEGORIES.map((key) => (
                  <span key={key} className={key === "foodSafety" ? styles.categoryOn : undefined}>
                    {t.categories[key]}
                  </span>
                ))}
              </div>
              <div className={styles.photoBox}>{t.addPhoto}</div>
              <div className={styles.noteBox}>{t.reportNote}</div>
              <div className={styles.appButton}>{t.send}</div>
            </div>
            <PhoneTabs t={t} active="report" />
          </DeviceFrame>
        </div>
      </div>
    </div>
  );
}
