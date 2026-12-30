export const getEditableAccountData = (account: Record<string, unknown> | undefined): Record<string, unknown> => {
  const editableAccount = { ...account };

  delete editableAccount.forgeHosting;
  delete editableAccount.pkc;
  delete editableAccount.pkcReactOptions;
  delete editableAccount.karma;
  delete editableAccount.karmaByCommunity;
  delete editableAccount.unreadNotificationCount;

  const author = editableAccount.author;
  if (author && typeof author === 'object' && !Array.isArray(author)) {
    const editableAuthor = { ...(author as Record<string, unknown>) };
    delete editableAuthor.avatar;
    editableAccount.author = editableAuthor;
  }

  return editableAccount;
};

/** A portable backup needs community keys, never a live provider session. */
export const getAccountBackupData = (account: Record<string, unknown>) => {
  const backup = getEditableAccountData(account);
  const hosting = account.forgeHosting;
  if (hosting && typeof hosting === 'object' && 'communities' in hosting) {
    backup.forgeHosting = { communities: hosting.communities };
  }
  return backup;
};

/** An editor draft cannot replace the current session or attach it to another identity. */
export const applyAccountEdits = (current: Record<string, any>, draft: Record<string, any>) => {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft) || draft.id !== current.id) throw new Error('The account changed.');
  const edited = { ...draft };
  delete edited.forgeHosting;
  delete edited.karma;
  delete edited.karmaByCommunity;
  // Local device data is keyed by the original signer, even without Forge.
  if (['type', 'address', 'publicKey', 'privateKey'].some((key) => draft.signer?.[key] !== current.signer?.[key])) {
    throw new Error('Use the account key import to change identity.');
  }
  if (current.forgeHosting) edited.forgeHosting = current.forgeHosting;
  return edited;
};
