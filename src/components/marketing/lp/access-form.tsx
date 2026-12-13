"use client";

import { useEffect, useRef, useState } from "react";

import { newAccessChallenge } from "@/app/(auth)/request-access/actions";
import { RequestAccessForm } from "@/app/(auth)/request-access/request-access-form";
import type { AccessChallenge } from "@/lib/proof-of-work";

import styles from "./access-form.module.css";
import { whenVisible } from "./when-visible";

/**
 * The real request-access form, unchanged, on the landing page. The signed challenge is fetched
 * only when the form first comes into view, so the landing page itself stays static.
 */
export function LandingAccessForm({ idPrefix, loading }: { idPrefix: string; loading: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [challenge, setChallenge] = useState<AccessChallenge | null | undefined>(undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    return whenVisible(el, () => {
      newAccessChallenge()
        .then((c) => setChallenge(c))
        .catch(() => setChallenge(null));
    });
  }, []);

  return (
    <div ref={box} className={styles.box}>
      {challenge === undefined ? (
        <div className={styles.placeholder} role="status">
          {loading}
        </div>
      ) : (
        <RequestAccessForm challenge={challenge} idPrefix={idPrefix} />
      )}
    </div>
  );
}
