import Link from "@/components/ui/link";
import { Alert } from "@/components/ui/feedback";

/** Nothing here yet, said to somebody who can change that: what to do, and the page that does it. */
export function ChangeHere({
  children,
  link,
  href,
}: {
  children: React.ReactNode;
  link: string;
  href: string;
}) {
  return (
    <Alert tone="info">
      <p>{children}</p>
      <Link
        href={href}
        className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
      >
        {link}
      </Link>
    </Alert>
  );
}
