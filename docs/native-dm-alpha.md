# Native direct messages in Seedit

M2 is a web experiment for fresh test identities and disposable text on a private network. The ordinary Seedit build leaves it off. Nothing here authorizes a public mailbox, production accounts, or a rollout.

The client uses the [pinned Bitsocial Chat M1 implementation](https://github.com/bitsocialnet/bitsocial-chat/tree/fb419e95cf475db9df77d3d9cac9cff9b02a785b/prototypes/native-dm). It needs no XMTP, Matrix, or separate chat login. Both Seedit interfaces share the account, origin, private inbox and browser storage.

## What a tester should know

- Enabling messages publishes a signed mailbox address and device authorization on your author profile. The app can create a **public** author profile for a new local test account. The host sees the participants and timing. A profile lookup can also reveal interest in an author to the reader or gateway.
- Use one browser profile on one device. The device keys, outbox and transcript live in IndexedDB. Read markers and the public authorization signature use localStorage. Unsent drafts live only in memory. Clearing site data loses the device and history. Importing an account key cannot restore them. A compromised browser or same-origin script could read messages.
- A mailbox receipt confirms storage. It says nothing about whether the recipient read a message. Keep Seedit visible for automatic checks and delivery retries. Hidden tabs can miss polls. Uncollected mail expires within four days. There are two pending request slots per inbox. The experimental authorization lasts up to 14 days.
- Disabling messages revokes the installation, drops outstanding deliveries and ends existing conversations. Re-enabling on that host creates a new authorization. Lost devices, portable history, multi-device support and host migration are outside this experiment. Keep the host invitation for disable and replacement.
- **Log out** hides the inbox and keeps the device. If Seedit returns to an earlier account, check the address before choosing **Open inbox and resume delivery**. The paused inbox hides contacts and messages and waits to retrieve or send queued mail. Anyone with access to the same unlocked browser profile can press that button.
- **Delete this account** and **Log out and erase this account’s local data and keys** erase that account’s local device, pending setup, messages and read markers. Disable messages first if you want to revoke the public route. Local deletion cannot revoke the route or remove copies held by recipients. If deletion is interrupted, reload Seedit in the same browser profile and check the account list. If the account is still there, Seedit keeps its device. Repeat the deletion if you still want to remove it. If the account is gone, both builds retry unfinished local erasure on startup. A pending cleanup blocks opening the old device, even after importing the same author again.
- This is unaudited experimental software. See the [M1 limits](https://github.com/bitsocialnet/bitsocial-chat/blob/fb419e95cf475db9df77d3d9cac9cff9b02a785b/prototypes/native-dm/THREATS.md). Use no personal keys or sensitive messages.

## Build a local alpha

Use Node 24, Corepack and an installed Seedit worktree. Keep a sibling `../bitsocial-chat` checkout containing commit `fb419e95cf475db9df77d3d9cac9cff9b02a785b` or set `BITSOCIAL_CHAT_REPO` to an absolute path. Follow the [M1 prerequisites](https://github.com/bitsocialnet/bitsocial-chat/blob/fb419e95cf475db9df77d3d9cac9cff9b02a785b/prototypes/native-dm/README.md#run-m1) for Rust, wasm-bindgen, Kubo and the native test dependencies. From the Seedit root, run the following in a shell with the two feature variables unset.

```sh
./scripts/prepare-native-dms.sh
VITE_EXPERIMENTAL_NATIVE_DMS=true \
VITE_DM_MAILBOX_ORIGINS=http://127.0.0.1:18787,http://127.0.0.1:18788 \
  corepack yarn build --outDir .cache/build-m2
node scripts/load-perf/startup-bytes.mjs --build .cache/build-m2
```

The preparation step extracts the [pinned revision](../scripts/native-dm/revision) with Git and builds it unchanged under `.cache/native-dm`. Rerun it whenever the pin changes. An opt-in build rejects a missing, interrupted or outdated preparation. The pinned client restores host choice after a rejected first invitation, retries interrupted uploads of one-use request keys and rechecks the selected account before saving or sending. Seedit also rechecks the account before publishing its address on the public profile.

Only the exact value `true` enables the feature. Set an explicit comma-separated list of HTTPS origins or HTTP origins on `127.0.0.1`, without paths or trailing slashes. The list is public. **Never put invitations or private keys in Vite variables.** Only the opt-in build includes private routes and SDK files. On a fresh browser with database enumeration, reading the setup page leaves WASM unloaded until the user chooses Enable. A browser with a previous device can load the client to resume setup or retrieve new messages.

After a rollback, a tab running the experiment can still be open. Both builds end previous sessions on account changes and clean up device data on explicit account deletion. The ordinary build can invalidate an existing session without opening the vault or creating messaging records for new users.

Before removing an account with messaging storage, Seedit records a temporary `seedit.dm.erase/<public-author-address>` entry in localStorage. It holds the local account ID. On restart Seedit checks the account database under the device lock. It preserves a surviving account, retries erasure for a removed account and keeps the entry if it cannot tell. Successful cleanup removes the entry.

Startup waits up to three seconds for pending cleanup. A slow operation continues under its author’s lock. Other authors can use their inboxes while that account stays unavailable. If deletion fails and the account survives, other tabs can reopen its saved conversations after both cleanup markers clear. Seedit rechecks the selected account and the device before loading any history. A concurrent logout still ends the session. Unsent drafts are discarded.

The experiment compares the tab’s selected account with the shared account database before accessing a device, resuming delivery or starting enrollment. Reload a stale tab to see the new account. A normal restart with the same account needs no extra confirmation.

Both builds require **Import account key** to change a signer. The account JSON editor cannot replace a local identity in place because a device and its erasure depend on that signer.

Use a fresh origin or close older Seedit tabs before testing. A release that predates M2 cannot signal a logout or erase private data. A messaging tab checks the saved account when it returns to view and at its next device operation. It can miss a switch away and back between checks if both changes happen in an old release. A message already submitted to a host cannot be recalled.

Leaving the page interrupts an active inbox check. Cancelling navigation keeps an unsent draft and allows an immediate refresh. Once a send has committed to the local outbox, the composer clears even if a refresh was interrupted. When the browser restores a cached page, Seedit checks the account again before resuming. Drafts are lost if the browser discards the page.

## Reproduce the two-person flow

Run `./verify-m1.sh` once from the sibling checkout's `prototypes/native-dm` directory to prepare its isolated test dependencies. The checks below use the repository's Playwright CLI wrapper and installed browser engines. Run them sequentially from the Seedit root, with ports 18562, 18787 and 18788 free. They use throwaway profiles and fresh codes on every run.

```sh
node scripts/native-dm/verify.mjs chrome discussion
node scripts/native-dm/verify.mjs chrome classic
node scripts/native-dm/verify.mjs chrome offline
node scripts/native-dm/verify.mjs chrome install
node scripts/native-dm/verify.mjs chrome interrupted
corepack yarn build
corepack yarn perf:startup-bytes
node scripts/native-dm/verify.mjs chrome disabled
node scripts/native-dm/verify.mjs chrome rollback
```

Replace `chrome` with `firefox` or `webkit` to repeat in those engines, except for the Chromium-only installation check. The harness keeps screenshots in the ignored `.codex/runs/native-dm-m2/` directory and removes its temporary servers, databases and profiles when it finishes.

- **discussion** creates two real Seedit signing accounts through normal application startup. They use a token-protected local full node, offline Kubo and two HTTP mailboxes with separate invitations and SQLite databases. Before the second author enables messages, another tab chooses a recipient on a verified profile. After setup the same recipient must appear in the composer. The second author then publishes a public post and closes Seedit. In a separate tab the test refuses downloads of the Message action and unread badge and checks that both public post menus and replies remain usable. The sender opens the signed post in modern Seedit, sends a request and closes the app. Both authors follow the unread indicator from the public post at phone width. The classic recipient accepts and replies. The test simulates a cancelled navigation with a synthetic `beforeunload` event as the reply commits to IndexedDB. It checks that the composer clears and confirms just one reply after the modern sender returns. It does not automate the browser’s native leave-page dialog. It interrupts a mailbox, retries, checks the profile actions at 375 px in both interfaces, blocks and unblocks, changes accounts and logs out. An independent reader verifies publication. The harness checks the public blocks for the post and for accidental disclosure of the private test strings.
- **classic** reverses the two interfaces. It checks first enrollment in two open tabs after switching accounts, resuming a failed first profile start after reload, switching hosts after a rejected invitation, lost enrollment and key upload confirmations, an injected IndexedDB quota error, and temporary loss of device storage access. It also covers ignoring a third author, reopening the inbox while another author’s cleanup waits on a lock, closing a deleting tab before it gets the device lock, local account erasure, switching accounts while a send waits for storage and the second tab is still loading, revocation, replacement and deletion of the test device database.
- **offline** checks that the installed service worker caches only the optional static client files on demand. It queues a first request offline, closes the app, reopens from cache and reconnects. In Playwright WebKit the offline switch blocks navigations before the worker can handle them. For the cold start the harness instead refuses all site GETs and shuts down both mailboxes, then restores them.
- **install** holds back the service worker until a real account finishes enrollment. It tests an update with a previous client already cached and an update in which those files only arrive while the new shell is downloading. Both use an inert page to prevent the app from filling gaps. It checks all three current client assets and reopens the inbox offline.
- **interrupted** blocks the messaging runtime in modern and the private panel in classic. In each case it checks that public replies still open, no page error escapes and the private tab can recover by reloading when the download is available again.
- **disabled** serves the regular `build/` directory, checks for unwanted client assets, opens both interfaces, and checks that public tabs still work while the two private routes, requests and device storage are absent.
- **rollback** requires both builds. It serves the ordinary release to a sibling tab on the same origin. It checks normal post actions in both interfaces, reopening a surviving account in another tab after an interrupted deletion, recovery in the ordinary build after two aborted device erasures, a paused send, a tab whose messaging code loads after a switch, the imported identity’s public signer, and refusing first enrollment after a logout in the ordinary release.
- **legacy** adds a third build. From an unmodified Seedit checkout, build with the feature variables unset and copy its `build/` output to `.cache/build-before-m2/` in this checkout. Run `node scripts/native-dm/verify.mjs chrome legacy`. Only the sibling performing the account switch and logout uses that older build. It has no messaging code. The pending send must notice the account change after acquiring its lock and leave no stored or delivered copy. A second switch while a public profile update is waiting for its lock must prevent the edit and leave its publication marker unchanged.

After logout the harness waits for the selected signer and its import status to settle in account storage before navigating. In Firefox the settings form could offer another import while the previous account switch was still waiting for its lock. A browsing guest has no inbox. If Seedit selected the earlier local author, the harness checks for a paused inbox through a reload, no contact or message preview, no messaging SDK download and no requests to either host. Reopening must recover the reply without recovering the unsent draft.

During the controlled outage, WebKit can report a failed CORS preflight through Playwright's page error event even when the app handles the network failure. The harness counts this specific report under `networkReports` only for the stopped recipient endpoint. It checks for a corresponding failed POST, zero uncaught errors or unhandled rejections, zero deliveries during the outage and one after retry.

## Try it with two disposable accounts

For a supervised trial, the [private pilot guide](native-dm-pilot.md) includes a loopback launcher, consent script, tasks and teardown.

Use the [M1 host guide](https://github.com/bitsocialnet/bitsocial-chat/blob/fb419e95cf475db9df77d3d9cac9cff9b02a785b/prototypes/native-dm/mailbox/README.md) with the app's exact origin and separate host credentials. Connect each fresh test account to an isolated local full node under **Settings → Advanced** or use a test profile you control. Only a new local account on a single loopback node can create its profile automatically.

Let Seedit finish setting up a new account before saving the full-node URL. Check that the same URL is present and the node is online after the reload. On a fresh Firefox profile I could lose a save made during the first second of startup, including on an unmodified Seedit build.

On physical phones, `127.0.0.1` points to the phone itself. Use a private test deployment with HTTPS, trusted mailbox origins and an existing, running test profile that the disposable account can edit on a reachable node. Keep the local verification server and test control endpoint on loopback.

Open **Inbox → Messages**, choose a host and enter the invitation. Wait for the signed route to be published. If profile confirmation is interrupted, use **Update profile**. On a new local profile, this can resume the same first publication after a failed start without enrolling a second device. An existing public authorization cannot be silently taken over by a fresh browser.

Check the host before entering its invitation. An invitation goes to the selected host. If that host rejects the first code, select the correct host and try again. If a connection drops during setup, retry on the **same host** with its original code. The host may have accepted the device before the confirmation was lost.

Choose **Message** from an eligible signed post or author profile. A first request is plain text up to 1,024 UTF-8 bytes. The recipient opens **Inbox → Requests** and chooses Accept, Ignore or Block. Accept enables a reply of up to 4,096 bytes. The sender can continue once the reply arrives. The reply never goes to the public thread. Public Seedit blocks also hide private entry points. A private block applies to this inbox and can be reversed under **Inbox settings**.

## Mobile Safari checks

On 29 December 2026, seven pairs of iOS 27.2 simulators ran Mobile Safari with fresh Seedit identities. Each pair used an iPhone 13 mini in classic and a 17e in modern. These tests preceded the final Seedit publication guard and PR review fixes. The seventh pair used the same mailbox client as the published pin. The tests cover local outages with a working network interface. A physical phone, cellular service and production hosting remain untested.

| Scenario | Observed behavior |
| --- | --- |
| First contact in both directions | Each sender started from the other author’s signed post with the recipient simulator shut down. After restart the recipient saw an unread indicator without a text preview, opened the request, accepted and replied. The original sender retrieved the reply after restarting. |
| Outage and retry | With the app and mailboxes unreachable, classic reopened history. A follow-up queued in modern survived a full restart and arrived once after reconnection. An independent reader found the public discussion and no private test text or invitations in the checked public blocks. This checks only known markers. |
| Switch, logout and return | After a switch to an imported signer, the earlier author’s queued follow-up stayed paused through logout, reboot and a polling interval. The inbox revealed no previous contact or preview. **Open inbox and resume delivery** restored the original thread and retried the message. Both queues ended empty. |
| Update and rollback | Both phones reopened history after an app update and again offline. Serving the ordinary build on the same origin removed private tabs and rejected old links even offline. Reinstalling the experiment restored history without enrollment. Rollback alone leaves the device, route and stored messages in place. |
| Failed downloads | A missing runtime in modern and a missing private panel in classic left public replies usable. When service returned, **Refresh the page to update** restored setup with one tap. |
| Navigation and touch | Safari Back returned to the list. Reopening kept sent messages and discarded the in-memory draft. The host selector, invitation field and enable button measured 45 points high on both screen sizes. The unread link responded eight points above and below its center. |
| Setup | The last pair used Seedit `9fb9cd71`. The first node status check timed out once. Reopening Settings showed the correct saved address online without a second submit. Both unread links, acceptance and reply worked. The final scan covered both public profiles and 27 blocks. |

An eighth pair repeated the exchange on PR revision `bd74dbb6` after the publication and cleanup changes. The 13 mini sent from a signed post while the 17e was shut down. The 17e accepted and replied with the mini shut down. Both unread links opened the right thread. The profile Message buttons measured 73 × 45 points in classic and 93 × 45 in modern. Tapping near each lower edge reopened the same conversation. Both mailboxes ended empty. The reader checked 27 public blocks and found none of the private test strings. This run preceded the later changes to two-tab selection, device updates and interrupted deletion.

**Use regular tabs in separate disposable browser profiles.** Safari Private Browsing opened a different author and a fresh setup form. Returning to the original browser profile restored the conversation. If the app unexpectedly requests an invitation, check the selected profile and address before proceeding.

## Local measurements on 29 and 30 December 2026

Seedit's `perf:startup-bytes` measures HTML and startup assets. The comparison uses Seedit `9fb9cd71`, which includes the shared account client and defaults to Forge. These runs used an isolated full node and disposable keys. The [M0 reference](https://github.com/bitsocialnet/bitsocial-chat/blob/fb419e95cf475db9df77d3d9cac9cff9b02a785b/prototypes/native-dm/RESULTS.md) used an older Seedit revision.

| Build | Raw startup bytes | Gzip |
| --- | ---: | ---: |
| M0 reference | 2,144,670 | 650.0 KiB |
| Seedit before M2 | 2,170,582 | 661.9 KiB |
| M2 flag unset | 2,173,479 | 663.4 KiB |
| M2 enabled | 2,176,800 | 664.6 KiB |

The ordinary build added 2,897 raw startup bytes to the same Seedit base. The opt-in build added 6,218. Both stayed below the 2,177,008-byte ceiling with React Compiler active. The opt-in build has only 208 bytes of headroom on this revision. Recheck both builds when integrating new Seedit changes. The three deferred SDK files totaled 1,560,773 bytes raw and 496,847 bytes gzipped, compared with 490,048 gzipped for M0's standalone client. Serve compressed assets.

The startup check excludes translation downloads. Both builds share the same 49 new strings. With Node 24.24.0 and `gzipSync` at its default compression level, the extra cost per language ranged from 878 to 1,274 bytes gzipped across 35 locales. English added 878 bytes and Italian added 1,042.

Before pinning the client, the 19 production browser checks passed on both `670537ef` and `9fb9cd71`. The newer revision also passed three checks with an unmodified sibling tab. Across 27 exchanges, a separate reader verified the signed public discussion and the tests checked 849 public blocks for private message text and invitation codes. These are local results with known test strings. A mailbox host still sees the participants.

In Chromium at 375 px wide, 4× CPU slowdown, 1.6 Mbps down and 150 ms latency, the time to open Messages depended on whether Seedit had finished creating the account. Each row is the median of three fresh modern sessions. A page observer timed the appearance of the invitation field on the first visit. The test runner timed the return visit.

| When Messages opened | First setup field | Return visit |
| --- | ---: | ---: |
| During account initialization | 6.58 s | 67 ms |
| After account initialization and network idle | 365 ms | 58 ms |

Both interfaces now show a loading status while the first account is being created. Neither visit fetched messaging WASM. These measurements used compressed assets on loopback with no external peers. They cover opening setup, not delivery latency.

## Before expanding the experiment

Keep the public flag off. The automated checks exercise local transport, generated identities and both interfaces. The [private pilot guide](native-dm-pilot.md) covers consent, an isolated setup, prompts, stop conditions and cleanup. Human interest, repeat use, remote operator reliability, recovery and production Forge behavior are still open questions.
