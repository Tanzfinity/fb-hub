import { Children } from "react";
import { ListRows as SharedListRows } from "@/components/ui/list-row";

/**
 * `ListRows` for lists whose rows are partly conditional: a row that is `null` or `false` is left
 * out instead of drawing an empty line.
 */
export function ListRows({ children, ...props }: React.ComponentProps<typeof SharedListRows>) {
  return <SharedListRows {...props}>{Children.toArray(children)}</SharedListRows>;
}
