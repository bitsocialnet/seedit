import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import type { FlairData } from './flair';

/** Some rows have only the legacy primary flair. Others repeat it at the start of the list. */
export const getPostFlairs = (post?: Comment): FlairData[] => {
  if (!post?.flair && !post?.flairs?.length) return [];
  const visible = new Map<string, FlairData>();
  const now = Date.now() / 1000;
  for (const item of [post.flair, ...(Array.isArray(post.flairs) ? post.flairs : [])]) {
    if (typeof item?.text !== 'string' || !item.text.trim() || visible.has(item.text)) continue;
    if (item.expiresAt && item.expiresAt < now) continue;
    visible.set(item.text, item);
  }
  return [...visible.values()];
};
