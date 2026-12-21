import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./functions.module.css";
import { Ticks } from "./visual";

type Fn = LandingCopy["functions"];
type Item = Fn["areas"][number]["items"][number] & { status?: string };

/**
 * Every function of the app, grouped by the app's header areas (owner, 21/12/2026). The list is
 * taken from the modules and pages that exist; items not yet released say "Coming soon".
 */
export function Functions({ copy }: { copy: Fn }) {
  return (
    <section id="functions" aria-labelledby="functions-title" className={lp.wrap}>
      <div className={lp.intro}>
        <div>
          <p className={lp.chip}>{copy.kicker}</p>
          <h2 id="functions-title" className={cn(lp.title, styles.title)}>
            {copy.title}
          </h2>
        </div>
        <p className={lp.lead}>{copy.body}</p>
      </div>

      <nav aria-label={copy.jump} className={styles.jump}>
        <ul>
          {copy.areas.map((area) => (
            <li key={area.id}>
              <a href={`#${area.id}`} className={styles.jumpLink}>
                {area.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className={styles.areas}>
        {copy.areas.map((area) => (
          <section
            key={area.id}
            id={area.id}
            aria-labelledby={`${area.id}-title`}
            className={styles.area}
          >
            <div className={styles.areaHead}>
              <h3 id={`${area.id}-title`} className={styles.areaTitle}>
                {area.title}
              </h3>
              <p className={styles.areaBody}>{area.body}</p>
            </div>
            <ul className={styles.cards}>
              {(area.items as Item[]).map((item) => (
                <li key={item.name} data-function className={cn(lp.card, styles.card)}>
                  <h4 className={styles.cardTitle}>
                    {item.name}
                    {item.status === "early" || item.status === "soon" ? (
                      <span className={cn(styles.status, styles[item.status])}>
                        {copy.status[item.status]}
                      </span>
                    ) : null}
                  </h4>
                  <p className={styles.cardBody}>{item.body}</p>
                  <Ticks items={item.points} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
