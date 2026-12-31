import { accountClient } from '@bitsocial/account-client';
import { signWithAccountKey } from './forge-hosting';
export { discoverAccountService, normalizeBareKey, normalizeEmail, getForgeAccountErrorCode, logOutOnForge } from '@bitsocial/account-client';
export type { AccountService, ForgeAccountErrorCode, ForgeSignIn } from '@bitsocial/account-client';

export const { signUpOnForge, changeForgeCredentials, logInOnForge, verifyForgeAccount, deleteForgeAccount } = accountClient('seedit', signWithAccountKey);
