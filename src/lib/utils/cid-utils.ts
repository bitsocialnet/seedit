import type { Comment } from '@bitsocial/bitsocial-react-hooks';

const loadedReplies = (parent: Comment): Comment[] =>
  Object.values<{ comments?: Comment[] }>(parent.replies?.pages ?? {}).flatMap((page) => (Array.isArray(page?.comments) ? page.comments : []));

/** Build only the permalink's branch from loaded pages. No parent fetches or work proportional to an unchecked URL value. */
export const getReplyContext = (reply: Comment, post: Comment | undefined, depth: number) => {
  const path = new Map<string, Comment>();
  if (!reply?.cid || !post || !(depth > 0)) return { root: reply, path };

  const parents = new Map<string, Comment>();
  const pending = [post];
  const visited = new Set<Comment>();
  while (pending.length) {
    const current = pending.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const child of loadedReplies(current)) {
      if (!child?.cid || child.cid === current.cid || (child.parentCid && current.cid && child.parentCid !== current.cid)) continue;
      parents.set(child.cid, current);
      pending.push(child);
    }
  }

  let root = reply;
  while (path.size < depth) {
    const parent = parents.get(root.cid);
    if (!parent?.cid || parent === post || parent.cid === post.cid || parent.cid === reply.cid || path.has(parent.cid)) break;
    if (root.parentCid && parent.cid !== root.parentCid) break;
    path.set(parent.cid, root);
    root = parent;
  }
  return { root, path };
};

/** Another loaded sort can supply a missing step. Keep a fresher displayed copy when available. */
export const includeContextChild = (replies: Comment[], child: Comment | undefined) =>
  child && !replies.some((reply) => reply.cid === child.cid) ? [child, ...replies] : replies;
