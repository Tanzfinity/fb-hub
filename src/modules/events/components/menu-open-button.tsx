"use client";

import { useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { menuLink } from "../actions";

/**
 * Opens one menu version in a new tab through a short-lived signed link. The link is asked for
 * on press (the server checks that this person may see the version) and never stored.
 */
export function MenuOpenButton({
  orgSlug,
  menuId,
  label,
  ariaLabel,
  errorLabel,
  variant = "secondary",
}: {
  orgSlug: string;
  menuId: string;
  label: string;
  /** A fuller name when several Open buttons share one page; it starts with `label`. */
  ariaLabel?: string;
  errorLabel: string;
  variant?: "secondary" | "ghost";
}) {
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);

  function open() {
    setFailed(false);
    // Opened straight away so that pop-up blockers see a press; pointed at the link below.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    start(async () => {
      const result = await menuLink({ orgSlug, menuId });
      const url = (result.data as { url?: string } | undefined)?.url;
      if (result.status === "success" && url) {
        if (tab) tab.location.href = url;
        else window.location.assign(url);
      } else {
        tab?.close();
        setFailed(true);
      }
    });
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant={variant}
        onClick={open}
        disabled={pending}
        aria-label={ariaLabel}
      >
        <ExternalLink aria-hidden />
        {label}
      </Button>
      {failed ? (
        <span role="alert" className="text-danger text-xs">
          {errorLabel}
        </span>
      ) : null}
    </span>
  );
}
