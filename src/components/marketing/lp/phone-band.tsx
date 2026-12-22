import type { StaticImageData } from "next/image";

import type { LandingCopy } from "./copy";
import styles from "./phone-band.module.css";
import { PhoneFrame } from "./phone-frame";

/**
 * Real screens of the app with the made-up Oakmere demo business (22/12/2026). Sizes are the
 * files' own, so the page never moves while they load.
 */
const shot = (name: string): StaticImageData => ({
  src: `/marketing/shots/${name}.webp`,
  width: 780,
  height: 1688,
});
export const PHONE_SHOTS = [
  shot("phone-temperatures"),
  shot("phone-housekeeping"),
  shot("phone-events"),
];

/** The deep band: three real phone screens that rise at different speeds as the page scrolls. */
export function PhoneBand({ copy }: { copy: LandingCopy["phone"] }) {
  return (
    <section aria-labelledby="phone-title" className={styles.inset}>
      <div className={styles.band}>
        <div className={styles.text}>
          <h2 id="phone-title" className={styles.title}>
            {copy.title}
          </h2>
          <p className={styles.lead}>{copy.body}</p>
        </div>
        {/* Scrolls sideways on narrow screens, so the keyboard must be able to reach it. */}
        <ul className={styles.phones} tabIndex={0} aria-labelledby="phone-title">
          {copy.items.map((item, i) => (
            <li key={item.name} className={styles.item}>
              <p className={styles.name}>{item.name}</p>
              <PhoneFrame
                shot={PHONE_SHOTS[i]}
                alt={item.alt}
                sizes="(min-width: 1024px) 20vw, 260px"
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
