// The public surface of bitsocial-chat M1. Secret session material never crosses this boundary.
export interface DmRoute {
  version: 1;
  author: string;
  origin: string;
  sequence: number;
  device: string;
  notBefore: number;
  expires: number;
  enabled: boolean;
  signature: string;
}

export type DmDecision = 'accept' | 'ignore' | 'block' | 'unblock';
export type DmContact = {
  peer: string;
  phase: 'outgoing' | 'pending' | 'accepted' | 'blocked' | 'ignored';
  thread: string;
  decision?: DmDecision;
};
export type DmMessage = { id: string; from: string; to: string; text: string };
export type DmDelivery = { id: string; to: string; status: 'queued' | 'retryable' | 'terminal' | 'accepted'; reason?: string; expires: number; nextAttempt?: number };
export type DmSnapshot = { route: DmRoute; contacts: DmContact[]; history: DmMessage[]; outbox: DmDelivery[]; pendingAcks: number };
export interface DmClient {
  enroll(origin: string, invitation: string, count?: number): Promise<DmRoute>;
  revoke(origin: string, invitation: string): Promise<DmRoute>;
  replace(origin: string, invitation: string, count?: number): Promise<DmRoute>;
  status(): Promise<DmSnapshot>;
  queue(to: string, text: string): Promise<string>;
  flush(options?: { force?: boolean }): Promise<DmDelivery[]>;
  pull(options: { replenishTo: number }): Promise<DmSnapshot & { rejected: string[] }>;
  decide(peer: string, decision: DmDecision): Promise<DmSnapshot>;
}
type Lookup = (author: string) => Promise<unknown>;
export type DmSdk = {
  mailboxClient(options: {
    currentAuthor: () => string;
    isSelected: () => Promise<boolean>;
    sign: (bytes: Uint8Array) => Promise<Uint8Array>;
    lookup: Lookup;
    allowedOrigins: string[];
  }): DmClient;
  verifyRoute(route: DmRoute, expected: string, time?: number, allowRevocation?: boolean): DmRoute;
  discover(lookup: Lookup, author: string, allowedOrigins: string[], pin?: string): Promise<DmRoute>;
};
