import { notFound } from "next/navigation";

/**
 * Any workspace address with no page of its own. Without this, Next.js shows the root "Page not
 * found", outside the workspace layout and so without the menus. Real pages always win.
 */
export default function UnknownWorkspaceAddress(): never {
  notFound();
}
