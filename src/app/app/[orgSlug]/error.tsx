"use client";

import { ErrorMessage, type PageError } from "@/components/site/error-message";

/** An error inside the workspace: the menus stay, so there is always a way on. */
export default function WorkspaceErrorPage(props: PageError) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <ErrorMessage {...props} />
    </div>
  );
}
