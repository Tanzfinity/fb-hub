import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

import type { AppCardData } from "./app-card";
import type { LandingCopy } from "./copy";
import lp from "./lp.module.css";
import styles from "./sections.module.css";
import { PhotoVisual, Ticks } from "./visual";

type CardKey = keyof LandingCopy["cards"];
type DeptId = "front-desk" | "kitchen" | "bar" | "people" | "events";

export type Department = { id: DeptId; photo: string; cards: [CardKey, CardKey] };

/** The five department rows, in the order of the header's "Who it's for" menu. */
export const DEPARTMENTS: Department[] = [
  { id: "front-desk", photo: "/marketing/people/stripes.webp", cards: ["arrivals", "deskCheck"] },
  { id: "kitchen", photo: "/marketing/people/chefhat.webp", cards: ["temps", "delivery2"] },
  { id: "bar", photo: "/marketing/people/barista.webp", cards: ["stockCount", "closing"] },
  { id: "people", photo: "/marketing/people/mgr2.webp", cards: ["waiting", "satCost"] },
  { id: "events", photo: "/marketing/people/man.webp", cards: ["wedding", "kitchenNotes"] },
];

export function CtaPair({ request, demo }: { request: string; demo: string }) {
  return (
    <div className={styles.ctas}>
      <Link href="/request-access" className={cn(lp.btn, lp.btnPrimary)}>
        {request}
      </Link>
      <Link href="/request-access?for=demo" className={cn(lp.btn, styles.outline)}>
        {demo}
      </Link>
    </div>
  );
}

export function DepartmentRow({
  dept,
  reverse,
  copy,
}: {
  dept: Department;
  reverse: boolean;
  copy: LandingCopy;
}) {
  const text = copy.departments[dept.id];
  const cards = dept.cards.map((k) => copy.cards[k] as AppCardData);
  return (
    <section
      id={dept.id}
      aria-labelledby={`${dept.id}-title`}
      className={cn(lp.wrap, styles.split, reverse && styles.reverse)}
    >
      <div className={styles.text} data-reveal>
        <p className={styles.badge}>{copy.available}</p>
        <h3 id={`${dept.id}-title`} className={styles.h3}>
          {text.title}
        </h3>
        <p className={styles.leadStrong}>{text.lead}</p>
        <p className={styles.body}>{text.body}</p>
        <Ticks items={text.points} />
        <CtaPair request={copy.request} demo={copy.demo} />
      </div>
      <PhotoVisual photo={dept.photo} cards={cards} />
    </section>
  );
}
