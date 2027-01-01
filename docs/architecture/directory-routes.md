# Seedit directory routes

## Status

Accepted.

## Decision

Seedit directory codes are mutable discovery routes, not subscription identities.

- `/s/funny` opens the community that the directory's votes chose (see [Votes](#votes)), or else the deterministic winner of the finalized `funny` directory snapshot.
- `/s/funny.bso` and `/s/funny-posting.bso` identify exact communities.
- `account.subscriptions` contains only exact community addresses or public keys. A directory code is never stored there.
- The home feed reads the exact subscription array directly and never resolves directory codes.
- The topbar and `My Communities` dropdown link current directory-backed defaults by code (`funny` to `/s/funny`); other subscriptions, and a default whose directory opens another community because of votes, use their exact short addresses.
- In the modern interface, community links in feeds, comments, notifications and the navigation name and link a directory's current winner by its code (`funny-posting.bso` as `s/funny` to `/s/funny`), checked against the directory's votes, or its current list where there are none; a former winner keeps its exact address. Without votes, only communities the bundled lists name are checked, so outside its directory route a winner no bundled list names also keeps its exact address, which avoids loading every directory's list for feed links.
- Joining from `/s/funny` atomically subscribes to the exact community it opens. Seedit-only directory provenance is recorded only when that community is also the published winner.
- Generated post permalinks always use the post owner's exact community address and `/comments/<cid>`.
- A winner change does not alter a subscription by default. Seedit presents an inline choice to switch, keep both, or keep the current community.
- Automatic switching is an explicit per-directory preference. An automatic change produces a persistent notice with undo.

The short route is therefore a contested front door. The user's feed and durable links remain pinned to identities they can inspect and carry to another Bitsocial client.

## Snapshot rules

Directory payloads use `schemaVersion: 1` and a monotonically increasing `revision`. The revision is the atomic change boundary: candidate membership or winner selection must not change at the same revision.

Candidates are ordered deterministically by:

1. score, descending;
2. `addedAt`, ascending;
3. exact address, ascending.

Clients do not rotate to another candidate based on local availability. Every client using the same finalized snapshot must resolve the same published winner. Clients that have received and checked the same votes open the same community; until then, each opens the winner it last saved, or the published one (see [Votes](#votes)).

The current `bitsocialnet/lists` publication is a bootstrap transport for these snapshots. It does not define the eventual decentralized voting or finalization protocol.

## Votes

Directory pages count live votes over pubsub, one per address that passes the gate in `src/data/seedit-directory-criteria.jsonc` (the published copy in `bitsocialnet/lists` takes precedence). The gate is Seedit Gold on Ethereum mainnet.

- A directory page orders candidates by votes, and `/s/<code>` opens the most voted community, submitted ones included. One confirmed vote is enough; a directory without votes opens the published winner. The page marks the community the route opens as the winner.
- If the manifest is ever gated on another chain, as it was on Base Sepolia for testing, votes are shown but change neither the order nor the winner.
- Seedit reads every directory's votes once per visit: it leaves each contest after peers had a minute to answer and its votes are confirmed, or after three minutes, and closes the connections to votes nodes, which have room for a few hundred tabs each. An open directory page follows its own votes again. A tab that cast a vote stays on that directory's contest. A vote counts here once its voter's Gold is checked on chain. Votes nobody has checked are waited for only during the first minute, except votes for the community that votes last chose for the directory.
- The last voted winner is saved in the browser, so the next visit opens it before the votes have loaded. It is forgotten when peers report no votes for the directory, or when its contest leaves the manifest.
- A tally differs between clients while votes arrive, so two clients can open different communities for a short time. Post permalinks are not affected: they always use the exact address.
- An account without a peer-to-peer node cannot follow votes, so it opens the last voted community this browser saved, or the published winner.
- Subscriptions, default communities, automatic switching and winner-change prompts keep following the published snapshot, never a live tally: only a new revision triggers the winner review.
- Only the published winner is joined with directory provenance. Any other community, including one that votes chose or only nominate, is joined as an exact address.
- Blocking a directory blocks the community its route opens at that moment, and the published winner, now and after each change of it. A community that votes choose later is not blocked, because one vote could then block a community the user follows.
- The control for automatic switching applies to the subscription to the published winner. It stays available while votes make the route open another community, and then names that subscription.

## Subscription provenance

Seedit stores directory provenance separately from the portable exact subscription array. Each tracked slot records:

- its exact attributable subscription address;
- the last acknowledged winner address and revision;
- whether the user explicitly enabled automatic switching.

This metadata lets Seedit offer winner-change actions without inventing a second kind of subscription. Other Bitsocial clients can ignore it and still read the user's exact subscriptions correctly.

## Defaults

Seedit's default-subscription list remains a list of exact addresses. A default entry may also include `directoryCode` and `directoryRevision` to record which finalized directory snapshot selected it. New accounts receive exact subscriptions plus the matching Seedit provenance; existing accounts retain their exact choices until they act on an update or previously enabled automatic switching.

The topbar and `My Communities` dropdown use that metadata for stable discovery navigation: a current default such as `pics-posting.bso` is presented as `pics` and links to `/s/pics`. This presentation does not change the exact address stored in the account. If a retained exact subscription no longer matches the current default winner, it remains visible by its address instead of being disguised as the directory.

## Rejected alternatives

- Directory codes in `account.subscriptions`: this makes feeds change at read time and is not portable across clients.
- Directory-coded post permalinks: a winner change can make an old post URL resolve through the wrong community.
- Client-local offline failover: two clients could keep resolving the same short route to different communities.
- Permanent Seedit-owned community subdomains: community identity should remain portable between Bitsocial clients.
- Administrator allocation of short names: this recreates the centralized veto power the directory mechanism is meant to replace.
