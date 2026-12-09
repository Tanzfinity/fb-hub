import Image from "next/image";

import reportIssuePhone from "../../../public/marketing/screens/report-issue-phone.webp";
import reportsTablet from "../../../public/marketing/screens/reports-tablet.webp";
import temperaturesPhone from "../../../public/marketing/screens/temperatures-phone.webp";
import { DeviceFrame } from "./device-frame";
import styles from "./landing.module.css";

/** Already-translated strings for the manager tablet (`marketing.tablet` in the messages file). */
export type TabletText = {
  time: string;
  description: string;
};

/** Already-translated strings for the two team phones (`marketing.phones` in the messages file). */
export type PhonesText = {
  temperaturesTime: string;
  reportTime: string;
  temperaturesDescription: string;
  reportDescription: string;
};

/*
 * The tablet and the two phones show real screenshots of the app (the Oakmere demo workspace, a
 * fictional sample business), taken on 09/12/2026. Each device is one image to assistive
 * technology, described in words.
 */

export function PropertiesTablet({ t }: { t: TabletText }) {
  return (
    <div className={styles.featureTablet} role="img" aria-label={t.description}>
      <div aria-hidden="true">
        <DeviceFrame kind="tablet" time={t.time}>
          <div className={`${styles.shot} ${styles.shotTablet}`}>
            <Image
              src={reportsTablet}
              alt=""
              fill
              sizes="(min-width: 900px) 560px, 92vw"
              className={styles.shotImage}
            />
          </div>
        </DeviceFrame>
      </div>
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
            <div className={styles.shot}>
              <Image
                src={temperaturesPhone}
                alt=""
                fill
                sizes="220px"
                className={styles.shotImage}
              />
            </div>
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
            <div className={styles.shot}>
              <Image
                src={reportIssuePhone}
                alt=""
                fill
                sizes="220px"
                className={styles.shotImage}
              />
            </div>
          </DeviceFrame>
        </div>
      </div>
    </div>
  );
}
