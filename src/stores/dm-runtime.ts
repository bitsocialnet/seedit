import useDmStore, { initialDmState as initial } from './use-dm-store';
import { DM_MAILBOX_ORIGINS, NATIVE_DMS_ENABLED } from '../constants/native-dms';
import { createDmIdentity, isDmBlocked, isSelectedDmAccount, readDmIdentity, watchDmIdentity } from '../lib/dm-identity';
import { canBlockDm, visibleDmData, dmError, dmLimit, dmReadState, dmSize, dmThreads, type DmOwner, type DmTab } from '../lib/dm-inbox';
import { dmErasurePrefix, dmGenerationKey, dmMarker } from '../lib/dm-storage-keys';
import { isDmPeerHidden, setDmOwner, takeDmRecipient } from '../lib/dm-navigation';
import { hasDmVault, loadDmSdk } from '../lib/dm-sdk';
import { invalidateDmSession } from '../lib/dm-session';
import type { DmClient, DmDecision, DmSnapshot } from '../lib/dm-types';
import { resumeAfterFailedDeletion, retiredKey } from '../lib/utils/community-preferences';
import { accountAvailableForRecovery } from '../lib/utils/starter-account-persistence';

const { getState: get, setState: set } = useDmStore;
const requestKeyCount = 8;

type Session = {
  owner: DmOwner;
  generation: string | null;
  published: string | null;
  identity: ReturnType<typeof createDmIdentity>;
  discovery?: symbol;
  client?: DmClient;
  sync?: { interrupted: boolean };
  again?: boolean;
  force?: boolean;
};

let active: Session | undefined;
// A suspended tab can still be the one where the user logs out.
let selectedOwner: DmOwner | undefined;
let tab: DmTab | undefined;
let entry: string | undefined;
// The account store lives in one tab. A switch in a sibling must also
// invalidate an in-flight M1 operation before the next storage event arrives.
let suspended: { owner: DmOwner; deletion?: Pick<Session, 'generation' | 'published'> } | undefined;
const suspend = (session: Session, phase: 'no-account' | 'unsupported' = 'no-account', deleting = false) => {
  if (active !== session) return;
  const { owner, generation, published } = session;
  suspended = { owner, deletion: deleting ? { generation, published } : undefined };
  active = undefined;
  setDmOwner();
  set({ ...initial(), phase }, true);
};
const canResume = ({ generation }: Session) => generation?.startsWith('setup/') || generation?.startsWith('open/');
const current = (session: Session, reconnecting = false): boolean => {
  if (active !== session || session.identity.currentAuthor() !== session.owner.author) return false;
  try {
    const retired = localStorage.getItem(retiredKey(session.owner.id));
    const erasing = localStorage.getItem(dmErasurePrefix + session.owner.author);
    if (retired || erasing) {
      const reversible = retired !== '1' && (!erasing || erasing === session.owner.id);
      suspend(session, retired ? 'no-account' : 'unsupported', reversible);
      if (reversible && !erasing) recheckDeletion();
      return false;
    }
    const generation = localStorage.getItem(dmGenerationKey(session.owner));
    // Even an unenrolled account can have a bare UUID after a switch.
    // Follow a sibling's first setup only before this tab has its own device or session.
    if (!canResume(session) && !session.published && !get().data && generation?.startsWith('setup/')) session.generation = generation;
    const marker = localStorage.getItem(dmMarker(session.owner));
    if (generation === session.generation) {
      if (marker === session.published || (reconnecting && marker)) return true;
      // A refresh can see a new installation before its storage event.
      // Retire this client and reload the current marker, never the queued value.
      if (marker) {
        changeAccount({ published: marker });
        return false;
      }
    }
  } catch {
    // A session that lost access to its generation must not continue.
  }
  suspend(session);
  return false;
};
const expired = (data: DmSnapshot) => data.route.expires <= Math.floor(Date.now() / 1000);

const updateReads = (session: Session, data: DmSnapshot) => {
  if (!current(session)) return;
  const { peer, phase } = get();
  const visible = tab && phase === 'active' && !document.hidden ? peer : undefined;
  const { unread, failed } = dmReadState(session.owner, data, visible);
  const threads = dmThreads(data, unread).filter((thread) => !isDmBlocked(thread.peer));
  set(failed ? { threads, error: 'dm_save_failed' } : { threads });
};

const show = (session: Session, data: DmSnapshot) => {
  if (!current(session)) return;
  const { route, contacts } = data;
  if (route.author !== session.owner.author || !DM_MAILBOX_ORIGINS.includes(route.origin)) {
    set({ ...initial(), owner: session.owner, phase: 'unsupported' }, true);
    return;
  }
  const published = localStorage.getItem(dmMarker(session.owner)) === route.signature;
  const phase = expired(data) ? 'inactive' : !published ? 'publish' : route.enabled ? 'active' : 'inactive';
  const unavailable = new Set(
    contacts.filter((item) => item.phase === 'ignored' || item.phase === 'blocked' || item.decision === 'block' || item.decision === 'ignore').map((item) => item.peer),
  );
  setDmOwner(session.owner, (peer) => unavailable.has(peer) || isDmBlocked(peer));
  const { peer, drafts, data: previous } = get();
  const next = visibleDmData(data);
  const rotated = previous && previous.route.signature !== route.signature;
  const keptDrafts = rotated ? {} : Object.fromEntries(Object.entries(drafts).filter(([recipient]) => !isDmPeerHidden(recipient)));
  set({ phase, data: next, drafts: keptDrafts, peer: !rotated && peer && !isDmPeerHidden(peer) ? peer : undefined });
  updateReads(session, next);
};

const readDevice = async (session: Session) => {
  if (!session.client || !current(session)) return;
  try {
    show(session, await session.client.status());
  } catch (error) {
    if (!current(session)) return;
    if (dmError(error) === 'no-device') {
      localStorage.removeItem(dmMarker(session.owner));
      session.published = null;
      setDmOwner(session.owner, isDmBlocked);
      // Keep the initiating post's target only on first setup. A device
      // that disappeared while in use must leave no conversation behind.
      const peer = get().data ? undefined : get().peer;
      set({ ...initial(), owner: session.owner, phase: 'setup', peer, error: get().error }, true);
    } else {
      set({ ...initial(), owner: session.owner, phase: 'unsupported' }, true);
    }
  }
};

// M1 serializes persisted operations across tabs. Coalesce UI refreshes so a slow
// pull cannot build up a queue of ticks or drop a send/reconnect behind it.
export const syncDms = async (force = false) => {
  const session = active;
  if (!session?.client || !current(session) || get().phase !== 'active') return;
  if (session.sync) {
    session.again = true;
    session.force ||= force;
    return;
  }
  // WebKit can reject a newly signed request before pagehide. Only listen
  // during a sync, and let a cancelled navigation keep its account and drafts.
  const check = { interrupted: false };
  session.sync = check;
  const interrupt = () => {
    check.interrupted = true;
  };
  window.addEventListener('beforeunload', interrupt);
  set({ syncing: true });
  try {
    const data = await session.client.status();
    if (check.interrupted || !current(session)) return;
    show(session, data);
    if (get().phase !== 'active' || !navigator.onLine) return;
    // A lost response to an explicit decision is idempotently retried. Never
    // release outgoing mail while a contact's pending block is unresolved.
    for (const { peer, decision } of data.contacts) {
      if (decision) await session.client.decide(peer, decision);
      if (check.interrupted) return;
    }
    await session.client.flush({ force });
    if (check.interrupted) return;
    // The device retries any interrupted key upload under the same lock as
    // the pull. Counting newly visible requests here loses work on restart.
    const pulled = await session.client.pull({ replenishTo: requestKeyCount });
    if (check.interrupted || !current(session)) return;
    show(session, pulled);
    set({ syncFailed: false, rejected: pulled.rejected.length > 0 });
  } catch {
    if (!check.interrupted && current(session)) {
      set({ syncFailed: true });
      await readDevice(session);
    }
  } finally {
    window.removeEventListener('beforeunload', interrupt);
    session.sync = undefined;
    if (current(session)) {
      set({ syncing: false });
      if (session.again) {
        const retry = session.force;
        session.again = session.force = false;
        if (!check.interrupted) void syncDms(retry);
      }
    }
  }
};

export const openDm = async (peer?: string) => {
  const session = active;
  if (!session || !current(session) || (peer && isDmPeerHidden(peer))) return;
  const { data, phase } = get();
  const discovery = Symbol();
  session.discovery = discovery;
  const selected = () => current(session) && session.discovery === discovery && get().peer === peer;
  set({ peer, discovery: undefined, error: undefined });
  if (!peer || !data || phase !== 'active') return;
  updateReads(session, data);
  if (data.contacts.some((item) => item.peer === peer)) return;
  set({ discovery: 'loading' });
  try {
    const sdk = await loadDmSdk();
    if (!selected()) return;
    // Keep a verified absence distinct from an invalid profile and a timed-out lookup.
    const profile = await session.identity.lookup(peer);
    await sdk.discover(async () => profile, peer, DM_MAILBOX_ORIGINS);
    if (selected()) set({ discovery: undefined });
  } catch (error) {
    if (!selected()) return;
    const code = dmError(error);
    const missing = ['missing-profile', 'missing-route', 'revoked'].includes(code);
    set({ discovery: missing ? 'dm_missing' : code === 'profile-unavailable' ? 'dm_unavailable' : 'dm_invalid' });
  }
};

// A pre-experiment tab cannot invalidate a session on account changes.
// Check the shared selection again after waiting for a lock and on return.
const stillSelected = async (session: Session) => {
  let selected: boolean;
  try {
    selected = await isSelectedDmAccount(session.owner.id);
  } catch {
    suspend(session, 'unsupported');
    return false;
  }
  if (!current(session)) return false;
  if (selected) return true;
  if (canResume(session)) invalidateDmSession(session.owner, true);
  suspend(session);
  return false;
};

const connectDevice = async (session: Session) => {
  if (session.client) return session.client;
  const sdk = await loadDmSdk();
  if (!current(session)) return;
  const { sign, lookup } = session.identity;
  const options = {
    currentAuthor: () => (current(session) ? session.owner.author : ''),
    isSelected: () => stillSelected(session),
    sign,
    lookup,
    allowedOrigins: DM_MAILBOX_ORIGINS,
  };
  // Both handles use the same M1 lock and account checks. A cancelled
  // navigation interrupts network dispatch, but must not make a local write
  // look unsaved when M1 rechecks its author after the transaction commits.
  let local: DmClient | undefined;
  session.client ??= {
    ...sdk.mailboxClient({ ...options, currentAuthor: () => (session.sync?.interrupted ? '' : options.currentAuthor()) }),
    queue: (peer, text) => (local ??= sdk.mailboxClient(options)).queue(peer, text),
  };
  return session.client;
};

const start = async (session: Session, resume = false) => {
  if (session.client || !current(session)) return;
  try {
    if (!DM_MAILBOX_ORIGINS.length) throw new Error('no-hosts');
    if (!(await stillSelected(session))) return;
    // Logout can select an earlier local account automatically. A switch
    // leaves a bare UUID (or no generation if storage was full). Don't
    // restore its history or retry pending deliveries without a new choice.
    if (session.published && !canResume(session)) {
      if (!current(session)) return;
      if (!resume || !tab) {
        set({ phase: 'paused' });
        return;
      }
      const generation = 'open/' + crypto.randomUUID();
      try {
        localStorage.setItem(dmGenerationKey(session.owner), generation);
      } catch {
        set({ phase: 'paused', error: 'dm_save_failed' });
        return;
      }
      session.generation = generation;
    }
    if (!localStorage.getItem(dmMarker(session.owner)) && !(await hasDmVault())) {
      if (current(session) && !session.client) set({ phase: 'setup' });
      return;
    }
    if (!current(session) || !(await connectDevice(session))) return;
    await readDevice(session);
    if (!current(session)) return;
    if (get().peer) void openDm(get().peer);
    void syncDms();
  } catch {
    if (current(session)) set({ phase: 'unsupported' });
  }
};

export const resumeDm = async (owner: DmOwner) => {
  const session = active;
  if (!session || session.owner !== owner || !tab || get().phase !== 'paused' || !current(session)) return;
  set({ phase: 'loading', error: undefined });
  await start(session, true);
};

const changeAccount = (event?: 'logout' | { published: string }) => {
  const owner = event === 'logout' ? undefined : readDmIdentity();
  const prior = selectedOwner;
  selectedOwner = owner;
  // A reconnect or publication can run before a sibling's logout event.
  // Keep the previous generation check across same-account refreshes.
  let peer: string | undefined;
  if (active && owner?.id === active.owner.id && owner.author === active.owner.author) {
    if (!current(active, true)) return;
    if (typeof event === 'object') {
      // Another tab can finish setup after a post or profile chose the
      // recipient here. Only carry that target into the first installation.
      const { data } = get();
      if (!active.published && canResume(active) && (!data || data.route.signature === event.published)) peer = get().peer;
    }
  }
  if (prior && (prior.id !== owner?.id || prior.author !== owner.author)) invalidateDmSession(prior);
  if (owner && suspended?.owner.id === owner.id) return;
  suspended = undefined;
  active = undefined;
  set({ ...initial(), owner, peer, phase: owner ? 'loading' : 'no-account' }, true);
  setDmOwner(owner, isDmBlocked);
  if (!owner) return;
  // A normal feed visit by an unenrolled account never loads the WASM or contacts a host.
  try {
    const session: Session = {
      owner,
      generation: localStorage.getItem(dmGenerationKey(owner)),
      published: localStorage.getItem(dmMarker(owner)),
      identity: createDmIdentity(owner, () => current(session)),
    };
    active = session;
    if (current(session) && (tab || session.published)) void start(session);
  } catch {
    set({ phase: 'unsupported' });
  }
};

// A failed local deletion releases both markers. Only reopen the original
// installation and let start() recheck the shared account before any read.
const recheckDeletion = (key?: string | null): void => {
  if (!selectedOwner || !suspended?.deletion) return;
  const { owner, deletion } = suspended;
  const retired = retiredKey(owner.id);
  const erasing = dmErasurePrefix + owner.author;
  if (key !== undefined && key !== retired && key !== erasing) return;
  const selected = readDmIdentity();
  if (selected?.id !== owner.id || selected.author !== owner.author) return;
  try {
    if (localStorage.getItem(erasing)) return;
    if (localStorage.getItem(dmGenerationKey(owner)) !== deletion.generation || localStorage.getItem(dmMarker(owner)) !== deletion.published) return;
    const retirement = localStorage.getItem(retired);
    if (retirement) {
      // The deleting tab may have closed while waiting for the device
      // lock, before writing the cleanup target. Never interrupt a live tab.
      if (retirement !== '1' && navigator.locks) {
        void resumeAfterFailedDeletion(owner.id, accountAvailableForRecovery).then((restored) => {
          if (restored && suspended?.deletion === deletion) recheckDeletion();
        });
      }
      return;
    }
  } catch {
    return;
  }
  suspended = undefined;
  changeAccount();
};

const refreshBlocks = () => {
  const { data } = get();
  if (active && data) show(active, data);
  else if (active) setDmOwner(active.owner, isDmBlocked);
};

const visibility = () => {
  const session = active;
  if (document.hidden) return;
  if (!session) return recheckDeletion();
  if ((!tab && !session.client) || !current(session)) return;
  void stillSelected(session).then((selected) => {
    if (!selected || document.hidden || !current(session)) return;
    const { data } = get();
    if (data) updateReads(session, data);
    void syncDms();
  });
};
const reconnect = () => {
  void syncDms(true);
};
const acrossTabs = ({ key, newValue }: StorageEvent) => {
  if (!active) return recheckDeletion(key);
  const marker = dmMarker(active.owner);
  if (key === null || (key === marker && !newValue)) suspend(active);
  else if (key === marker || key === retiredKey(active.owner.id) || key === dmGenerationKey(active.owner) || key === dmErasurePrefix + active.owner.author)
    current(active);
  else if (key.startsWith(marker + '/')) {
    const { data } = get();
    if (data) updateReads(active, data);
  }
};

export const watchDmRuntime = () => {
  if (!NATIVE_DMS_ENABLED) return;
  const stop = watchDmIdentity(changeAccount, refreshBlocks);
  changeAccount();
  // WebKit can finish an asynchronous mailbox proof while discarding its
  // document. Invalidate this client before it dispatches the request. A
  // back-forward cache entry instead rechecks its session on pageshow.
  const onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) detach();
  };
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', visibility);
  window.addEventListener('online', reconnect);
  window.addEventListener('storage', acrossTabs);
  document.addEventListener('visibilitychange', visibility);
  const tick = window.setInterval(() => {
    if (document.hidden) return;
    // A cleanup completed in this tab does not generate a storage event here.
    if (!active) recheckDeletion();
    else if (!active.sync) void syncDms();
  }, 15000);
  const detach = () => {
    stop();
    window.clearInterval(tick);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', visibility);
    window.removeEventListener('online', reconnect);
    window.removeEventListener('storage', acrossTabs);
    document.removeEventListener('visibilitychange', visibility);
    active = undefined;
    selectedOwner = undefined;
    setDmOwner();
    set(initial(), true);
  };
  return detach;
};

export const enterDmInbox = (next: DmTab, key: string) => {
  tab = next;
  if (!active) recheckDeletion();
  else {
    const peer = takeDmRecipient(active.owner);
    if (peer || (entry !== key && get().peer)) void openDm(peer);
    entry = key;
    if (!active.client) void start(active);
    else void syncDms();
  }
  return () => {
    tab = undefined;
  };
};

export const setDmDraft = (peer: string, text: string) => {
  if (get().peer !== peer || get().working) return;
  set(({ drafts }) => ({ drafts: { ...drafts, [peer]: text } }));
};

export const sendDm = async () => {
  const session = active;
  const { peer, drafts, discovery, phase, data, working } = get();
  if (!session?.client || !current(session) || working || phase !== 'active' || !peer || isDmPeerHidden(peer) || discovery) return;
  const text = drafts[peer];
  const contact = data?.contacts.find((item) => item.peer === peer);
  if (contact && (contact.phase !== 'accepted' || contact.decision)) return;
  if (!text?.trim() || dmSize(text) > dmLimit(!!contact)) return;
  set({ working: true, error: undefined });
  try {
    await session.client.queue(peer, text);
    if (!current(session)) return;
    set(({ drafts }) => ({ drafts: { ...drafts, [peer]: '' } }));
    await readDevice(session);
    if (current(session)) void syncDms();
  } catch (error) {
    if (current(session)) set({ error: dmError(error) === 'expired' ? 'dm_expired' : 'dm_save_failed' });
  } finally {
    if (current(session)) set({ working: false });
  }
};

export const decideDm = async (peer: string, decision: DmDecision) => {
  const session = active;
  if (!session?.client || !current(session) || get().working || get().phase !== 'active') return;
  const snapshot = get().data;
  const contact = snapshot?.contacts.find((item) => item.peer === peer);
  if (decision === 'block' && (!snapshot || !contact || !canBlockDm(contact, snapshot))) return;
  set({ working: true, error: undefined });
  try {
    const data = await session.client.decide(peer, decision);
    if (!current(session)) return;
    show(session, data);
    if (decision !== 'accept') set(({ drafts }) => ({ peer: undefined, drafts: { ...drafts, [peer]: '' } }));
  } catch {
    if (current(session)) {
      set({ syncFailed: true });
      await readDevice(session);
    }
  } finally {
    if (current(session)) set({ working: false });
  }
};

export const configureDm = async (origin: string, invitation: string) => {
  const session = active;
  const { working, phase } = get();
  if (!session || !current(session) || working || !DM_MAILBOX_ORIGINS.includes(origin)) return;
  if (phase !== 'setup' && !session.client) return;
  if (phase !== 'publish' && !invitation.trim()) return;
  set({ working: true, error: undefined });
  try {
    if (phase === 'setup') {
      // First setup has no publication marker yet. Reserve a key that can be
      // removed on logout even if a different tab later runs out of space.
      if (!session.generation?.startsWith('setup/')) {
        const generation = 'setup/' + crypto.randomUUID();
        try {
          localStorage.setItem(dmGenerationKey(session.owner), generation);
        } catch {
          set({ error: 'dm_save_failed' });
          return;
        }
        session.generation = generation;
      }
      if (!(await stillSelected(session))) return;
      await session.identity.checkProfile();
    }
    if (!current(session)) return;
    const client = await connectDevice(session);
    if (!client || !current(session)) return;
    if (phase === 'setup') await client.enroll(origin, invitation.trim(), requestKeyCount);
    else if (phase === 'inactive') await client.replace(origin, invitation.trim(), requestKeyCount);
    else if (phase === 'active') await client.revoke(origin, invitation.trim());
    else if (phase !== 'publish') return;
    if (!current(session)) return;
    const data = await client.status();
    show(session, data);
    if (!current(session) || get().phase !== 'publish') return;
    await session.identity.publish(data.route);
    if (!(await stillSelected(session))) return;
    localStorage.setItem(dmMarker(session.owner), data.route.signature);
    session.published = data.route.signature;
    show(session, data);
    if (get().peer) void openDm(get().peer);
    void syncDms();
  } catch (error) {
    if (!current(session)) return;
    const code = dmError(error);
    set({ error: code === 'profile-required' ? 'dm_profile_required' : code === 'device-changed' ? 'dm_invalid' : 'dm_activation_failed' });
    await readDevice(session);
  } finally {
    if (current(session)) set({ working: false });
  }
};
