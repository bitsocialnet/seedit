// Seedit Gold on Ethereum mainnet, as `<chainId>:<address>`. The address is the one in
// deployments/seedit-gold-mainnet.json in bitsocialnet/mintpass.
export const DEFAULT_GOLD_DEPLOYMENT_ID: string | undefined = '1:0x87e63A5115cC95c8cd9b94819140c58F5469FF35';

/** `<chainId>:<address>` of the Seedit Gold contract. `VITE_GOLD_DEPLOYMENT` points a dev build at a local or test contract. */
export const GOLD_DEPLOYMENT_ID: string | undefined = import.meta.env.VITE_GOLD_DEPLOYMENT ?? DEFAULT_GOLD_DEPLOYMENT_ID;

/** The Safe the mainnet contract forwards every payment to; Bitsocial's core developers control it. */
export const GOLD_PAYOUT_ADDRESS = '0x442A54b2AFEe1db441Df5aA825059d663c96AA6E';
