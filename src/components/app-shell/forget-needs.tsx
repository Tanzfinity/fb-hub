"use client";

import { useEffect } from "react";
import { needsStore } from "./needs-store";

/**
 * On the sign-in pages: drops the number of waiting items a tab keeps between page loads. Signing
 * out clears it already; a session that ran out ends with a full page load, which does not.
 */
export function ForgetNeeds() {
  useEffect(() => needsStore.clear(), []);
  return null;
}
