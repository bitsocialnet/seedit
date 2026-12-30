// @vitest-environment jsdom

import { recordReportError, reportLog } from '../../lib/bug-report';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { getDetails, makeReport, inbox } from './report';
import { parseCheck, publishReport, type ReportClient } from './publish';
import { uploadScreenshots, validScreenshots } from './screenshots';
import { uploadToForge } from '../../lib/media-hosting';

vi.mock('../../lib/media-hosting', () => ({ uploadToForge: vi.fn(), stripMediaMetadata: async (file: File) => file }));

describe('public report', () => {
  it('derives a single-line community title while preserving the original description and including only the displayed diagnostics', () => {
    const details = getDetails('/s/private-name/comments/private-hash?token=forbidden', true);
    const report = makeReport('Image missing\nAfter refresh', details, ['https://forgeimg.net/image.png'])!;
    expect(details.Interface).toBe('Modern');
    expect(report.title).toBe('[seedit] Image missing After refresh');
    expect(report.content).toMatch(/^## What happened\nImage missing\nAfter refresh/);
    expect(report.content).toContain('Page: Post');
    for (const [k, v] of Object.entries(details)) expect(report.content).toContain(k + ': ' + v);
    expect(report.content).not.toMatch(/private|forbidden/);
    expect(report.content).toContain('https://forgeimg.net/image.png');
    expect(makeReport('あ', details)?.title).toMatch(/^\[seedit\] .{3,100}$/);
    expect(makeReport('a'.repeat(99) + '😀', details)?.title).toBe('[seedit] ' + 'a'.repeat(99));
  });

  it('reports the page type after the home redirect, without the sort or search term', () => {
    expect(getDetails('/hot', false).Page).toBe('Home');
    expect(getDetails('/top/1m', true).Page).toBe('Home');
    expect(getDetails('/search', true).Page).toBe('Search');
    expect(getDetails('/s/example/submit', false).Page).toBe('Submit');
  });

  it('keeps private inbox routes and mailbox diagnostics out of public reports', () => {
    recordReportError('promise', new Error('recipient-identifier: private draft'));
    for (const route of ['/inbox/messages', '/inbox/requests']) {
      const details = getDetails(route, true);
      expect(details.Page).toBe('Inbox');
      expect(makeReport('Unexpected failure', details)?.content).not.toMatch(/messages|requests|recipient-identifier|private draft/);
    }
  });

  it('rejects credentials and control characters before attachment upload', () => {
    for (const text of [
      '  ',
      'example password=private',
      'Key import failed: ' + 'A'.repeat(43),
      'A'.repeat(43) + '=',
      'Bearer xxxxx',
      'text\u202e',
      'seed phrase: one two',
    ])
      expect(makeReport(text, getDetails('/', false))).toBeUndefined();
  });

  it('only keeps the last six error categories, never an exception message, stack, arbitrary name or unknown code', () => {
    recordReportError('app', new RangeError('old'));
    recordReportError('promise', new TypeError('secret'));
    for (let i = 0; i < 8; i++) recordReportError('app', new Error('secret'));
    recordReportError('runtime', new SyntaxError('secret'));
    recordReportError('promise', new RangeError('secret'));
    recordReportError('app', { code: 'ERR_FAILED_TO_FETCH_COMMUNITY_FROM_GATEWAYS', message: 'secret' });
    recordReportError('runtime', Object.assign(new Error('secret'), { name: 'secret', code: 'secret' }));
    expect(reportLog()).toBe('promise/TypeError, app/Error, runtime/SyntaxError, promise/RangeError, app/ERR_FAILED_TO_FETCH_COMMUNITY_FROM_GATEWAYS, runtime/Error');
  });

  it('validates screenshot limits, replaces filenames and reuses uploads after a rejected challenge', async () => {
    const file = new File(['image'], 'personal.png', { type: 'image/png' });
    expect(validScreenshots([new File(['x'], 'x.txt', { type: 'text/plain' })])).toBe(false);
    expect(validScreenshots(Array(5).fill(file))).toBe(false);
    const signal = new AbortController().signal;
    vi.mocked(uploadToForge).mockResolvedValue({ url: 'https://forgeimg.net/file.png', awaitingReview: true });
    for (let i = 0; i < 2; i++) expect(await uploadScreenshots([file], signal)).toEqual(['https://forgeimg.net/file.png']);
    expect(uploadToForge).toHaveBeenCalledOnce();
    expect(vi.mocked(uploadToForge).mock.calls[0][1]).toMatchObject({ signal, pendingServeWaitMs: 0 });
    expect(vi.mocked(uploadToForge).mock.calls[0][0].name).toBe('screenshot.png');
  });
});

describe('community publication', () => {
  const report = { title: '[seedit] Loading failed', content: '## What happened\nLoading failed' };
  const setup = () => {
    const post = Object.assign(new EventEmitter(), {
      state: 'publishing',
      cid: 'receipt',
      publish: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      publishChallengeAnswers: vi.fn(async () => {}),
    });
    const createComment = vi.fn(async () => post);
    const pkc = { createSigner: async () => ({ address: 'fresh' }), createComment } as unknown as ReportClient;
    return { pkc, post, createComment };
  };
  it('uses a fresh signer, respects sparse challenge indices, and waits for verification', async () => {
    const { pkc, post, createComment } = setup();
    post.publish.mockImplementation(async () => {
      post.emit('error', new Error('discarded message'));
      post.emit('challenge', { challenges: { 1: { type: 'text/plain', challenge: 'Question' } } });
    });
    post.publishChallengeAnswers.mockImplementation(async () => {
      post.emit('challengeverification', { challengeSuccess: true });
    });
    const result = await publishReport(pkc, report, new AbortController().signal, (_, answer) => {
      answer('2');
      answer('again');
    });
    expect(createComment).toHaveBeenCalledWith({ ...report, communityPublicKey: inbox, signer: { address: 'fresh' } });
    expect(post.publishChallengeAnswers).toHaveBeenCalledOnce();
    expect(post.publishChallengeAnswers).toHaveBeenCalledWith({ challengeAnswers: { 1: '2' } });
    expect(result).toEqual({ status: 'accepted', cid: 'receipt' });
    expect(post.stop).toHaveBeenCalledOnce();
  });
  it('does not send a late answer after closing', async () => {
    const { pkc, post } = setup();
    const controller = new AbortController();
    post.publish.mockImplementation(async () => {
      post.emit('challenge', { challenges: { 0: { type: 'text/plain', challenge: 'Question' } } });
    });
    await expect(
      publishReport(pkc, report, controller.signal, (_, answer) => {
        controller.abort();
        answer('late');
      }),
    ).rejects.toThrow();
    expect(post.publishChallengeAnswers).not.toHaveBeenCalled();
    expect(post.stop).toHaveBeenCalledOnce();
  });
  it('restricts hosted checks to the configured SpamBlocker origin and session format', () => {
    const url = 'https://spamblocker.bitsocial.net/api/v1/iframe/12345678-1111-4abc-9999-0123456789ab/lazy#payload=YWJj';
    expect(parseCheck('url/iframe', url)?.kind).toBe('spam');
    expect(parseCheck('url/iframe', url.replace('.net/', '.net.example/'))).toBeUndefined();
    expect(parseCheck('url/iframe', url.replace('/lazy', '/other'))).toBeUndefined();
  });
});
