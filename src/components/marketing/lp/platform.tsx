import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import { ICONS } from "./icons";
import lp from "./lp.module.css";
import styles from "./sections.module.css";

const STATUS = { live: styles.live, early: styles.early, road: styles.road } as const;

export function Platform({ copy }: { copy: LandingCopy }) {
  const p = copy.platform;
  return (
    <section id="platform" aria-labelledby="platform-title" className={lp.wrap}>
      <h2 id="platform-title" className={lp.title}>
        {p.title}
      </h2>
      <p className={lp.lead}>{p.body}</p>
      <div className={styles.groups}>
        {p.groups.map((group) => (
          <div key={group.title} className={cn(lp.card, styles.group)} data-reveal>
            <h3 className={styles.groupTitle}>{group.title}</h3>
            <ul className={styles.modules}>
              {group.items.map((item) => {
                const Icon = ICONS[item.icon];
                const status = item.status as keyof typeof STATUS;
                return (
                  <li key={item.name} data-module={item.icon} className={styles.module}>
                    <span className={styles.moduleIcon} aria-hidden="true">
                      {Icon ? <Icon className="size-4" /> : null}
                    </span>
                    <div className={styles.moduleText}>
                      <div className={styles.moduleHead}>
                        <span className={styles.moduleName}>{item.name}</span>
                        <span className={cn(styles.status, STATUS[status])}>
                          {p.status[status]}
                        </span>
                      </div>
                      <p className={styles.moduleBody}>{item.body}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className={cn(lp.card, styles.more)} data-reveal>
        <div>
          <p className={lp.chip}>{copy.more.kicker}</p>
          <h3 className={styles.moreTitle}>{copy.more.title}</h3>
          <p className={styles.body}>{copy.more.body}</p>
        </div>
        <ul className={styles.pills}>
          {copy.more.items.map((item) => (
            <li key={item} data-pill className={styles.pill}>
              {item}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
