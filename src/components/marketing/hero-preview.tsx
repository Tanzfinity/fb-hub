import Image from "next/image";

import overviewDesktop from "../../../public/marketing/screens/overview-desktop.webp";
import overviewPhone from "../../../public/marketing/screens/overview-phone.webp";
import { DeviceFrame } from "./device-frame";
import styles from "./landing.module.css";

/** Already-translated strings for the hero preview (`marketing.preview` in the messages file). */
export type PreviewText = {
  menuClock: string;
  menu: Record<"file" | "edit" | "view" | "history", string>;
  browserTitle: string;
  phoneTime: string;
  description: string;
};

/**
 * The hero's laptop and phone show real screenshots of the app (the Oakmere demo workspace, a
 * fictional sample business), taken on 09/12/2026. The pair is one image to assistive
 * technology; `description` says what it shows.
 */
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
          <div className={styles.shot}>
            <Image
              src={overviewDesktop}
              alt=""
              fill
              priority
              sizes="(min-width: 900px) 620px, 92vw"
              className={styles.shotImage}
            />
          </div>
        </DeviceFrame>
      </div>

      <div className={styles.heroPhoneSlot} aria-hidden="true">
        <DeviceFrame kind="phone" time={t.phoneTime} className={styles.heroPhone}>
          <div className={styles.shot}>
            <Image
              src={overviewPhone}
              alt=""
              fill
              priority
              sizes="200px"
              className={styles.shotImage}
            />
          </div>
        </DeviceFrame>
      </div>
    </div>
  );
}
