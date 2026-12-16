import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync, readdirSync } from 'fs';
import fetch from 'node-fetch';

const dirname = path.join(path.dirname(fileURLToPath(import.meta.url)));
const changelogPath = path.join(dirname, '..', 'CHANGELOG.md');
const version = JSON.parse(readFileSync(path.join(dirname, '..', 'package.json'), 'utf8')).version;

// `# [0.6.0](compareUrl) (2026-09-16)`, or the same heading without the compare link
const releaseHeadingRegex = /^#{1,4}\s+(?:\[([^\]]+)\]\([^)]*\)|([^\s([]+))\s+\(\d{4}-\d{2}-\d{2}\)\s*$/;

// Read the notes from the committed CHANGELOG.md instead of regenerating them. The changelog's
// prose is hand-maintained after generation (the rebrand rewrote plebbit naming out of it), so a
// fresh conventional-changelog run would publish the raw commit subjects and undo those edits.
const readTopReleaseSection = () => {
  const lines = readFileSync(changelogPath, 'utf8').split('\n');
  const start = lines.findIndex((line) => releaseHeadingRegex.test(line));
  if (start === -1) throw new Error(`${changelogPath} has no release heading`);

  const heading = lines[start].match(releaseHeadingRegex);
  const topVersion = heading[1] || heading[2];
  if (topVersion !== version) {
    throw new Error(`${changelogPath} starts at ${topVersion} but package.json is ${version}; run \`yarn changelog\` first`);
  }

  const offset = lines.slice(start + 1).findIndex((line) => releaseHeadingRegex.test(line));
  const end = offset === -1 ? lines.length : start + 1 + offset;
  return lines.slice(start, end).join('\n');
};

const releaseChangelog = readTopReleaseSection().trim().replace(/\n\n+/g, '\n\n');

// discover artifacts
const distDir = path.join(dirname, '..', 'dist');
let files = [];
try {
  files = readdirSync(distDir);
} catch {}

// The release workflow's finalize job stages every asset in dist; fall back to the tag's GitHub release assets when dist is empty.
const getReleaseAssetNames = async () => {
  try {
    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPOSITORY; // owner/repo
    const tag = process.env.GITHUB_REF_NAME || `v${version}`;
    if (!token || !repo || !tag) return [];
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'seedit-release-notes',
        'X-GitHub-Api-Version': '2022-11-28',
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.assets || []).map((a) => a.name).filter(Boolean);
  } catch (e) {
    return [];
  }
};

if (!files.length) {
  files = await getReleaseAssetNames();
}

const linkTo = (file) => `https://github.com/bitsocialnet/seedit/releases/download/v${version}/${file}`;
const has = (s, sub) => s.toLowerCase().includes(sub);
const isArm = (s) => has(s, 'arm64') || has(s, 'aarch64');
const isX64 = (s) => has(s, 'x64') || has(s, 'x86_64') || !isArm(s);

// buckets
const androidApk = files.find((f) => f.endsWith('.apk'));
const htmlZip = files.find((f) => f.includes('seedit-html') && f.endsWith('.zip'));

const linux = files.filter((f) => f.endsWith('.AppImage'));
const mac = files.filter((f) => f.endsWith('.dmg'));
const win = files.filter((f) => f.toLowerCase().endsWith('.exe'));

const linuxArm = linux.find(isArm);
const linuxX64 = linux.find(isX64);
const macArm = mac.find(isArm);
const macX64 = mac.find(isX64);

const winSetupX64 = win.find((f) => has(f, 'setup') && isX64(f));
const winPortableX64 = files.find((f) => has(f, 'portable') && f.toLowerCase().endsWith('.zip') && isX64(f));

// small section builder without push()
const section = (title, lines) => {
  const body = lines.filter(Boolean).join('\n');
  return body ? `### ${title}\n${body}` : '';
};

const macSection = section('macOS', [
  macArm && `- Apple Silicon (arm64): [Download DMG](${linkTo(macArm)})`,
  macX64 && `- Intel (x64): [Download DMG](${linkTo(macX64)})`,
  mac.length > 0 &&
    `- If macOS shows "seedit.app is damaged and can't be opened. You should move it to the Trash.", run this in Terminal to fix it: \`xattr -dr com.apple.quarantine "/Applications/seedit.app"\` then open the app again.`,
]);

const winSection = section('Windows', [
  winSetupX64 && `- Installer (x64): [Download EXE](${linkTo(winSetupX64)})`,
  winPortableX64 && `- Portable (x64): [Download ZIP](${linkTo(winPortableX64)}), extract it and run seedit.exe`,
  win.length > 0 &&
    `- If Windows shows "Windows protected your PC" (SmartScreen), click "More info" then "Run anyway". To permanently allow, right-click the .exe → Properties → check "Unblock", or run in PowerShell: \`Unblock-File -Path .\\path\\to\\file.exe\`.`,
]);

const linuxSection = section('Linux', [
  linuxArm && `- AppImage (arm64): [Download](${linkTo(linuxArm)})`,
  linuxX64 && `- AppImage (x64): [Download](${linkTo(linuxX64)})`,
]);

const androidSection = section('Android', [androidApk && `- APK: [Download](${linkTo(androidApk)})`]);

const htmlSection = section('Static HTML build', [htmlZip && `- seedit-html (zip): [Download](${linkTo(htmlZip)})`]);

const downloads = [macSection, winSection, linuxSection, androidSection, htmlSection].filter(Boolean).join('\n\n');

const releaseBody = `This release brings Reddit-style post cards to the modern interface, posts with several images, videos or audio files, a moderator approval queue that notifies authors, crossposting, search by address or CID, and YouTube links that play in place.

- Web app: https://seedit.app
- Decentralized web app via IPFS/IPNS gateways (works on any browser): [seedit.eth.limo](https://seedit.eth.limo), [seedit.eth.link](https://seedit.eth.link), [dweb.link/ipfs.io](https://dweb.link/ipns/seedit.eth)
- Decentralized web app via IPFS node you run: https://seedit.eth (works on [Freedom Browser](https://freedom.baby/) or [Brave Browser](https://brave.com/), or use [IPFS Companion](https://docs.ipfs.tech/install/ipfs-companion/#prerequisites))

## Downloads

> **Desktop community hosts** with databases older than version 53 should stop all apps sharing the node and [back up the entire PKC data directory](https://github.com/bitsocialnet/seedit/blob/master/README.md#downloads) before installing or launching the update. On Windows, Setup.exe can launch the app automatically. The migration to database version 53 permanently removes some records, including old-format posts and all their replies on databases older than version 52. On databases older than version 50, records signed for a different .eth name and their replies are also removed, ending any bans imposed by those moderation records. For databases older than version 37, follow the extra step in the linked instructions first.

${downloads}

## Changes

${releaseChangelog}`;

console.log(releaseBody);
