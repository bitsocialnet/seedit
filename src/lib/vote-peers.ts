import type { PubsubVoter, PubsubVoterOptions } from '@bitsocial/pubsub-voting';

type VoterNode = PubsubVoterOptions['helia'];
type VotePeer = Parameters<VoterNode['libp2p']['hangUp']>[0];

interface VotePubsub {
  getSubscribers: (topic: string) => VotePeer[];
  getTopics: () => string[];
}

/** Time for a ballot just sent to go out, and for the next directory page to reuse the connection. */
const HANG_UP_DELAY_MS = 5_000;
/** Longer than the voting library looks for peers after it joins a contest. */
const PEER_WAIT_MS = 15_000;
const PEER_WAIT_CHECK_MS = 250;

const nodesByVoter = new WeakMap<PubsubVoter, VoterNode>();
const getPubsub = (node: VoterNode) => node.libp2p.services.pubsub as VotePubsub;

export const setVoterNode = (voter: PubsubVoter, node: VoterNode): void => {
  nodesByVoter.set(voter, node);
};

/**
 * Close the connections to the peers of a contest this tab has left. A votes node takes a few hundred connections,
 * serves votes and nothing else, and libp2p never closes an unused one, so every open tab would keep a visitor out.
 * Peers that share another topic with this tab stay connected.
 */
export const hangUpVotePeers = (voter: PubsubVoter, topic: string): void => {
  const node = nodesByVoter.get(voter);
  if (!node) return;
  setTimeout(() => {
    const pubsub = getPubsub(node);
    const shared = new Set(pubsub.getTopics().flatMap((joined) => pubsub.getSubscribers(joined).map(String)));
    for (const peer of pubsub.getSubscribers(topic)) {
      if (shared.has(String(peer))) continue;
      node.libp2p.hangUp(peer).catch((error: unknown) => console.warn('Failed to close the connection to a votes peer', error));
    }
  }, HANG_UP_DELAY_MS);
};

/** Wait for a peer that takes votes for a joined contest. A ballot sent before one is connected fails. */
export const waitForVotePeers = async (voter: PubsubVoter, topic: string): Promise<void> => {
  const node = nodesByVoter.get(voter);
  if (!node) return;
  const deadline = Date.now() + PEER_WAIT_MS;
  while (!getPubsub(node).getSubscribers(topic).length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, PEER_WAIT_CHECK_MS));
  }
};
