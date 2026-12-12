// Get A Lawyer service worker: push alerts for lawyers (talk-now requests, new bookings).
// It stores nothing and answers no page requests.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Only pages of this site are ever opened from an alert.
function target(url) {
  try {
    const parsed = new URL(url || "/portal", self.location.origin);
    return parsed.origin === self.location.origin ? parsed.href : `${self.location.origin}/portal`;
  } catch {
    return `${self.location.origin}/portal`;
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const urgent = data.tag === "talk-now";
  event.waitUntil(
    self.registration.showNotification(String(data.title || "Get A Lawyer"), {
      body: String(data.body || ""),
      tag: String(data.tag || "get-a-lawyer"),
      renotify: true,
      requireInteraction: urgent,
      vibrate: urgent ? [300, 150, 300, 150, 300] : [200],
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: target(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = target(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((one) => new URL(one.url).pathname.startsWith("/portal"));
      if (open) return open.navigate(url).then((page) => (page || open).focus());
      return self.clients.openWindow(url);
    }),
  );
});
