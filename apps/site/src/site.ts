/**
 * Where the site is. This is the only place that says it. Links between the pages work at any
 * address; the sitemap, the canonical links and the picture for shared links need this one.
 */
export const ADDRESS = 'https://fairuz.app';

export const REPO = 'https://github.com/zruq/fairuz';
/**
 * What a release has, by the names that `artifactName` in `apps/desktop/electron-builder.yml`
 * gives them. `scripts/check-release.ts` stops a release that lacks one of them.
 */
export const FILES = {
  exe: 'Fairuz-win-x64.exe',
  mac: 'Fairuz-mac-arm64.dmg',
  macIntel: 'Fairuz-mac-x64.dmg',
  deb: 'Fairuz-linux-amd64.deb',
  appImage: 'Fairuz-linux-x86_64.AppImage',
};
/** What the buttons fetch. The one for Windows is from the Microsoft Store. */
export type File = 'windows' | Exclude<keyof typeof FILES, 'exe'>;
export const SYSTEMS = ['windows', 'mac', 'linux'] as const;
export type System = (typeof SYSTEMS)[number];
export const SYSTEM_NAMES: Record<System, string> = {
  windows: 'Windows',
  mac: 'Mac',
  linux: 'Linux',
};
/** Where there are two, only somebody themselves can say which is right. */
export const FILES_FOR: Record<System, File[]> = {
  windows: ['windows'],
  mac: ['mac', 'macIntel'],
  linux: ['deb', 'appImage'],
};
/** What somebody types into a terminal while they set Fairuz up, or work on it. */
export const LINES = {
  deb: `sudo apt install ./${FILES.deb}`,
  appImage: `chmod +x ${FILES.appImage} && ./${FILES.appImage}`,
  openCode: 'opencode auth login',
  /** Starts the program behind Gemini. */
  antigravity: 'agy',
  /** For whoever changes something. `;` and not `&&`, which the older terminal of Windows lacks. */
  clone: `git clone ${REPO}.git`,
  install: 'cd fairuz; pnpm install',
  start: 'pnpm dev --user-data-dir="$HOME/fairuz-try"',
};
/** All that somebody has in Fairuz (`docs/architecture.md`), for whoever has removed the app already. */
export const FOLDERS = {
  windows: '%USERPROFILE%\\Fairuz',
  exe: '%LOCALAPPDATA%\\Fairuz',
  mac: '~/Library/Application Support/Fairuz',
  linux: '~/.config/Fairuz',
};
/**
 * Straight to the file, so that nobody has to find it at GitHub. It is that of the newest release;
 * GitHub leaves out drafts and prereleases, and answers “Not Found” when there is nothing else.
 */
const released = (file: keyof typeof FILES) => `${REPO}/releases/latest/download/${FILES[file]}`;
/**
 * A small program that Microsoft makes and signs for each app in its Store, so Windows doesn't warn about
 * it. It installs Fairuz and opens it:
 * https://learn.microsoft.com/windows/apps/distribute-through-store/how-to-use-store-web-installer-for-distribution
 */
const FROM_STORE = 'https://get.microsoft.com/installer/download/9PFX9DD6MGHR';
/** Its page there. With `mode`, the button on it opens the Store, and doesn't fetch the same program. */
export const STORE = 'https://apps.microsoft.com/detail/9PFX9DD6MGHR?mode=full';
export const download = (file: File) => (file === 'windows' ? FROM_STORE : released(file));
/** For whoever wants nothing from the Store. */
export const EXE = released('exe');
/** For whoever writes a plugin, a person or an AI. */
export const PLUGIN_GUIDE = `${REPO}/blob/main/plugins/AGENTS.md`;
/** The same without anything around it, as an AI reads it. */
export const PLUGIN_GUIDE_RAW =
  'https://raw.githubusercontent.com/zruq/fairuz/main/plugins/AGENTS.md';
export const ISSUES = `${REPO}/issues`;
/** For whoever has no account at GitHub. */
export const CONTACT = 'hello@fairuz.app';
/** The account of whoever makes it, as in the app (`report-dialog.tsx`). */
export const X = 'https://x.com/z4uqv';
