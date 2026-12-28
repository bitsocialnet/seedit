import { useMemo } from 'react';
import { type Comment, useComment, useValidateComment } from '@bitsocial/bitsocial-react-hooks';
import { getReplyContext } from '../lib/utils/cid-utils';

const useReplyContext = (reply: Comment, post: Comment | undefined, depth: number) => {
  const { root, path } = useMemo(() => getReplyContext(reply, post, depth), [reply, post, depth]);
  // The displayed sort may omit a step in the branch. Only supplement it from validated pages.
  const { state } = useValidateComment({ comment: path.size ? post : undefined, validateReplies: true });
  const ready = path.size > 0 && state === 'succeeded';
  const current = useComment({ commentCid: ready ? root.cid : undefined });
  if (!ready) return { root: reply, path: undefined };
  return { root: current?.cid === root.cid && current.timestamp ? current : root, path };
};

export default useReplyContext;
