#!/usr/bin/env bash
# Build the pinned, unpublished M1 client offline from a sibling checkout.
# No npm package, registry publication, remote script or author key is needed.
set -euo pipefail
cd "$(dirname "$0")/.."
repo=${BITSOCIAL_CHAT_REPO:-../bitsocial-chat}
revision=$(cat scripts/native-dm/revision)
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid Bitsocial Chat revision" >&2; exit 1; }
prefix=prototypes/native-dm
dest=.cache/native-dm
echo "Preparing native DMs from $repo at $revision"
git -C "$repo" cat-file -e "$revision^{commit}"
mkdir -p "$dest"
# An interrupted preparation must not leave the previous client marked ready.
printf 'building\n' > "$dest/revision"
git -C "$repo" archive "$revision" "$prefix"/{Cargo.toml,Cargo.lock,src,web,scripts/build-web.sh} | tar -xf - --strip-components=2 -C "$dest"
# Reuse the pinned bindgen tool if the M1 checks have already installed it.
export PATH="$(cd "$repo" && pwd)/$prefix/target/tools/bin:$PATH"
(cd "$dest" && ./scripts/build-web.sh)
cat > "$dest/native-dm-sdk.mjs" <<'JS'
import init from './pkg/bitsocial_chat_m0.js'
import { verifyRoute } from './web/mail-protocol.mjs'
import { discover } from './web/mail-transport.mjs'

// The M1 client also calls init at import. Initialize once before importing it.
export async function load() {
  await init()
  const { mailboxClient } = await import('./web/mail-client.mjs')
  return { mailboxClient, verifyRoute, discover }
}
JS
printf '%s\n' "$revision" > "$dest/revision"
