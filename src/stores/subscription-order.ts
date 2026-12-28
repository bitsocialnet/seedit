import { createStore } from 'zustand/vanilla';
import { writeOrder } from '../lib/utils/subscription-order';

// Ordering is a display preference. Never rewrite a whole account or change its subscriptions.
export const subscriptionOrders = createStore<Map<string, string[]>>(() => new Map());

export const saveOrder = (id: string, order: string[]) => {
  const saved = writeOrder(id, order) ? order : [];
  // An empty order must also invalidate mounted consumers that read the previous value only from storage.
  subscriptionOrders.setState((current) => new Map(current).set(id, saved), true);
};
