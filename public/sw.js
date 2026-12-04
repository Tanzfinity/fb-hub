/* Taventra Hub service worker: push notifications only (no caching). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Taventra Hub";
  let url = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
  // Open through /app/<org>/notifications/<id>, which marks it read and then redirects.
  const org = /^\/app\/([a-z0-9-]+)\//.exec(url);
  const id = typeof data.tag === "string" ? data.tag : "";
  if (org && /^[0-9a-f-]{36}$/i.test(id)) url = `/app/${org[1]}/notifications/${id}`;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: "Tap to open Taventra Hub.",
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if (w.url === url && "focus" in w) return w.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
