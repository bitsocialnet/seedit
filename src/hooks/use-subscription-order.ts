import { useEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { useStore } from 'zustand';
import { readOrder } from '../lib/utils/subscription-order';
import { saveOrder, subscriptionOrders } from '../stores/subscription-order';

const getOrder = (addresses: string[], saved: string[]) => {
  const live = new Set(addresses);
  const retained = [...new Set(saved)].filter((address) => live.has(address));
  for (const address of retained) live.delete(address);
  return [...live].reverse().concat(retained);
};

export type ReorderLink = (address: string) => HTMLAttributes<HTMLAnchorElement> & { 'data-drop-target'?: boolean };

const useSubscriptionOrder = (axis: 'horizontal' | 'vertical') => {
  const account = useAccount();
  const id = account?.id;
  const addresses: string[] | undefined = account?.subscriptions;
  const current = useStore(subscriptionOrders, (state) => (id ? state.get(id) : undefined));
  const saved = useMemo(() => current ?? (id ? readOrder(id) : []), [id, current]);
  const subscriptions = useMemo(() => getOrder(addresses ?? [], saved), [addresses, saved]);

  // Forget removals in local storage so a rejoined community appears first.
  useEffect(() => {
    if (!id || !addresses || !saved.length) return;
    const live = new Set(addresses);
    if (saved.some((address) => !live.has(address)))
      saveOrder(
        id,
        saved.filter((address) => live.has(address)),
      );
  }, [addresses, saved, id]);

  const dragged = useRef<{ id: string; address: string } | null>(null);
  const [over, setOver] = useState<string>();
  const reset = () => {
    dragged.current = null;
    setOver(undefined);
  };
  const move = (from: string, to: string) => {
    if (!id || from === to) return;
    const source = subscriptions.indexOf(from);
    const target = subscriptions.indexOf(to);
    if (source < 0 || target < 0) return;
    const next = [...subscriptions];
    next.splice(source, 1);
    next.splice(target, 0, from);
    saveOrder(id, next);
  };
  const [previous, next] = axis === 'horizontal' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const reorder: ReorderLink = (address) =>
    !id
      ? {}
      : {
          draggable: true,
          'aria-keyshortcuts': 'Alt+Shift+' + previous + ' Alt+Shift+' + next,
          'data-drop-target': over === address || undefined,
          onDragStart: (event) => {
            dragged.current = { id, address };
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-seedit-subscription', 'move');
          },
          onDragOver: (event) => {
            if (!dragged.current || dragged.current.id !== id) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setOver(dragged.current.address === address ? undefined : address);
          },
          onDragEnd: reset,
          onDragLeave: () => setOver(undefined),
          onDrop: (event) => {
            if (!dragged.current || dragged.current.id !== id) return;
            event.preventDefault();
            move(dragged.current.address, address);
            reset();
          },
          onKeyDown: (event) => {
            if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || (event.key !== previous && event.key !== next)) return;
            event.preventDefault();
            const link = event.currentTarget;
            const backwards = axis === 'horizontal' && getComputedStyle(link).direction === 'rtl';
            const step = event.key === previous ? -1 : 1;
            const target = subscriptions[subscriptions.indexOf(address) + (backwards ? -step : step)];
            if (!target) return;
            move(address, target);
            requestAnimationFrame(() => {
              link.focus({ preventScroll: true });
              link.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            });
          },
        };
  return { subscriptions, reorder };
};

export default useSubscriptionOrder;
