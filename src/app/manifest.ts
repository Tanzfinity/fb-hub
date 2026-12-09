import type { MetadataRoute } from "next";

// PWA manifest. Offline support (service worker) arrives with Daily Operations in Phase 3.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Taventra Hub",
    short_name: "Taventra Hub",
    description: "One intelligent operational workspace for hospitality teams.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f1f5f8",
    theme_color: "#102c40",
    lang: "en-GB",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
