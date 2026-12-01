import type { MetadataRoute } from "next";

// PWA manifest. Offline support (service worker) arrives with Daily Operations in Phase 3.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "F&B Hub",
    short_name: "F&B Hub",
    description: "One intelligent operational workspace for hospitality teams.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#faf8f5",
    theme_color: "#24463a",
    lang: "en-GB",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
