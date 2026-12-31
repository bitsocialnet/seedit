// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import translation from '../../../public/translations/en/default.json';
import { FORGE_IMAGES_API_ORIGIN, FORGE_IMAGES_MEDIA_ORIGIN, FORGE_IMAGES_TURNSTILE_SITEKEY } from '../../lib/media-hosting/forge-images-config';
import { postFormData } from '../../lib/media-hosting/upload-request';
import useBugReportDraftStore from '../../stores/use-bug-report-draft-store';
import BugReportItem, { BugReportProvider } from './bug-report-item';
import { publishReport, type Receipt } from './publish';
import { getDetails, inbox } from './report';

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => ({ pkc: {} }) }));
vi.mock('../../lib/media-hosting/turnstile', () => ({ getTurnstileToken: async () => 'test-token' }));
vi.mock('../../lib/media-hosting/upload-request', () => ({ postFormData: vi.fn() }));
vi.mock('./publish', () => ({ publishReport: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
}
if (!HTMLDialogElement.prototype.close) {
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
}

let app: HTMLDivElement;
let root: Root;
let i18n: ReturnType<typeof createInstance>;
const render = (layout: string) =>
  root.render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <BugReportProvider modern={layout === 'modern'}>
          <ul key={layout}>
            <BugReportItem />
          </ul>
        </BugReportProvider>
      </MemoryRouter>
    </I18nextProvider>,
  );

beforeEach(async () => {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:preview');
      static revokeObjectURL = vi.fn();
    },
  );
  i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation } } });
  app = document.createElement('div');
  app.id = 'root';
  document.body.append(app);
  root = createRoot(app);
  act(() => render('old'));
});

afterEach(() => {
  act(() => root.unmount());
  app.remove();
  useBugReportDraftStore.getState().clearDraft();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const open = async () => {
  await act(async () => {
    app.querySelector('button')!.click();
    await vi.dynamicImportSettled();
  });
  return document.querySelector('dialog')!;
};

const describeBug = (dialog: HTMLDialogElement, message: string) => {
  const field = dialog.querySelector('textarea')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, message);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const attach = (dialog: HTMLDialogElement) => {
  const input = dialog.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File(['image'], 'personal.png', { type: 'image/png' });
  act(() => {
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return file;
};

const closeIcon = (dialog: HTMLDialogElement) => dialog.querySelector<HTMLButtonElement>('button[aria-label="close"]')!.click();
const escape = (dialog: HTMLDialogElement) => dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
const send = async (dialog: HTMLDialogElement) => {
  await act(async () => {
    dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await vi.dynamicImportSettled();
  });
};

it.each(['old', 'modern'])('shows one field, the right diagnostics and a GitHub discussion link in %s', async (layout) => {
  act(() => render(layout));
  const dialog = await open();
  expect(dialog.open).toBe(true);
  expect(dialog.querySelectorAll('textarea,input:not([type=file],[type=checkbox])')).toHaveLength(1);
  expect(dialog.querySelector('details')?.open).toBe(false);
  expect(dialog.querySelector('details')?.textContent).toContain(layout === 'modern' ? 'Modern' : 'Classic');
  expect(dialog.querySelector('a[href="https://github.com/bitsocialnet/seedit/issues/new"]')?.textContent).toBe('GitHub');
  expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
  act(() => dialog.click());
  expect(dialog.open).toBe(true);
});

it.each(['old', 'modern'])('identifies the public destination and shares no diagnostics by default in %s', async (layout) => {
  vi.mocked(publishReport).mockResolvedValueOnce({ status: 'pending' });
  act(() => render(layout));
  const dialog = await open();
  expect(dialog.querySelector('a[href="/s/' + inbox + '"]')?.textContent).toBe('Bitsocial Bug Reports');
  expect(dialog.textContent).toContain(translation.bug_public);
  describeBug(dialog, 'Missing button');
  await send(dialog);
  expect(vi.mocked(publishReport).mock.calls[0][1].content).toBe('## What happened\nMissing button');
});

it('sends only the selected, previewed fields and lets a retry remove them', async () => {
  vi.mocked(publishReport).mockRejectedValueOnce(new Error('declined')).mockResolvedValueOnce({ status: 'pending' });
  const dialog = await open();
  const snapshot = getDetails('/', false);
  const controls = () => Array.from(dialog.querySelectorAll<HTMLInputElement>('details input[type=checkbox]'));
  expect(controls()).toHaveLength(Object.keys(snapshot).length);
  for (const [index, [name, value]] of Object.entries(snapshot).entries()) {
    const checkbox = controls()[index];
    expect(checkbox.labels?.[0].textContent).toContain(name);
    expect(checkbox.labels?.[0].textContent).toContain(value);
    expect(checkbox.checked).toBe(false);
    act(() => checkbox.click());
  }
  const omit = (name: string) =>
    controls()
      .find((input) => input.labels?.[0].textContent?.includes(name))!
      .click();
  act(() => omit('Error log'));
  describeBug(dialog, 'Missing button');
  await send(dialog);
  const content = vi.mocked(publishReport).mock.calls[0][1].content;
  expect(content).not.toContain('Error log');
  expect(content).toContain('Version: ' + snapshot.Version);
  expect(content).toContain('OS: ' + snapshot.OS);
  expect(controls().filter((input) => input.checked)).toHaveLength(Object.keys(snapshot).length - 1);
  act(() => omit('OS'));
  await send(dialog);
  expect(vi.mocked(publishReport).mock.calls[1][1].content).not.toMatch(/OS:|Error log/);
});

it('keeps unsent text without carrying consent to a new snapshot', async () => {
  let dialog = await open();
  describeBug(dialog, 'Missing button');
  act(() => dialog.querySelector<HTMLInputElement>('details input[type=checkbox]')!.click());
  act(() => closeIcon(dialog));
  dialog = await open();
  expect(dialog.querySelector('textarea')?.value).toBe('Missing button');
  expect(dialog.querySelector('details input:checked')).toBeNull();
});

it('retains the draft when a layout change unmounts the original trigger', async () => {
  const dialog = await open();
  describeBug(dialog, 'Keep this draft');
  act(() => render('modern'));
  expect(document.querySelector<HTMLTextAreaElement>('dialog textarea')?.value).toBe('Keep this draft');
});

it('keeps the message and original file across close, cancel and Escape', async () => {
  let dialog = await open();
  describeBug(dialog, 'Keep this draft');
  const file = attach(dialog);
  const cancel = (frame: HTMLDialogElement) =>
    Array.from(frame.querySelectorAll('button'))
      .find((button) => button.textContent === translation.cancel)!
      .click();
  for (const dismiss of [closeIcon, cancel, escape]) {
    act(() => {
      dismiss(dialog);
    });
    expect(dialog.isConnected).toBe(false);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    dialog = await open();
    expect(dialog.querySelector('textarea')?.value).toBe('Keep this draft');
    expect(dialog.querySelector('img')?.alt).toBe(file.name);
    expect(vi.mocked(URL.createObjectURL).mock.lastCall?.[0]).toBe(file);
  }
  expect(postFormData).not.toHaveBeenCalled();
});

it('keeps an unconfirmed delivery warning across reopen until a definitive response', async () => {
  vi.mocked(publishReport)
    .mockImplementationOnce(async (_pkc, _report, _signal, _ask, waiting) => {
      waiting?.(true);
      throw new Error('unconfirmed');
    })
    .mockRejectedValueOnce(new Error('declined'));
  let dialog = await open();
  describeBug(dialog, 'Keep this draft');
  await send(dialog);
  act(() => closeIcon(dialog));
  dialog = await open();
  expect(dialog.querySelector('[role=alert]')?.textContent).toContain(translation.bug_unconfirmed);
  await send(dialog);
  expect(dialog.querySelector('[role=alert]')?.textContent).toContain(translation.bug_declined);
  act(() => closeIcon(dialog));
  dialog = await open();
  expect(dialog.querySelector('[role=alert]')).toBeNull();
  expect(dialog.querySelector('textarea')?.value).toBe('Keep this draft');
});

it('can close while creating a signer without warning that the report may have been published', async () => {
  vi.mocked(publishReport).mockReturnValueOnce(new Promise<Receipt>(() => {}));
  const dialog = await open();
  describeBug(dialog, 'Preparing the report');
  await send(dialog);
  act(() => closeIcon(dialog));
  const reopened = await open();
  expect(reopened.querySelector('textarea')?.value).toBe('Preparing the report');
  expect(reopened.querySelector('[role=alert]')).toBeNull();
});

it('aborts on close and ignores a late receipt after the draft is reopened and edited', async () => {
  const delivery = Promise.withResolvers<Receipt>();
  vi.mocked(publishReport).mockImplementationOnce((_pkc, _report, _signal, _ask, waiting) => {
    waiting?.(true);
    return delivery.promise;
  });
  const dialog = await open();
  describeBug(dialog, 'First attempt');
  await send(dialog);
  act(() => closeIcon(dialog));
  expect(vi.mocked(publishReport).mock.calls[0][2].aborted).toBe(true);
  const reopened = await open();
  expect(reopened.querySelector('textarea')?.value).toBe('First attempt');
  expect(reopened.querySelector('[role=alert]')?.textContent).toContain(translation.bug_unconfirmed);
  describeBug(reopened, 'Edited after closing');
  await act(async () => delivery.resolve({ status: 'pending' }));
  expect(reopened.querySelector('textarea')?.value).toBe('Edited after closing');
});

it.each<Receipt>([{ status: 'accepted', cid: 'receipt' }, { status: 'pending' }])(
  'reuses the Forge upload after failure and clears the draft on $status',
  async (receipt) => {
    const url = FORGE_IMAGES_MEDIA_ORIGIN + '/test.png';
    vi.mocked(postFormData).mockResolvedValueOnce({ ok: true, status: 200, statusText: 'OK', json: async () => ({ url, status: 'live' }) });
    vi.mocked(publishReport).mockRejectedValueOnce(new Error('declined')).mockResolvedValueOnce(receipt);
    let dialog = await open();
    describeBug(dialog, 'Keep this draft');
    attach(dialog);
    await send(dialog);
    expect(dialog.querySelector('[role=alert]')).toBeTruthy();
    const [endpoint, body] = vi.mocked(postFormData).mock.calls[0];
    expect(endpoint).toBe(FORGE_IMAGES_API_ORIGIN + '/api/upload');
    expect(body.get('turnstile')).toBe('test-token');
    expect(body.get('turnstile_sitekey')).toBe(FORGE_IMAGES_TURNSTILE_SITEKEY);
    expect(body.get('file')).toMatchObject({ name: 'screenshot.png', type: 'image/png' });
    act(() => closeIcon(dialog));
    dialog = await open();
    await send(dialog);
    expect(postFormData).toHaveBeenCalledOnce();
    expect(publishReport).toHaveBeenCalledTimes(2);
    expect(vi.mocked(publishReport).mock.calls[1][1].content).toContain(url);
    expect(dialog.querySelector('[role=status]')?.textContent).toBe(receipt.status === 'accepted' ? translation.bug_sent : translation.bug_pending);
    act(() => closeIcon(dialog));
    dialog = await open();
    expect(dialog.querySelector('textarea')?.value).toBe('');
    expect(dialog.querySelector('img')).toBeNull();
  },
);

it('allows time for the community check and restarts the delivery timeout after answering', async () => {
  const dialog = await open();
  describeBug(dialog, 'Keep a slow challenge open');
  const answer = vi.fn();
  vi.mocked(publishReport).mockImplementationOnce(
    (_pkc, _report, signal, ask) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        ask({ kind: 'text', question: 'What is 1 + 1?' }, answer);
      }),
  );
  vi.useFakeTimers();
  try {
    await act(async () => {
      dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    });
    expect(dialog.textContent).toContain('What is 1 + 1?');
    act(() => {
      vi.advanceTimersByTime(220000);
    });
    expect(dialog.textContent).toContain('What is 1 + 1?');
    const input = dialog.querySelector<HTMLInputElement>('input[name=answer]')!;
    input.value = '2';
    act(() => input.form!.requestSubmit());
    expect(answer).toHaveBeenCalledWith('2');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(220000);
    });
    expect(dialog.querySelector('[role=alert]')).toBeTruthy();
    expect(dialog.querySelector('textarea')?.value).toBe('Keep a slow challenge open');
  } finally {
    vi.useRealTimers();
  }
});
