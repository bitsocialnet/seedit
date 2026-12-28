const storageKey = (id: string) => 'seedit:subscription-order:' + id;
const retiredKey = (id: string) => 'seedit:retired:' + id;

export const readOrder = (id: string): string[] => {
  try {
    if (localStorage.getItem(retiredKey(id))) return [];
    const saved = JSON.parse(localStorage.getItem(storageKey(id)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((address) => typeof address === 'string') : [];
  } catch {
    return [];
  }
};

const clearStoredOrder = (id: string) => {
  try {
    localStorage.removeItem(storageKey(id));
  } catch {
    localStorage.setItem(storageKey(id), '[]');
  }
};

/** Recheck after the write in case another tab retired this account between the two storage operations. */
export const writeOrder = (id: string, order: string[]) => {
  try {
    if (localStorage.getItem(retiredKey(id))) return false;
    if (order.length) localStorage.setItem(storageKey(id), JSON.stringify(order));
    else clearStoredOrder(id);
    if (localStorage.getItem(retiredKey(id))) {
      clearStoredOrder(id);
      return false;
    }
  } catch {
    // Keep the new order for this session if the browser blocks storage.
  }
  return true;
};

/** Retire before deleting the account, while its local ID is still available for cleanup or retry. */
export const retireOrder = (id: string) => {
  let previous: string | null;
  try {
    previous = localStorage.getItem(storageKey(id));
  } catch {
    // Neither reading nor writing preferences is available here.
    return;
  }
  try {
    localStorage.setItem(retiredKey(id), '1');
  } catch {
    if (!previous) return;
    // A full store may only have room for the retirement marker after dropping the addresses.
    clearStoredOrder(id);
    localStorage.setItem(retiredKey(id), '1');
  }
  clearStoredOrder(id);
  return () => {
    if (previous) localStorage.setItem(storageKey(id), previous);
    localStorage.removeItem(retiredKey(id));
  };
};
