// @vitest-environment jsdom

import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import LazyMarkdown from './lazy-markdown';

const chunk = vi.hoisted(() => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release, requested: false };
});
vi.mock('./markdown', async () => {
  chunk.requested = true;
  await chunk.pending;
  return { default: ({ content }: { content: string }) => <strong>{content}</strong> };
});

it('finishes the first suspended render and renders later replies synchronously from the loaded chunk', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    root.render(<LazyMarkdown content='First' />);
    await vi.waitFor(() => expect(chunk.requested).toBe(true));
    expect(container.textContent).toBe('');
    chunk.release();
    await vi.waitFor(() => expect(container.textContent).toBe('First'));
    expect(errors.mock.calls.flat().map(String).join(' ')).not.toContain('called use() to suspend');
    flushSync(() => root.render(<LazyMarkdown key='second' content='Second' />));
    expect(container.textContent).toBe('Second');
  } finally {
    root.unmount();
    errors.mockRestore();
  }
});
