"use client";

import { ErrorMessage, type PageError } from "@/components/site/error-message";

export default function ErrorPage(props: PageError) {
  return (
    <main
      id="main"
      data-look="sunrise-colours"
      className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center"
    >
      <ErrorMessage {...props} />
    </main>
  );
}
