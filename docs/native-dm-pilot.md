# Private pilot for Seedit messages

Can two people who meet on a public post continue privately when one is away? Start with two consenting volunteers, two disposable browser profiles and one facilitator on a trusted computer. Allow about 30 minutes. Use the [experimental build](native-dm-alpha.md) with one author per mailbox. Keep the public release disabled.

## What to agree on first

Read this before creating either profile. Wait for a clear yes from each person.

> This is a private test of experimental software. We will use new accounts and made-up text. Enabling messages publishes your test address and mailbox on the isolated test network. The operator can see which accounts communicate and when. The browser stores test messages and the mailboxes temporarily hold encrypted copies. Anyone using the browser profile can read its messages. Clearing the profile loses the device and history. You can decline, skip a task or stop at any point. We will discard both browser profiles and the temporary servers’ data after the test. May we run the test and retain only anonymous counts of which steps worked?

Do not use a personal account, email, password, real conversation, existing browser profile or synced clipboard. Use separate, unsynced browser profiles with extensions, password saving and screen recording off. Two tabs in one profile share an identity. The operator controls the computer and the full node. This arrangement is only suitable for a supervised session with mutual trust.

## Operator setup

1. Use Node 24, Corepack and the [pinned client and prerequisites](native-dm-alpha.md#build-a-local-alpha). In the sibling Bitsocial Chat checkout run `cd prototypes/native-dm && ./verify-m1.sh` once. It prepares the offline PKC test node, mailbox dependencies and WASM. Use a clean checkout at the pinned revision or one with identical server and node sources.
2. From Seedit, run the following. Keep the two variables scoped to the build. Neither contains a secret.

   ```sh
   ./scripts/prepare-native-dms.sh
   VITE_EXPERIMENTAL_NATIVE_DMS=true \
   VITE_DM_MAILBOX_ORIGINS=http://127.0.0.1:18787,http://127.0.0.1:18788 \
     corepack yarn build --outDir .cache/build-m2
   node scripts/load-perf/startup-bytes.mjs --build .cache/build-m2
   node scripts/native-dm/pilot.mjs
   ```

3. Keep the terminal open. Do not start a second pilot or the automated verifier while these ports are in use. The launcher prints a loopback URL and a private temporary directory. It starts an offline Kubo repository, an authenticated test node and two SQLite mailboxes. It serves only the app. There is no test-control endpoint. Do not tunnel these ports, use the automated verifier as a pilot server or share the directory.
4. Open the printed settings URL in each profile. Let the account finish initializing. The facilitator enters the WebSocket URL from `operator.txt` under **Full node WebSocket RPC URL**. Save, wait for the reload and verify that the same value remains and the node is online. This URL grants full test-node access. Keep it private. Avoid the public hosted signup flow.
5. In profile A use modern Seedit. For B use the same origin with `/?ui=old#/inbox/messages` for classic. On each, open **Inbox → Messages**. Match the first line of `A-modern.txt` or `B-classic.txt` to the host before entering its second line. Codes are reusable host credentials, including for revocation. Enter each only at its matching host. Keep both files with the facilitator. Keep Seedit visible for automatic retries. Wait for an empty inbox. If confirmation stalls, retry on that same host and use **Update profile** if offered.
6. Use the address shown during B’s setup to have B make a short public post on their own test profile. The direct submit route on the pilot origin is `/?ui=modern#/s/<B-author-address>/submit`. Return B to classic afterwards. Open the actual post link for A in modern Seedit. Close all B windows and keep the browser profile. Count setup problems separately from the discovery tasks.

## Tasks to read aloud

Use the prompts in order. Keep the next step hidden, allow the person to decline contact and record when help was needed. Avoid pointing out the controls being tested.

| Who | Prompt |
| --- | --- |
| A | “You have a question for the person who wrote this post. How would you ask without making it public? Use a made-up detail. What does the status tell you?” |
| B | After A closes Seedit, reopen B on the public post. “You’ve come back to this discussion. What’s new? What could you do about it?” |
| B | “What would happen if you didn’t want this contact? If you want to reply, send a fictional answer.” |
| A | Reopen A on the post. “How would you find out whether there’s a reply? Who else could see this conversation?” |
| Both | “What would you expect to happen if you cleared the site or switched phones? Would you choose to use this again?” |

If both agree, have one block the other, then have the other try one harmless follow-up. Confirm it stays out of the blocked inbox. Check the public post and both profiles for private text or a new link to the other participant. A published mailbox address is expected.

## Record, stop and clean up

Record only aggregate counts. Distinguish an unprompted success, a success with help, a declined task and a technical failure. Completing a task after guidance counts as assisted. Ask about repeat use only if there was a later opportunity to return voluntarily.

| Observation | Count |
| --- | --- |
| Consented / completed setup | / |
| Found private contact without help / needed help | / |
| Understood the storage receipt / mistook it for a read receipt | / |
| Noticed a request unaided / missed it | / |
| Chose to reply / ignored or declined | / |
| Found the reply / understood loss of local history | / |
| Unwanted contact / safety stops | / |

Keep no names, account addresses, contact pairs, messages, credentials, screenshots, recordings, traffic logs or raw bug reports. Stop immediately for a wrong recipient, public disclosure, an earlier account's visible history, delivery through a block, use of a real account or any withdrawal of consent. Stop the launcher, discard the profiles and record only the failure category. Reproduce independently with synthetic data before another session.

On normal completion, use **Inbox settings → Disable private messages** on each original device with its own code while the node is running. Wait for the revocation to finish before logging out. Check that the conversation disappears. If an earlier local account returns, it should stay paused until explicitly reopened. Then close all windows, delete both disposable browser profiles and clear the clipboard. Press Ctrl-C in the terminal. Check that the printed directory is gone and the app and mailboxes have stopped. If the launcher was forcibly killed, inspect and remove only this session’s temporary files after its processes stop. Server cleanup cannot clear a browser, exported copies or another person's device.

Review the counts before another pair. A missed request or a confused storage receipt is a reason to adjust the UI and repeat the exercise. A successful session does not justify enabling DMs by default. The software is unaudited and this pilot does not test independent remote operators, real-world reliability or recovery.

## If using a physical iPhone later

Loopback on a phone reaches the phone itself. Use a separately authorized private deployment with a dedicated HTTPS app origin, restricted network access, two explicit trusted HTTPS mailbox origins and a reachable private profile service. Prepare each disposable author's running owner profile first. Automatic creation is restricted to a single local loopback node. Keep the privileged fixture RPC, test-control routes, personal credentials and request logging out of that deployment. Test access restrictions and shutdown before inviting anyone.
