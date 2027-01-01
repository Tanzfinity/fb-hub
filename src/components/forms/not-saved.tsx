import { Alert } from "@/components/ui/feedback";

export type NotSaved = { label: string; error: string };

/** Records kept on this device that the server refused: which ones, and why. */
export function NotSavedList({ title, rows }: { title: string; rows: NotSaved[] }) {
  if (!rows.length) return null;
  return (
    <Alert tone="danger" title={title}>
      <ul className="list-disc pl-5">
        {rows.map((r, i) => (
          <li key={i}>
            {r.label}: {r.error}
          </li>
        ))}
      </ul>
    </Alert>
  );
}
