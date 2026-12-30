import Link from "@/components/ui/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

import type { LandingCopy } from "./copy";
import styles from "./footer.module.css";
import lp from "./lp.module.css";

export function Footer({
  copy,
  header,
  legal,
  year,
  company,
}: {
  copy: LandingCopy["footer"];
  header: LandingCopy["header"];
  /** [label, href] for every legal page. */
  legal: [string, string][];
  year: number;
  /** The registered company details (server component), or null in tests. */
  company: ReactNode;
}) {
  const help: [string, string][] = [
    [header.helpCentre, "/help"],
    [header.integrations, "/integrations"],
    [header.request, "/request-access"],
    [header.signIn, "/sign-in"],
    [header.demo, "/request-access?for=demo"],
  ];
  const column = (title: string, links: [string, string][]) => (
    <div className={styles.column}>
      <h2 className={styles.heading}>{title}</h2>
      <ul>
        {links.map(([label, href]) => (
          <li key={label}>
            {href.startsWith("#") ? <a href={href}>{label}</a> : <Link href={href}>{label}</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <footer className={styles.footer}>
      <div className={cn(lp.wrap, styles.grid)}>
        <div className={styles.brand}>
          <Logo />
          <p className={styles.tagline}>{copy.tagline}</p>
          <p className={styles.phoneTitle}>{copy.phoneTitle}</p>
          <p className={styles.small}>{copy.phoneBody}</p>
        </div>
        <nav aria-label={copy.label} className={styles.links}>
          {column(
            copy.departments,
            copy.deptLinks.map((l) => [l.label, l.href]),
          )}
          {column(
            copy.team,
            copy.teamLinks.map((l) => [l.label, l.href]),
          )}
          {column(copy.helpTitle, help)}
          {column(copy.legalTitle, legal)}
        </nav>
      </div>
      <div className={cn(lp.wrap, styles.bottom)}>
        {company ? <div className={styles.company}>{company}</div> : null}
        <p>{copy.copyright.replace("{year}", String(year))}</p>
      </div>
    </footer>
  );
}

export function Closing({
  copy,
}: {
  copy: LandingCopy["closing"] & { request: string; demo: string };
}) {
  return (
    <section aria-labelledby="closing-title" className={styles.closing}>
      <div className={cn(lp.wrap, styles.closingGrid)}>
        <div>
          <h2 id="closing-title" className={styles.closingTitle}>
            <span className={styles.closingAccent}>{copy.a}</span>
            {copy.b}
          </h2>
          <p className={styles.closingBody}>{copy.body}</p>
        </div>
        <div className={styles.closingButtons}>
          <Link href="/request-access" className={cn(lp.btn, styles.closingPrimary)}>
            {copy.request}
          </Link>
          <Link href="/request-access?for=demo" className={cn(lp.btn, styles.closingSecondary)}>
            {copy.demo}
          </Link>
        </div>
      </div>
    </section>
  );
}
