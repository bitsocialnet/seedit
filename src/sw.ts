/// <reference lib="webworker" />
/* eslint-disable no-restricted-globals */

import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

cleanupOutdatedCaches();
const assets = self.__WB_MANIFEST;
if (import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true') {
  // Keep the 1.5 MB client out of the installation download. Only cache
  // fingerprinted, same-build application files, never a mailbox exchange.
  const optional = new Set<string>();
  const shell = assets.filter((entry) => {
    const asset = typeof entry === 'string' ? entry : entry.url;
    if (!/^assets\/(native-dm-sdk|mail-client|bitsocial_chat_m0_bg)-[\w-]+\.(js|wasm)$/.test(asset)) return true;
    optional.add(new URL(asset, self.location.href).href);
    return false;
  });
  const cacheName = 'seedit-native-dm-client';
  const assetRequest = (url: string) => new Request(url, { mode: 'same-origin', redirect: 'error' });
  const upgradeClient = async (prune: boolean) => {
    if (!(await caches.has(cacheName))) return;
    const cache = await caches.open(cacheName);
    const existing = await cache.keys();
    if (!existing.length) return;
    const missing = Array.from(optional).filter((url) => !existing.some((key) => key.url === url));
    if (missing.length) await cache.addAll(missing.map(assetRequest));
    if (prune) await Promise.all(existing.filter((request) => !optional.has(request.url)).map((request) => cache.delete(request)));
  };
  // An installed client must work offline after an update, even without a
  // Seedit page open. A failed install leaves the old worker in control.
  self.addEventListener('install', (event) => event.waitUntil(upgradeClient(false)));
  const loadAsset = async (request: Request) => {
    const cache = await caches.open(cacheName).catch(() => undefined);
    const saved = await cache?.match(request).catch(() => undefined);
    if (saved) return saved;
    const response = await fetch(request);
    if (response.ok && !response.redirected) await cache?.put(request, response.clone()).catch(() => undefined);
    return response;
  };
  self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET' || !optional.has(request.url)) return;
    event.respondWith(loadAsset(request));
  });
  self.addEventListener('message', (event) => {
    // The page can request this build's fixed list only. No user-supplied URLs.
    if (event.data?.type === 'CACHE_NATIVE_DM_CLIENT') {
      event.waitUntil(Promise.allSettled(Array.from(optional, (url) => loadAsset(assetRequest(url)))));
    }
  });
  self.addEventListener('activate', (event) => {
    // The old worker may have cached the first enrollment while this worker
    // was downloading the shell. Preserve those files if a late fetch fails.
    event.waitUntil(upgradeClient(true).catch(() => undefined));
  });
  precacheAndRoute(shell);
} else {
  precacheAndRoute(assets);
}

// Standard SW lifecycle methods
self.skipWaiting();
clientsClaim();

// Interface for the notification data expected from the main app
interface NotificationData {
  title: string;
  body: string;
  icon?: string;
  url?: string; // URL to open on click
}

// Listen for messages from the client (main app)
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const data: NotificationData = event.data.payload;
    event.waitUntil(
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: data.icon || '/android-chrome-192x192.png', // Default icon
        data: { url: data.url }, // Pass URL to click handler
        tag: data.body + '_' + Date.now(), // Make the tag unique by adding a timestamp
      }),
    );
  }
});

// Handle notification clicks
self.addEventListener('notificationclick', (event) => {
  event.notification.close(); // Close the notification

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const urlToOpen = event.notification.data?.url || '/';

      // Check if a window/tab matching the URL is already open
      for (const client of clientList) {
        // Use endsWith because client.url might have query params
        if (client.url.endsWith(urlToOpen) && 'focus' in client) {
          return client.focus(); // Focus the existing window/tab
        }
      }

      // If no matching window/tab is found, open a new one
      if (self.clients.openWindow) {
        return self.clients.openWindow(urlToOpen);
      }
    }),
  );
});
