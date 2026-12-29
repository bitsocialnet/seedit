import { Children, forwardRef, isValidElement, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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

type BranchProps = { offscreen: boolean; retain: () => void; children: ReactNode };

const ReplyBranch = ({ offscreen, retain, children }: BranchProps) => {
  const editor = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);

  // Hiding a retained row blurs its editor. Restore only if scrolling was the
  // last interaction. Never move the viewport or take focus from another field.
  useLayoutEffect(() => {
    const field = editor.current;
    if (!field) return;
    if (!offscreen) {
      if (document.activeElement === document.body && field.isConnected) field.focus({ preventScroll: true });
      return;
    }

    const controller = new AbortController();
    const cancel = () => {
      editor.current = null;
      controller.abort();
    };
    for (const event of ['focusin', 'pointerdown', 'keydown']) {
      document.addEventListener(event, cancel, { capture: true, signal: controller.signal });
    }
    return () => controller.abort();
  }, [offscreen]);

  return (
    <div
      style={{ display: 'flow-root' }}
      onFocusCapture={({ target }) => {
        editor.current = target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement ? target : null;
        retain();
      }}
      onBlurCapture={({ currentTarget }) => {
        if (!currentTarget.parentElement?.hidden) editor.current = null;
      }}
      onKeyDownCapture={retain}
      onClickCapture={retain}
    >
      {children}
    </div>
  );
};

const ThreadReplies = ({ replies, children }: Props) => {
  // Keep the same keyed list when a short thread grows, so collapsing a branch
  // or editing a reply survives crossing the windowing threshold.
  const [retained, setRetained] = useState<ReadonlySet<string>>(() => new Set());
  const short = replies.length <= INLINE_LIMIT;

  const render = (index: number, reply: Comment, offscreen: boolean) => {
    const key = keyForReply(index, reply);
    const retain = () =>
      setRetained((active) => {
        if (active.has(key)) return active;
        return new Set(active).add(key);
      });
    return (
      <ReplyBranch retain={retain} offscreen={offscreen}>
        {children(reply)}
      </ReplyBranch>
    );
  };

  // Resolve saved identities when data changes, outside Virtuoso's scroll updates.
  const retainedRows = new Map<string, ReactNode>();
  if (retained.size) {
    replies.forEach((reply, index) => {
      const key = keyForReply(index, reply);
      if (retained.has(key)) retainedRows.set(key, render(index, reply, true));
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
      initialItemCount={short ? replies.length : 10}
      minOverscanItemCount={short ? INLINE_LIMIT : 0}
      increaseViewportBy={{ top: 500, bottom: 900 }}
      itemContent={(index, reply) => render(index, reply, false)}
    />
  );
};

export default ThreadReplies;
