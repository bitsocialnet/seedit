import { useMemo } from 'react';
import { useStore } from 'zustand';
import { communityPreferences } from '../stores/community-preferences';
import { preferenceKey, readPreference, type CommunityPreference } from '../lib/utils/community-preferences';

const useCommunityPreference = (name: CommunityPreference, id?: string) => {
  const key = id && preferenceKey(name, id);
  const current = useStore(communityPreferences, (state) => (key ? state.get(key) : undefined));
  return useMemo(() => current ?? (id ? readPreference(name, id) : []), [name, id, current]);
};

export default useCommunityPreference;
