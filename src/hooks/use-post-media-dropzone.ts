import { useEffect, useRef, useState } from 'react';
import { ErrorCode, useDropzone, type FileRejection } from 'react-dropzone';
import { Capacitor } from '@capacitor/core';
import { useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { getMediaFileKind, type AttachedMedia } from '../lib/media-hosting';
import { startPostingAnalytics } from '../lib/posting-analytics';
import { getGalleryItemFromUrl } from '../lib/utils/media-utils';
import usePublishPostStore from '../stores/use-publish-post-store';
import { getCommunityIdentifier } from './use-community-identifier';
import useForgeUploadAuthorizer from './use-forge-upload-authorizer';
import { useMediaUpload } from './use-media-upload';

const isAndroid = Capacitor.getPlatform() === 'android';

// By MIME type, or by extension when the OS reports none or a generic one, as the hosting providers decide it.
const isGalleryMedia = ({ mimeType, name }: AttachedMedia) => {
  const fileKind = getMediaFileKind(mimeType, name);
  return fileKind !== null && fileKind !== 'pdf';
};

/**
 * Drop or pick files for the post draft: each uploads to the media hosting provider set in the
 * preferences (Forge Images by default) and fills in the draft's link, then, when the community takes
 * `maxGalleryItems`, its gallery, in the order chosen. The draft's mediaUpload holds the post
 * until the uploads finish.
 */
const usePostMediaDropzone = (maxGalleryItems = 0) => {
  const setMediaWarning = usePublishPostStore((state) => state.setMediaWarning);
  const setPublishPostStore = usePublishPostStore((state) => state.setPublishPostStore);
  const setMediaUpload = usePublishPostStore((state) => state.setMediaUpload);
  const communityAddress = usePublishPostStore((state) => state.communityAddress);
  // Only a community chosen before the file is attached can exempt its author from Forge's connection restrictions.
  const authorizeForgeUpload = useForgeUploadAuthorizer(communityAddress);
  // The Android picker returns to the `upload` of the render that opened it. The community's record may have loaded
  // while it was open, so the upload reads the latest authorizer.
  const authorizeForgeUploadRef = useRef(authorizeForgeUpload);
  useEffect(() => {
    authorizeForgeUploadRef.current = authorizeForgeUpload;
  }, [authorizeForgeUpload]);
  // Likewise the gallery limit, which the community's record can change while a picker is open or a batch uploads. A
  // community chosen meanwhile reads as taking no gallery until its record loads, so the last known limit stands until then.
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress), onlyIfCached: true } : undefined);
  const isGalleryLimitKnown = Boolean(community?.updatedAt);
  const maxGalleryItemsRef = useRef(maxGalleryItems);
  useEffect(() => {
    if (isGalleryLimitKnown) maxGalleryItemsRef.current = maxGalleryItems;
  }, [isGalleryLimitKnown, maxGalleryItems]);
  const { uploadPhase: fileUploadPhase, fileKinds, accept, pickAndroidMedia, rejectMedia, uploadMedia } = useMediaUpload();
  // Files upload one at a time, so the form shows the upload between them too.
  const isUploadingMedia = usePublishPostStore((state) => state.mediaUpload !== undefined);
  const uploadPhase = fileUploadPhase ?? (isUploadingMedia ? 'uploading' : null);
  const [isChoosingFile, setIsChoosingFile] = useState(false);
  // The post waits for this form's upload, but not once the form is gone: the hook then drops the upload's link.
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setMediaUpload(undefined);
    };
  }, [setMediaUpload]);

  const hasLink = usePublishPostStore((state) => Boolean(state.link));
  const galleryLength = usePublishPostStore((state) => state.gallery?.length ?? 0);
  const freeGallerySlots = Math.max(maxGalleryItems - galleryLength, 0);
  const freeSlots = (hasLink ? 0 : 1) + freeGallerySlots;

  // The files that fit the draft, in order. The link takes any file the providers host; a gallery item
  // must be an image, video or audio file, which the community checks.
  const selectMedia = (medias: AttachedMedia[]): AttachedMedia[] => {
    const { link, gallery } = usePublishPostStore.getState();
    const maxItems = maxGalleryItemsRef.current;
    let isLinkFree = !link;
    let galleryRoom = Math.max(maxItems - (gallery?.length ?? 0), 0);
    const selected: AttachedMedia[] = [];
    let alertKey: string | undefined;
    for (const media of medias) {
      if (isLinkFree) {
        isLinkFree = false;
        selected.push(media);
      } else if (galleryRoom === 0) {
        alertKey = 'gallery_limit_alert';
      } else if (!isGalleryMedia(media)) {
        alertKey = alertKey || 'gallery_item_not_media_alert';
      } else {
        galleryRoom--;
        selected.push(media);
      }
    }
    // Without a gallery the post takes one file, as before galleries: the first one.
    setMediaWarning(alertKey && maxItems > 0 ? { key: alertKey, max: maxItems } : undefined);
    return selected;
  };

  // The uploaded files go in together, the first into an empty link and the rest into the gallery. Until then the
  // link stays empty, so the form that took the files stays shown and owns them.
  const addUploadedUrls = (urls: string[]) => {
    const { link, gallery } = usePublishPostStore.getState();
    const maxItems = maxGalleryItemsRef.current;
    let nextLink = link;
    const nextGallery = [...(gallery ?? [])];
    let alertKey: string | undefined;
    for (const url of urls) {
      const galleryItem = nextLink ? getGalleryItemFromUrl(url) : undefined;
      if (!nextLink) nextLink = url;
      // A limit the community lowered to 0 while the files uploaded takes no gallery at all.
      else if (nextGallery.length >= maxItems) alertKey = maxItems > 0 ? 'gallery_limit_alert' : 'gallery_not_allowed_alert';
      else if (!galleryItem) alertKey = alertKey || 'gallery_item_not_media_alert';
      else nextGallery.push(galleryItem);
    }
    setPublishPostStore({ link: nextLink, gallery: nextGallery });
    // Only files chosen for the gallery can be left out here, so the post always says why.
    if (alertKey) setMediaWarning({ key: alertKey, max: maxItems });
  };

  // A failed upload is a failed post attempt of its own: the post cannot carry the file, and the files after it are not sent.
  const upload = async (medias: AttachedMedia[]) => {
    // The Android picker can return after the form is gone: its link would be dropped, and nothing would clear the flag.
    if (!mountedRef.current || medias.length === 0) return;
    const { link, gallery } = usePublishPostStore.getState();
    // Files added to a draft that has media keep the gallery field, which owns them, shown until they finish.
    setMediaUpload(link || gallery ? 'gallery' : 'link');
    const urls: string[] = [];
    for (const media of medias) {
      const url = await uploadMedia(media, () => startPostingAnalytics({ kind: 'post' }).finish('post_upload_failed'), authorizeForgeUploadRef.current);
      // An unmounted form no longer owns the flag: the form shown again may have started another upload.
      if (!mountedRef.current) return;
      if (!url) break;
      urls.push(url);
    }
    if (urls.length > 0) addUploadedUrls(urls);
    setMediaUpload(undefined);
  };

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (acceptedFiles: File[], fileRejections: FileRejection[]) => {
      // A single-file drop of several files rejects them all as too many; the first supported one still uploads.
      const files =
        acceptedFiles.length > 0
          ? acceptedFiles
          : fileRejections.filter(({ errors }) => errors.every((error) => error.code === ErrorCode.TooManyFiles)).map(({ file }) => file);
      if (files.length > 0) {
        // A drop that takes several files says which of them no enabled provider hosts, rather than post without it. A
        // single-slot drop keeps one file anyway, so it stays silent: react-dropzone accepts its one supported file then.
        const unsupported = freeSlots > 1 && acceptedFiles.length > 0 ? fileRejections[0]?.file : undefined;
        if (unsupported) rejectMedia({ kind: 'file', file: unsupported, name: unsupported.name, mimeType: unsupported.type });
        void upload(selectMedia(files.map((file) => ({ kind: 'file', file, name: file.name, mimeType: file.type }))));
        return;
      }
      // A format no enabled provider takes: say so rather than ignore the drop.
      const rejected = fileRejections[0]?.file;
      if (rejected) rejectMedia({ kind: 'file', file: rejected, name: rejected.name, mimeType: rejected.type });
    },
    noClick: true,
    multiple: freeSlots > 1,
    disabled: uploadPhase !== null,
    // Only the formats the enabled providers host.
    accept,
  });

  const chooseFile = async () => {
    if (uploadPhase || isChoosingFile) return;
    if (!isAndroid) {
      open();
      return;
    }
    // The native picker keeps the file native-side, so a video never crosses the bridge as base64.
    setIsChoosingFile(true);
    const media = await pickAndroidMedia();
    // A previous form's picker must not clear a warning on the current draft.
    if (!mountedRef.current) return;
    setIsChoosingFile(false);
    if (media) await upload(selectMedia([media]));
  };

  // fileKinds is empty when uploads are turned off in the preferences. freeSlots is how many more files the draft takes.
  return { fileKinds, uploadPhase, freeSlots, getRootProps, getInputProps, isDragActive, chooseFile };
};

export default usePostMediaDropzone;
