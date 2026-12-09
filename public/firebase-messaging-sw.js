self.addEventListener("push", (event) => {
  if (!event.data) return;
  event.waitUntil(
    self.registration.showNotification("ReClaim AI", {
      body: "You have a new update. Open ReClaim AI to view it.",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.openWindow(
      new URL("./#notifications", self.registration.scope).href,
    ),
  );
});
