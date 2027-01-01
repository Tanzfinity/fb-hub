"use client";

import { useLayoutEffect, useState } from "react";
import { pagePerson } from "@/lib/page-person";

/**
 * Says whose page this is, for the server actions sent from it. The id of the first drawing stays: a refresh after somebody else
 * signed in brings their id, but what was typed is still from the person who opened the page. A layout effect, because the pages
 * inside send what waits on the device in an ordinary one.
 */
export function PagePerson({ id }: { id: string }) {
  const [first] = useState(id);
  useLayoutEffect(() => pagePerson(first), [first]);
  return null;
}
