import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getCommentGalleryMediaInfos, getGalleryItemFromUrl } from '../lib/utils/media-utils';
import usePublishPostStore from '../stores/use-publish-post-store';

/**
 * The post draft's gallery for the submit pages of both interfaces. `maxGalleryItems` is how many items the chosen
 * community takes (see getMaxPostGalleryItems).
 */
const usePostGalleryDraft = (maxGalleryItems: number) => {
  const { t } = useTranslation();
  const gallery = usePublishPostStore((state) => state.gallery);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  const mediaInfos = getCommentGalleryMediaInfos(gallery);
  const itemCount = gallery?.length ?? 0;
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState<string | undefined>();

  /** Adds a media URL to the gallery. Returns why it was not added, or undefined when it was. */
  const addUrl = (url: string): string | undefined => {
    const galleryItem = getGalleryItemFromUrl(url.trim());
    if (!galleryItem) return t('gallery_item_not_media_alert');
    const currentGallery = usePublishPostStore.getState().gallery ?? [];
    if (currentGallery.length >= maxGalleryItems) return t('gallery_limit_alert', { max: maxGalleryItems });
    setPublishPostStore({ gallery: [...currentGallery, galleryItem] });
  };

  const removeItem = (index: number) => setPublishPostStore({ gallery: (gallery ?? []).filter((_, itemIndex) => itemIndex !== index) });
  const changeUrl = (value: string) => {
    setUrl(value);
    setUrlError(undefined);
  };
  const addItem = () => {
    if (!url.trim()) return;
    const error = addUrl(url);
    setUrlError(error);
    if (!error) setUrl('');
  };

  return { mediaInfos, itemCount, canAddItems: itemCount < maxGalleryItems, url, urlError, changeUrl, addItem, removeItem };
};

export default usePostGalleryDraft;
