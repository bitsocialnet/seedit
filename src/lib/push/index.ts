import { Capacitor } from '@capacitor/core';
import type { LocalNotification, NotificationPermissionStatus } from './common';
import { getWebNotificationPermissionStatus, requestWebNotificationPermission, prepareWebLocalNotification } from './web';
import { getNativeNotificationPermissionStatus, requestNativeNotificationPermission, showNativeLocalNotification, initializeNativeNotificationListeners } from './native';
import { requestElectronNotificationPermission, showElectronLocalNotification } from './electron';

// --- Platform Detection Functions ---
function checkIsElectron(): boolean {
  // Check window property dynamically
  return window.electronApi?.isElectron === true;
}

function checkIsNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

// Use a small counter for notification IDs to ensure Java int compatibility
let notificationIdCounter = 1; // Start at 1

// --- Initialization ---

/**
 * Initializes platform-specific notification listeners (currently only needed for Capacitor).
 * Should be called once when the app starts.
 */
export function initializeNotificationSystem(): void {
  const isNative = checkIsNativePlatform();
  const isElectron = checkIsElectron();
  if (isNative) {
    initializeNativeNotificationListeners();
  }
  console.log('Notification system initialized for platform:', isNative ? 'Native' : isElectron ? 'Electron' : 'Web');
}

// --- Permissions ---

/**
 * Requests permission to show notifications based on the current platform.
 * Must be called from a user interaction context (e.g., button click).
 */
export async function requestNotificationPermission(): Promise<boolean> {
  const isNative = checkIsNativePlatform();
  const isElectron = checkIsElectron();

  if (isNative) {
    return requestNativeNotificationPermission();
  }
  if (isElectron) {
    return requestElectronNotificationPermission();
  }
  // Fallback to Web Platform
  if (!isNative && !isElectron) {
    return requestWebNotificationPermission();
  }
  console.warn('Notification permission request: Unknown platform.');
  return false;
}

/**
 * Reads the current notification permission on web and native platforms without prompting.
 * Electron reports its status through window.electronApi.getNotificationStatus instead.
 */
export async function getNotificationPermissionStatus(): Promise<NotificationPermissionStatus> {
  if (checkIsNativePlatform()) {
    return getNativeNotificationPermissionStatus();
  }
  return getWebNotificationPermissionStatus();
}

// --- Showing Notifications ---

// After preparation the returned function starts delivery synchronously, so the caller
// can check that the account is still eligible immediately before handing off.
export async function prepareLocalNotification(notificationData: Omit<LocalNotification, 'id'>) {
  const notification = { ...notificationData, id: notificationIdCounter++ };
  if (checkIsNativePlatform()) {
    if ((await getNativeNotificationPermissionStatus()) !== 'granted') return;
    return () => showNativeLocalNotification(notification);
  }
  if (checkIsElectron()) return () => showElectronLocalNotification(notification);
  return prepareWebLocalNotification(notification);
}

export async function showLocalNotification(notificationData: Omit<LocalNotification, 'id'>): Promise<void> {
  try {
    const send = await prepareLocalNotification(notificationData);
    await send?.();
  } catch (error) {
    console.error('Error showing local notification:', error);
  }
}
