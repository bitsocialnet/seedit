// The mainnet manifest uses `seedit-dir-<code>-vote-<n>`; the testnet manifests before it had `test-` before the number.
const DIRECTORY_CONTEST_ID_PATTERN = /^seedit-dir-(.+)-vote-(?:test-)?\d+$/;

/**
 * The directory code a contest votes on, read from its `contestId`. Kept apart from the criteria
 * loader so the app shell can map a vote to its directory without loading pubsub-voting.
 */
export const getDirectoryCodeFromContestId = (contestId: string): string | undefined => DIRECTORY_CONTEST_ID_PATTERN.exec(contestId)?.[1];
