import { NotFoundMessage } from "@/components/site/not-found-message";

/** "Page not found" inside the workspace: the menus stay, and Home is their own Home. */
export default function WorkspaceNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <NotFoundMessage />
    </div>
  );
}
