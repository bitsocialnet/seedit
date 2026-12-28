import { createStore } from 'zustand/vanilla';

// Ordering is a display preference. Never rewrite a whole account or change its subscriptions.
export const subscriptionOrders = createStore<Map<string, string[]>>(() => new Map());
const storageKey = (id: string) => 'seedit:subscription-order:' + id;

export const readOrder = (id: string): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(id)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((address) => typeof address === 'string') : [];
  } catch {
    return [];
  }
};

export const saveOrder = (id: string, order: string[]) => {
  // An empty order must also invalidate mounted consumers that read the previous value only from storage.
  subscriptionOrders.setState((current) => new Map(current).set(id, order), true);
  try {
    if (order.length) localStorage.setItem(storageKey(id), JSON.stringify(order));
    else localStorage.removeItem(storageKey(id));
  } catch {
    // Keep the new order for this session if the browser blocks storage.
  }
};
