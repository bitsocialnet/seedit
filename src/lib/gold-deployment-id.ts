// Seedit Gold on Ethereum mainnet, as `<chainId>:<address>`. The zero address is a placeholder until the contract is
// deployed: the address goes here from the `address` field of deployments/seedit-gold-mainnet.json in
// bitsocialnet/mintpass, and gold-deployment-id.test.ts fails until then.
export const DEFAULT_GOLD_DEPLOYMENT_ID: string | undefined = '1:0x0000000000000000000000000000000000000000';

/** `<chainId>:<address>` of the Seedit Gold contract. `VITE_GOLD_DEPLOYMENT` points a dev build at a local or test contract. */
export const GOLD_DEPLOYMENT_ID: string | undefined = import.meta.env.VITE_GOLD_DEPLOYMENT ?? DEFAULT_GOLD_DEPLOYMENT_ID;

/** The Safe the mainnet contract forwards every payment to; Bitsocial's core developers control it. */
export const GOLD_PAYOUT_ADDRESS = '0x442A54b2AFEe1db441Df5aA825059d663c96AA6E';
