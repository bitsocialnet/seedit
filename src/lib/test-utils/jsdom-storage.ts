// Import this before any module that reads localStorage. Node 25 and later define a `localStorage` of their own, which is
// undefined without a storage file, and vitest keeps it instead of jsdom's. Older versions already get jsdom's.
const { jsdom } = globalThis as unknown as { jsdom: { window: Pick<typeof globalThis, 'localStorage' | 'Storage'> } };

if (!globalThis.localStorage) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: jsdom.window.localStorage });
  Object.defineProperty(globalThis, 'Storage', { configurable: true, writable: true, value: jsdom.window.Storage });
}
