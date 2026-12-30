// Disabled in every normal build. Neither flag is an invitation or a credential.
export const NATIVE_DMS_ENABLED = import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true';

export const DM_MAILBOX_ORIGINS: string[] = NATIVE_DMS_ENABLED
  ? (import.meta.env.VITE_DM_MAILBOX_ORIGINS ?? '')
      .split(',')
      .map((url: string) => url.trim())
      .filter((value: string) => {
        try {
          const url = new URL(value);
          return value === url.origin && (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'));
        } catch {
          return false;
        }
      })
  : [];
