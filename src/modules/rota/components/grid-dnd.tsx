"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/feedback";
import { useNotice } from "@/components/forms/notices";
import { cn } from "@/lib/utils";
import { moveShift } from "../planning-actions";

/**
 * Drag and drop on the manager's week grid: drag a shift to another person or
 * day to move it; hold Alt (Option on a Mac) or Ctrl while dropping to copy it.
 * The shift's own page remains the keyboard-accessible way to do the same.
 */
type Drop = (shiftId: string, membershipId: string, date: string, copy: boolean) => void;
const DndContext = createContext<{ drop: Drop; pending: boolean } | null>(null);
const TYPE = "application/x-fbhub-shift";

export function RotaDnd({
  orgSlug,
  enabled,
  children,
}: {
  orgSlug: string;
  enabled: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("rota");
  const notice = useNotice();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const drop: Drop = (shiftId, membershipId, date, copy) =>
    start(async () => {
      setError(null);
      const result = await moveShift({ orgSlug, shiftId, membershipId, date, copy });
      if (result.status === "error") setError(result.message || t("errors.move"));
      else {
        if (result.message) notice?.(result.message);
        router.refresh();
      }
    });
  if (!enabled) return <>{children}</>;
  return (
    <DndContext.Provider value={{ drop, pending }}>
      {error ? (
        <Alert tone="danger" className="mb-3">
          {error}
        </Alert>
      ) : null}
      <div aria-busy={pending} className={cn(pending && "opacity-70")}>
        {children}
      </div>
    </DndContext.Provider>
  );
}

export function DraggableShift({
  shiftId,
  children,
}: {
  shiftId: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(DndContext);
  if (!ctx) return <>{children}</>;
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TYPE, shiftId);
        e.dataTransfer.effectAllowed = "copyMove";
      }}
      className="cursor-grab active:cursor-grabbing"
    >
      {children}
    </div>
  );
}

export function DropCell({
  membershipId,
  date,
  className,
  children,
}: {
  membershipId: string;
  date: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(DndContext);
  const [over, setOver] = useState(false);
  if (!ctx) return <td className={className}>{children}</td>;
  return (
    <td
      className={cn(className, over && "bg-accent/10 outline-accent outline-2 -outline-offset-2")}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = e.altKey || e.ctrlKey ? "copy" : "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData(TYPE);
        if (id) ctx.drop(id, membershipId, date, e.altKey || e.ctrlKey);
      }}
    >
      {children}
    </td>
  );
}
