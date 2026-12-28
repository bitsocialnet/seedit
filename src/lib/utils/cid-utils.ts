import type { Comment } from '@bitsocial/bitsocial-react-hooks';

const loadedReplies = (parent: Comment): Comment[] =>
  Object.values<{ comments?: Comment[] }>(parent.replies?.pages ?? {}).flatMap((page) => (Array.isArray(page?.comments) ? page.comments : []));

/** Only walk pages already present in the thread. A public context value must never schedule a chain of fetches. */
export const findContextParentCid = (replyCid: string | undefined, post: Comment | undefined, depth: number): string | undefined => {
  if (!replyCid || !post || !(depth > 0)) return;

  const parents = new Map<string, string>();
  const pending = [post];
  const visited = new Set<Comment>();
  while (pending.length) {
    const current = pending.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const child of loadedReplies(current)) {
      if (!child?.cid) continue;
      parents.set(child.cid, child.parentCid || current.cid);
      pending.push(child);
    }
  }

  let ancestor = replyCid;
  const path = new Set([replyCid]);
  while (path.size <= depth) {
    const parent = parents.get(ancestor);
    if (!parent || parent === post.cid || !parents.has(parent) || path.has(parent)) break;
    path.add(parent);
    ancestor = parent;
  }
  return ancestor === replyCid ? undefined : ancestor;
};
