import type { LocalNotification, NotificationPermissionStatus } from './common';

/**
 * Requests permission to display notifications.
 * Must be called from a user interaction context (e.g., button click).
 */
export async function requestWebNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window) || !navigator.serviceWorker) {
    console.warn('Web Notifications or Service Worker not supported.');
    return false;
  }

  try {
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  } catch (error) {
    console.error('Error requesting notification permission:', error);
    return false;
  }
}

/**
 * Reads the current notification permission without prompting.
 */
export function getWebNotificationPermissionStatus(): NotificationPermissionStatus {
  if (!('Notification' in window) || !navigator.serviceWorker) return 'not-supported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'not-determined';
}

// Service worker readiness can wait indefinitely. Resolve it before taking a delivery lock.
export async function prepareWebLocalNotification(notification: Omit<LocalNotification, 'id'>) {
  if (!navigator.serviceWorker) return;

  const registration = await navigator.serviceWorker.ready;
  return () => {
    if (!registration.active) throw new Error('No active Service Worker registration found.');
    registration.active.postMessage({ type: 'SHOW_NOTIFICATION', payload: notification });
  };
}
