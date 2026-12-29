"use client";

import "./globals.css";
import { Button } from "@/components/ui/button";
import { GLOBAL_ERROR_TEXT as t } from "./global-error-text";

/**
 * The last resort: the root layout itself failed, so none of the app's providers, messages or menus
 * are there. It brings its own page, styles and words, and loads the page afresh to try again.
 */
export default function GlobalError() {
  return (
    <html lang="en-GB" data-theme="light" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>{t.errorTitle}</title>
        <main
          id="main"
          data-look="sunrise-colours"
          className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center"
        >
          <h1 className="text-3xl font-extrabold">{t.errorTitle}</h1>
          <p className="text-muted-foreground max-w-md">{t.errorBody}</p>
          <Button onClick={() => window.location.reload()}>{t.retry}</Button>
        </main>
      </body>
    </html>
  );
}
