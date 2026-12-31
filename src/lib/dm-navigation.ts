import type { NavigateFunction } from 'react-router-dom';
import { NATIVE_DMS_ENABLED } from '../constants/native-dms';

type Owner = { id: string; author: string };
let active: Owner | undefined;
let recipient: (Owner & { peer: string }) | undefined;
let isBlocked: (peer: string) => boolean = () => true;
const listeners = new Set<() => void>();

// The opt-in runtime supplies this narrow view. A feed card never needs account keys or the chat client.
export const setDmOwner = (owner?: Owner, blocked: (peer: string) => boolean = () => true) => {
  if (owner?.id !== active?.id || owner?.author !== active?.author) recipient = undefined;
  active = owner;
  isBlocked = blocked;
  for (const listener of listeners) listener();
};

export const watchDmOwner = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const isDmPeerHidden = (peer: string) =>
  !NATIVE_DMS_ENABLED || !active || active.author === peer || !/^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(peer) || isBlocked(peer);

// Pass the verified address in memory only. Never include a correspondent in history, links or analytics.
export const beginDirectMessage = (peer: string, navigate: NavigateFunction) => {
  if (!active || isDmPeerHidden(peer)) return;
  recipient = { ...active, peer };
  void navigate('/inbox/messages');
};

export const takeDmRecipient = (owner?: Owner) => {
  const target = recipient;
  recipient = undefined;
  if (owner && target && target.id === owner.id && target.author === owner.author && !isDmPeerHidden(target.peer)) return target.peer;
};
