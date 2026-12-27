import type PKC from '@pkcprotocol/pkc-js';
import { inbox } from './report';

export type ReportClient = Pick<Awaited<ReturnType<typeof PKC>>, 'createSigner' | 'createComment'>;
export type Receipt = { status: 'pending' } | { status: 'accepted'; cid: string };
export type Check = { kind: 'text'; question: string } | { kind: 'spam'; url: string; session: string };
export const spamOrigin = 'https://spamblocker.bitsocial.net';

export function parseCheck(type: string, value: string): Check | undefined {
  if (type === 'text/plain' && value.trim() && value.length <= 4096) return { kind: 'text', question: value };
  const prefix = spamOrigin + '/api/v1/iframe/';
  if (type !== 'url/iframe' || value.length > 131072 || !value.startsWith(prefix) || location.origin === spamOrigin) return;
  const match = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/lazy#payload=([A-Za-z0-9_-]+)$/.exec(value.slice(prefix.length));
  if (match && match[2].length % 4 !== 1) return { kind: 'spam', url: value, session: match[1] };
}

// Use the configured transport, never the active poster's key or account history.
// The inbox uses an automatic format check and one interactive challenge.
export async function publishReport(
  pkc: ReportClient,
  report: { title: string; content: string },
  signal: AbortSignal,
  onCheck: (check: Check, answer: (value: string) => void) => void,
  onAwaitingReceipt?: (waiting: boolean) => void,
) {
  signal.throwIfAborted();
  const signer = await pkc.createSigner();
  signal.throwIfAborted();
  const post = await pkc.createComment({ ...report, communityPublicKey: inbox, signer });
  try {
    signal.throwIfAborted();
    return await new Promise<Receipt>((resolve, reject) => {
      let asked = false;
      const fail = () => reject(new Error('unconfirmed'));
      signal.addEventListener('abort', fail, { once: true });
      // PKC can discard a single invalid message and keep waiting for a verdict.
      post.on('error', () => {
        if (post.state !== 'publishing') fail();
      });
      post.on('challengeverification', (result) => {
        if (result.challengeSuccess === false) return reject(new Error('declined'));
        if (result.challengeSuccess !== true) return fail();
        if (post.pendingApproval) return resolve({ status: 'pending' });
        if (!post.cid) return fail();
        resolve({ status: 'accepted', cid: post.cid });
      });
      post.on('challenge', ({ challenges }) => {
        if (asked || signal.aborted) return fail();
        asked = true;
        // Even an unsupported challenge means the first request needs an answer.
        onAwaitingReceipt?.(false);
        const entries = Object.entries(challenges ?? {});
        if (entries.length !== 1) return fail();
        const [index, item] = entries[0];
        if (!/^(0|[1-9]\d*)$/.test(index) || typeof item.challenge !== 'string') return fail();
        const check = parseCheck(item.type, item.challenge);
        if (!check) return fail();
        let answered = false;
        onCheck(check, (value) => {
          if (answered || signal.aborted) return;
          answered = true;
          onAwaitingReceipt?.(true);
          // The automatic check can leave a gap in the indices.
          void post.publishChallengeAnswers({ challengeAnswers: { [index]: value } }).catch(fail);
        });
      });
      void post.publish().then(() => {
        if (!asked && !signal.aborted) onAwaitingReceipt?.(true);
      }, fail);
    });
  } finally {
    // This post is single use. Leave the user's shared PKC client running.
    void post.stop().catch(() => {});
  }
}
