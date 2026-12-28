import { leaveCommunityAccount } from './directory-account-transforms';
import type { StarterAccount } from './starter-account';
import { persistStarterAccountUpdate } from './starter-account-persistence';
import type { DefaultSubscription } from './starter-community-list';

const NSFW_SUBSCRIPTION_PROMPT_KEY = 'seedit-nsfw-subscription-prompt-shown';

export interface NSFWSubscriptionOptions {
  account: StarterAccount | undefined;
  defaultCommunities: DefaultSubscription[];
  hide: boolean;
  confirmMessage: string;
}

export const handleNSFWSubscriptionPrompt = async ({ account, defaultCommunities, hide, confirmMessage }: NSFWSubscriptionOptions): Promise<void> => {
  if (!account?.id || !defaultCommunities.length || (!hide && localStorage.getItem(NSFW_SUBSCRIPTION_PROMPT_KEY))) return;

  const joined = new Set<string>(account.subscriptions ?? []);
  const addresses = [...new Set(defaultCommunities.filter((sub) => sub.nsfw && joined.has(sub.address) === hide).map((sub) => sub.address))];
  if (!addresses.length) return;

  const confirmed = window.confirm(confirmMessage + '\n\n' + addresses.map((address) => 's/' + address).join('\n'));
  // Showing NSFW defaults still offers to join only once. Hiding them is a separate choice each time.
  if (!hide) localStorage.setItem(NSFW_SUBSCRIPTION_PROMPT_KEY, 'true');
  if (!confirmed) return;

  await persistStarterAccountUpdate(account.id, (current) =>
    hide ? addresses.reduce(leaveCommunityAccount, current) : { ...current, subscriptions: [...new Set([...(current.subscriptions ?? []), ...addresses])] },
  );
};
