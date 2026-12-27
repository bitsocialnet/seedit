// Never hold raw error objects, messages, URLs or stacks for public reports.
// Only keep a short in-memory trail of fixed categories from this tab.
const recent: string[] = [];
const codes = new Set([
  'ERR_ALL_PUBSUB_PROVIDERS_THROW_ERRORS',
  'ERR_FAILED_TO_FETCH_COMMENT_IPFS_FROM_GATEWAYS',
  'ERR_FAILED_TO_FETCH_COMMENT_UPDATE_FROM_GATEWAYS',
  'ERR_FAILED_TO_FETCH_COMMUNITY_FROM_GATEWAYS',
]);

export const recordReportError = (source: 'app' | 'runtime' | 'promise', error: unknown) => {
  let kind = 'Error';
  try {
    const code = (error as { code?: unknown } | null)?.code;
    const name = error instanceof Error ? error.name : '';
    if (typeof code === 'string' && codes.has(code)) kind = code;
    else if (typeof name === 'string' && /^(Type|Range|Reference|Syntax|Network|Timeout|Abort|QuotaExceeded)Error$/.test(name)) kind = name;
  } catch {
    // An arbitrary rejection reason (including a Proxy) need not be readable.
  }
  recent.push(source + '/' + kind);
  if (recent.length > 6) recent.shift();
};

export const reportLog = () => recent.join(', ') || 'none';

if (typeof window !== 'undefined') {
  const onError = (event: ErrorEvent) => recordReportError('runtime', event.error);
  const onRejection = (event: PromiseRejectionEvent) => recordReportError('promise', event.reason);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  import.meta.hot?.dispose(() => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  });
}
