import { accountClient } from './bsip26';
import { signWithAccountKey } from './forge-hosting';
export { discoverAccountService, normalizeBareKey, normalizeEmail, getForgeAccountErrorCode, logOutOnForge } from './bsip26';
export type { AccountService, ForgeAccountErrorCode, ForgeSignIn } from './bsip26';

export const { signUpOnForge, changeForgeCredentials, logInOnForge, verifyForgeAccount, deleteForgeAccount } = accountClient('seedit', signWithAccountKey);
