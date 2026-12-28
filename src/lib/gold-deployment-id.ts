// Kept apart from gold-contract.ts, which pulls in a wallet library: the gold pages read this to know whether there
// is anything to sell before they load the purchase box and that library.

// Not deployed yet: see docs/LAUNCH.md in bitsocialnet/mintpass. Set this to the mainnet address, as
// `<chainId>:<address>`, once Seedit Gold is deployed.
export const DEFAULT_GOLD_DEPLOYMENT_ID: string | undefined = undefined;

/** `<chainId>:<address>` of the Seedit Gold contract. `VITE_GOLD_DEPLOYMENT` points a dev build at a local or test contract. */
export const GOLD_DEPLOYMENT_ID: string | undefined = import.meta.env.VITE_GOLD_DEPLOYMENT ?? DEFAULT_GOLD_DEPLOYMENT_ID;
