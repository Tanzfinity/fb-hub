"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { watchDevicePerson } from "@/lib/device-person";
import { pagePerson } from "@/lib/page-person";
import { showStuck } from "@/lib/stuck";

/**
 * Says whose page this is, for the server actions sent from it. The id of the first drawing stays: a refresh after somebody else
 * signed in brings their id, but what was typed is still from the person who opened the page. A layout effect, because the pages
 * inside send what waits on the device in an ordinary one.
 */
export function PagePerson({ id }: { id: string }) {
  const [first] = useState(id);
  useLayoutEffect(() => pagePerson(first), [first]);
  // Locks the page while somebody else is signed in on this device (components/forms/stuck-bar.tsx).
  useEffect(
    () => watchDevicePerson(first, id, (other) => showStuck(other ? "otherPerson" : null)),
    [first, id],
  );
  return null;
}
