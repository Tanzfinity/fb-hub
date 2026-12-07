"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark" | "system";
const KEY = "fbhub-theme";
const listeners = new Set<() => void>();

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "dark" || v === "system" ? v : "light";
  } catch {
    return "light";
  }
}

function apply(theme: Theme) {
  try {
    if (theme === "light") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Storage unavailable (private mode): still apply for this page view.
  }
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const OPTIONS = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
] as const;

/** Light / Dark / System preference, saved on this device. */
export function ThemeSwitch({ className }: { className?: string }) {
  const t = useTranslations("common.theme");
  const theme = useSyncExternalStore(subscribe, read, () => "light" as Theme);
  return (
    <div
      role="radiogroup"
      aria-label={t("label")}
      className={cn("border-border bg-surface-muted flex gap-1 rounded-full border p-1", className)}
    >
      {OPTIONS.map(({ value, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => apply(value)}
          className="text-muted-foreground hover:text-foreground aria-checked:bg-ink aria-checked:text-ink-foreground flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full text-[13px] font-bold"
        >
          <Icon className="size-4" aria-hidden />
          {t(value)}
        </button>
      ))}
    </div>
  );
}
