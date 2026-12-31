const preferences = ['subscription-order', 'ignored-roles', 'highlight-comments'] as const;
export type CommunityPreference = (typeof preferences)[number];
const storedPreferences = [...preferences, 'comment-visits'] as const;
type StoredPreference = (typeof storedPreferences)[number];
export const preferenceKey = (name: StoredPreference, id: string) => 'seedit:' + name + ':' + id;
export const retiredKey = (id: string) => 'seedit:retired:' + id;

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

export const readStoredPreference = (name: StoredPreference, id: string): unknown[] => {
  try {
    if (localStorage.getItem(retiredKey(id))) return [];
    const saved = JSON.parse(localStorage.getItem(preferenceKey(name, id)) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

export const readPreference = (name: CommunityPreference, id: string) => [
  ...new Set(readStoredPreference(name, id).filter((value): value is string => typeof value === 'string' && value.length > 0)),
];

const clearPreference = (key: string) => {
  try {
    localStorage.removeItem(key);
  } catch {
    localStorage.setItem(key, '[]');
  }
};

/** Recheck after the write in case another tab retired this account between the two storage operations. */
export const writePreference = (name: StoredPreference, id: string, values: readonly unknown[]) => {
  const key = preferenceKey(name, id);
  try {
    if (localStorage.getItem(retiredKey(id))) return false;
    if (values.length) localStorage.setItem(key, JSON.stringify(values));
    else clearPreference(key);
    if (localStorage.getItem(retiredKey(id))) {
      clearPreference(key);
      return false;
    }
  } catch {
    // Keep the new preference for this session if the browser blocks storage.
    return 'session';
  }
  return true;
};

/** Retire before deleting the account, while its local ID is still available for cleanup or retry. */
export const retireCommunityPreferences = (id: string) => {
  const keys = storedPreferences.map((name) => preferenceKey(name, id));
  let previous: (string | null)[];
  try {
    previous = keys.map((key) => localStorage.getItem(key));
  } catch {
    // Neither reading nor writing preferences is available here.
    return;
  }
  // Distinguish attempts so a delayed metadata read cannot undo a later deletion in another tab.
  const marker = globalThis.crypto?.randomUUID?.() ?? String(Math.random());
  const restore = () =>
    previous.forEach((value, i) => {
      try {
        if (value) localStorage.setItem(keys[i], value);
      } catch {
        // A blocked write for one preference must not keep the other preferences retired.
      }
    });
  const marked = setMarker(id, marker);
  if (!marked && !previous.some(Boolean)) return;
  try {
    keys.forEach(clearPreference);
  } catch (error) {
    restore();
    if (marked) releaseMarker(id);
    throw error;
  }
  // A full store may only have room for the retirement marker after dropping the addresses.
  if (!marked && !setMarker(id, marker)) return;
  return (survives: boolean | undefined) => {
    try {
      if (survives === false) {
        setMarker(id, '1');
        keys.forEach(clearPreference);
        return;
      }
      if (localStorage.getItem(retiredKey(id)) !== marker) return;
      if (!survives) return;
      restore();
      releaseMarker(id);
    } catch {
      // Keep the original account error even if preferences cannot be restored.
    }
  };
};
