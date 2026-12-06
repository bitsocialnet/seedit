import { describe, expect, it } from 'vitest';
import { describeAttemptError, formatAggregatedError, formatAttemptDiagnostics } from './error-format';

const t = (key: string) => `[${key}]`;

describe('describeAttemptError', () => {
  it('explains a known failure and keeps the raw error as detail', () => {
    expect(
      describeAttemptError({ provider: 'forge', success: false, error: 'Turnstile check failed: Turnstile error 110200', reasonKey: 'forge_check_site_not_allowed' }, t),
    ).toBe('[forge_check_site_not_allowed] (Turnstile check failed: Turnstile error 110200)');
  });

  it('falls back to the raw error', () => {
    expect(describeAttemptError({ provider: 'catbox', success: false, error: 'timeout' }, t)).toBe('timeout');
  });
});

describe('formatAggregatedError', () => {
  it('lists each provider by name on its own line', () => {
    expect(
      formatAggregatedError(
        [
          { provider: 'forge', success: false, error: 'Turnstile check failed: Turnstile script failed to load', reasonKey: 'forge_check_blocked' },
          { provider: 'catbox', success: false, error: 'timeout', stage: 'timeout', elapsedMs: 5000 },
        ],
        t,
      ),
    ).toBe(
      '[upload_failed]. [upload_failed_all_providers]:\n- Forge Images: [forge_check_blocked] (Turnstile check failed: Turnstile script failed to load)\n- Catbox: timeout',
    );
  });
});

describe('formatAttemptDiagnostics', () => {
  it('keeps stage, timing and selectors for the console', () => {
    expect(
      formatAttemptDiagnostics([{ provider: 'imgur', success: false, error: 'no file input', stage: 'file_input', elapsedMs: 2200, matchedSelectors: ['#file'] }]),
    ).toBe('imgur: no file input, stage=file_input, 2200ms, tried=[#file]');
  });
});
