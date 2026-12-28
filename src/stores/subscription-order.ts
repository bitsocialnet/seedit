import { createStore } from 'zustand/vanilla';
import { accountExists } from '../lib/utils/starter-account-persistence';
import { resumeAfterFailedDeletion, writeOrder } from '../lib/utils/subscription-order';

// Ordering is a display preference. Never rewrite a whole account or change its subscriptions.
export const subscriptionOrders = createStore<Map<string, string[]>>(() => new Map());

export const saveOrder = async (id: string, order: string[]) => {
  const saved = writeOrder(id, order) ? order : [];
  // An empty order must also invalidate mounted consumers that read the previous value only from storage.
  subscriptionOrders.setState((current) => new Map(current).set(id, saved), true);
  if (saved === order || !(await resumeAfterFailedDeletion(id, accountExists))) return;
  // A later drag may have superseded the pending order while waiting for metadata.
  if (subscriptionOrders.getState().get(id) === saved && writeOrder(id, order)) subscriptionOrders.setState((current) => new Map(current).set(id, order), true);
};
