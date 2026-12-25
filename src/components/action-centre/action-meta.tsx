import type { ActionItem } from "@/core/action-centre";
import { overdueLabel, type Late } from "@/core/late-by";
import { actionWhat, actionWhen } from "./action-facts";

/** The quiet line of an Action Centre row: only "Overdue" is red, the rest says what it is. */
export function ActionMeta({
  item,
  late,
  t,
  tc,
}: {
  item: ActionItem;
  late: Late | null;
  t: Parameters<typeof actionWhat>[1];
  tc: Parameters<typeof overdueLabel>[1];
}) {
  const facts = [
    actionWhat(item, t),
    actionWhen(item, t),
    item.owner_name ? t("ownedBy", { name: item.owner_name }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (!late) return <>{facts}</>;
  return (
    <>
      <span className="font-semibold text-(--danger-text)">{overdueLabel(late, tc)}</span>
      {facts ? ` · ${facts}` : null}
    </>
  );
}
