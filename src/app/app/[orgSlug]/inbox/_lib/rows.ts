import type { PendingLeave } from "@/components/approvals/approvals";
import type { WorkItem } from "@/core/my-work";

export type WorkRow<T extends WorkItem = WorkItem> = {
  item: T;
  /** The request behind a leave item, so it can be decided on the row; null means Open. */
  leave: PendingLeave | null;
};

/** Each item with its leave request, when this person may decide it and it is still waiting. */
export function workRows<T extends WorkItem>(
  items: readonly T[],
  leave: readonly PendingLeave[],
): WorkRow<T>[] {
  const byId = new Map(leave.map((l) => [l.id, l]));
  return items.map((item) => ({
    item,
    leave: item.kind === "leave_pending" ? (byId.get(item.ref_id) ?? null) : null,
  }));
}
