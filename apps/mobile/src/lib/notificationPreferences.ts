// Match the notification_type enum used by the admin composer. Payment and
// system messages always count. Muting a badge never hides an inbox message.
export const notificationDefaults = {
  order_update: true,
  shipment: true,
  promotion: false,
  support: true,
};
export type NotificationSettings = typeof notificationDefaults;
export const notificationKey = (userId: string) => "chinasuuq-notif-settings:" + userId;

export function parseNotificationSettings(raw: string | null): NotificationSettings {
  const settings = { ...notificationDefaults };
  if (!raw) return settings;
  try {
    const stored = JSON.parse(raw);
    for (const key of Object.keys(settings) as (keyof NotificationSettings)[]) {
      if (typeof stored?.[key] === "boolean") settings[key] = stored[key];
    }
  } catch { /* Keep the defaults if a previous write was incomplete. */ }
  return settings;
}

export function mutedNotificationTypes(settings: NotificationSettings) {
  return (Object.keys(notificationDefaults) as (keyof NotificationSettings)[])
    .filter((key) => !settings[key]);
}

const listeners = new Set<() => void>();
export function refreshUnreadBadge() {
  listeners.forEach((refresh) => refresh());
}
export function subscribeUnreadBadge(refresh: () => void) {
  listeners.add(refresh);
  return () => { listeners.delete(refresh); };
}
