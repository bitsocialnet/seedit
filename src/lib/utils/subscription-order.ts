const storageKey = (id: string) => 'seedit:subscription-order:' + id;
const retiredKey = (id: string) => 'seedit:retired:' + id;

// A storage failure must not mask a deletion error or stop deletion when only the marker is blocked.
const setMarker = (id: string, value: string) => {
  try {
    localStorage.setItem(retiredKey(id), value);
    return true;
  } catch {
    return false;
  }
};

const releaseMarker = (id: string) => {
  try {
    localStorage.removeItem(retiredKey(id));
  } catch {
    setMarker(id, '');
  }
};

// A browser releases this lock if the deleting tab is closed before its rollback callback runs.
export const withRetirementLock = (id: string, remove: () => Promise<void>) => globalThis.navigator?.locks?.request(retiredKey(id), remove) ?? remove();

/** Recheck an interrupted deletion only after its owner releases the lock. */
export const resumeAfterFailedDeletion = async (id: string, accountExists: (id: string) => Promise<boolean | undefined>) => {
  try {
    const marker = localStorage.getItem(retiredKey(id));
    if (!marker || marker === '1') return false;
    const check = async () => {
      const survives = await accountExists(id);
      if (localStorage.getItem(retiredKey(id)) === marker) {
        if (survives === true) releaseMarker(id);
        if (survives === false) setMarker(id, '1');
      }
      return !localStorage.getItem(retiredKey(id));
    };
    const locks = globalThis.navigator?.locks;
    return await (locks ? locks.request(retiredKey(id), { ifAvailable: true }, (lock) => (lock ? check() : false)) : check());
  } catch {
    return false;
  }
};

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
  // Distinguish attempts so a delayed metadata read cannot undo a later deletion in another tab.
  const marker = globalThis.crypto?.randomUUID?.() ?? String(Math.random());
  const marked = setMarker(id, marker);
  if (!marked && !previous) return;
  try {
    clearStoredOrder(id);
  } catch (error) {
    if (marked) releaseMarker(id);
    throw error;
  }
  // A full store may only have room for the retirement marker after dropping the addresses.
  if (!marked && !setMarker(id, marker)) return;
  return (survives: boolean | undefined) => {
    try {
      if (survives === false) {
        setMarker(id, '1');
        clearStoredOrder(id);
        return;
      }
      if (localStorage.getItem(retiredKey(id)) !== marker) return;
      if (!survives) return;
      try {
        if (previous) localStorage.setItem(storageKey(id), previous);
      } finally {
        releaseMarker(id);
      }
    } catch {
      // Keep the original account error even if the order cannot be restored.
    }
  };
};
