import { getCommunityAppearance, type SuggestedAppearance } from '../lib/utils/community-appearance';
import useContentOptionsStore from '../stores/use-content-options-store';

export const useCommunityAppearance = (suggested: SuggestedAppearance | undefined, nsfw: boolean) => {
  const mode = useContentOptionsStore((state) => {
    if (state.showCommunityAppearance !== true || !suggested) return 'off';
    return state.thumbnailDisplayOption === 'hide' || (nsfw && state.blurNsfwThumbnails) ? 'colors' : 'all';
  });
  return mode === 'off' ? undefined : getCommunityAppearance(suggested, mode === 'all');
};
