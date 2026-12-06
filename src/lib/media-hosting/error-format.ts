import { getProviderLabel } from './providers';
import type { ProviderAttempt } from './types';

export type { ProviderAttempt } from './types';

type TranslateFn = (key: string) => string;

/** The failure in plain words with the raw error as detail, or the raw error when no plain reason is known. */
export function describeAttemptError(a: ProviderAttempt, t: TranslateFn): string {
  const error = a.error ?? 'unknown';
  return a.reasonKey ? `${t(a.reasonKey)} (${error})` : error;
}

/** Stage, elapsed time and matched selectors of each attempt, for the console rather than the alert. */
export function formatAttemptDiagnostics(attempts: ProviderAttempt[]): string {
  return attempts
    .map((a) => {
      const parts = [`${a.provider}: ${a.error ?? 'unknown'}`];
      if (a.stage) parts.push(`stage=${a.stage}`);
      if (a.elapsedMs != null) parts.push(`${a.elapsedMs}ms`);
      if (a.matchedSelectors?.length) parts.push(`tried=[${a.matchedSelectors.join(', ')}]`);
      return parts.join(', ');
    })
    .join('; ');
}

/** Formats the alert when every provider failed (random mode): one line per provider, in plain words where the failure is understood. */
export function formatAggregatedError(attempts: ProviderAttempt[], t: TranslateFn): string {
  const lines = attempts.map((a) => `- ${getProviderLabel(a.provider)}: ${describeAttemptError(a, t)}`);
  return `${t('upload_failed')}. ${t('upload_failed_all_providers')}:\n${lines.join('\n')}`;
}

/**
 * Formats error for preferred mode with actionable guidance.
 */
export function formatPreferredModeError(errorMessage: string, t: TranslateFn): string {
  return `${t('upload_failed')}: ${errorMessage}. ${t('upload_failed_preferred_guidance')}`;
}
