import { Children, Fragment, forwardRef, isValidElement, useState, type ReactNode } from 'react';
import { Virtuoso, type ListProps } from 'react-virtuoso';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';

const INLINE_LIMIT = 40;
// The account index shifts when an earlier attempt is abandoned. Publishing ends
// the attempt, and only the CID-backed branch can open a reply or edit form.
const keyForReply = (index: number, reply: Comment) => {
  if (reply.cid) return reply.cid;
  if (reply.publishAttemptId) return `attempt-${reply.accountId ?? ''}-${reply.publishAttemptId}`;
  return reply.index !== undefined ? `pending-${reply.accountId ?? ''}-${reply.index}` : `pending-position-${index}`;
};

type Props = { replies: Comment[]; children: (reply: Comment) => ReactNode };
type RetainedRows = ReadonlyMap<string, ReactNode>;

// A root can contain an entire nested conversation, including in-progress edits and uploads.
// Virtuoso's items are keyed divs. Preserve the same type and key for interacted branches
// that leave the window. Hidden rows have no measurement index or keyboard stops.
const ReplyList = forwardRef<HTMLDivElement, ListProps & { context: RetainedRows }>(({ children, context, ...props }, ref) => {
  const rows: ReactNode[] = [];
  const offscreen = new Map(context);
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.key !== null) offscreen.delete(String(child.key));
    rows.push(child);
  });
  for (const [key, content] of offscreen)
    rows.push(
      <div key={key} hidden>
        {content}
      </div>,
    );
  return (
    <div ref={ref} {...props}>
      {rows}
    </div>
  );
});

const components = { List: ReplyList };

const ThreadReplies = ({ replies, children }: Props) => {
  // Don't swap the tree out from under an open composer when more replies arrive.
  const [retained, setRetained] = useState<'inline' | ReadonlySet<string>>();
  if (retained === 'inline' || (!retained && replies.length <= INLINE_LIMIT)) {
    const stayInline = () => setRetained('inline');
    return (
      <div onFocusCapture={stayInline} onKeyDownCapture={stayInline} onClickCapture={stayInline}>
        {replies.map((reply, index) => (
          <Fragment key={keyForReply(index, reply)}>{children(reply)}</Fragment>
        ))}
      </div>
    );
  }

  const render = (index: number, reply: Comment) => {
    const key = keyForReply(index, reply);
    const retain = () =>
      setRetained((active) => {
        if (active === 'inline' || active?.has(key)) return active;
        return new Set(active).add(key);
      });
    return (
      <div style={{ display: 'flow-root' }} onFocusCapture={retain} onKeyDownCapture={retain} onClickCapture={retain}>
        {children(reply)}
      </div>
    );
  };

  // Resolve saved identities when data changes, outside Virtuoso's scroll updates.
  const retainedRows = new Map<string, ReactNode>();
  if (retained) {
    replies.forEach((reply, index) => {
      const key = keyForReply(index, reply);
      if (retained.has(key)) retainedRows.set(key, render(index, reply));
    });
  }

  return (
    <Virtuoso<Comment, RetainedRows>
      useWindowScroll
      data={replies}
      context={retainedRows}
      components={components}
      computeItemKey={keyForReply}
      defaultItemHeight={128}
      initialItemCount={10}
      increaseViewportBy={{ top: 500, bottom: 900 }}
      itemContent={render}
    />
  );
};

export default ThreadReplies;
