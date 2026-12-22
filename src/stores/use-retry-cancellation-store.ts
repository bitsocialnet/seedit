import useAccountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { create } from 'zustand';

type Cancellation = { accountId: string; publishAttemptId: string; saving: boolean; save: () => Promise<void> };
const useRetryCancellationStore = create<{ cancellations: Cancellation[] }>(() => ({ cancellations: [] }));

// The SDK can repeat the local write only through the original challenge callback. Keep it in
// memory while its exact attempt still exists, even when all its controls have unmounted.
export const rememberCancellation = (accountId: string, publishAttemptId: string, save: () => Promise<boolean>) => {
  const current = () => useAccountsStore.getState().accountsComments[accountId]?.find((row) => row.publishAttemptId === publishAttemptId);
  const row = current();
  if (!useAccountsStore.getState().accounts[accountId] || !row || row.cid || row.state !== 'stopped') return;
  const { publishingState } = row;
  if (publishingState !== 'cancellation-pending' && publishingState !== 'unconfirmed') return;

  const { setState, getState } = useRetryCancellationStore;
  const forget = () => {
    if (!getState().cancellations.some((item) => item.save === saveAgain)) return;
    unsubscribe();
    setState(({ cancellations }) => ({ cancellations: cancellations.filter((item) => item.save !== saveAgain) }));
  };
  const unsubscribe = useAccountsStore.subscribe((state, previous) => {
    if (!state.accounts[accountId]) return forget();
    if (state.accountsComments[accountId] === previous.accountsComments[accountId]) return;
    const next = current();
    if (!next || next.cid || next.state !== 'stopped' || next.publishingState !== publishingState) forget();
  });
  const setSaving = (saving: boolean) =>
    setState(({ cancellations }) => ({
      cancellations: cancellations.map((item) => (item.save === saveAgain ? { ...item, saving } : item)),
    }));
  const saveAgain = async () => {
    if (!getState().cancellations.some((item) => item.save === saveAgain && !item.saving)) return;
    setSaving(true);
    try {
      if (await save()) return forget();
    } catch (error) {
      console.error(error);
    }
    setSaving(false);
  };
  setState(({ cancellations }) => ({ cancellations: [...cancellations, { accountId, publishAttemptId, save: saveAgain, saving: false }] }));
};

export default useRetryCancellationStore;
