import { lazy, Suspense, type ComponentType } from 'react';

// Neither the public post menu nor the header should wait for messaging.
// If an optional download fails, leave the original public controls intact.
function optionalControl<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>) {
  const Control = lazy(() => load().catch(() => ({ default: () => null })));
  return function DeferredControl(props: Props) {
    return (
      <Suspense fallback={null}>
        <Control {...props} />
      </Suspense>
    );
  };
}

export const DmEntry = import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true' ? optionalControl(() => import('./dm-entry')) : null;
export const DmUnread = import.meta.env.VITE_EXPERIMENTAL_NATIVE_DMS === 'true' ? optionalControl(() => import('./dm-unread')) : null;
