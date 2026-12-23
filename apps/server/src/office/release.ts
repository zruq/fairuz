/**
 * The LibreOffice that Fairuz sets up. Its files and their checksums are what the makers publish
 * (as of 2026-12-22), kept here so that nothing but these exact files is ever unpacked.
 */
export const RELEASE = { version: '26.8.4', build: '26.8.4.1' };

/**
 * The oldest that may open a learner's files. Before it, a crafted file could bring in others from
 * the same computer, or call out to the web (CVE-2026-104815, -5202 and -63271, as of 2026-12-22).
 */
export const OLDEST_SAFE = [26, 8, 3];

export interface ReleaseFile {
  /** Below the folder of the release; `{v}` is its version. */
  path: string;
  sha256: string;
  bytes: number;
}

const FILES: Record<string, ReleaseFile> = {
  'linux-x64': {
    path: 'deb/x86_64/LibreOffice_{v}_Linux_x86-64_deb.tar.gz',
    sha256: '85f94dd96f82406b84270e3818666ef3a906a5963105fcf4c8e7724d3e6bff75',
    bytes: 222_768_289,
  },
  'linux-arm64': {
    path: 'deb/aarch64/LibreOffice_{v}_Linux_aarch64_deb.tar.gz',
    sha256: '8e9b795a09cd27ada8c588e2427485b6fa69d2bd672a733f0811e798b949bc86',
    bytes: 210_465_428,
  },
  'darwin-x64': {
    path: 'mac/x86_64/LibreOffice_{v}_MacOS_x86-64.dmg',
    sha256: 'c0600e14f6bc3187b4edeacb770ddbfd6d63ed9f5b8ce27581e9b02e139ce946',
    bytes: 311_893_504,
  },
  'darwin-arm64': {
    path: 'mac/aarch64/LibreOffice_{v}_MacOS_aarch64.dmg',
    sha256: 'f12ba7fd6704a3c18b0db57aeccdb6b2e7f5dd324226450866ac2c5ceaf0c5ae',
    bytes: 300_784_028,
  },
  'win32-x64': {
    path: 'win/x86_64/LibreOffice_{v}_Win_x86-64.msi',
    sha256: 'ee44cbdb322e78eb730ccc4f6a3363443f71918b8ac7970dd3297a44da4588db',
    bytes: 376_360_960,
  },
  'win32-arm64': {
    path: 'win/aarch64/LibreOffice_{v}_Win_aarch64.msi',
    sha256: '87def4bd1dd8ad78cd7db9e0e16e0ee0e0035232afbca424668279a959c1e1d0',
    bytes: 362_225_664,
  },
};

export const releaseFile = (
  platform: string = process.platform,
  arch: string = process.arch,
): ReleaseFile | null => FILES[`${platform}-${arch}`] ?? null;

/** Where a file is: among the current releases, and later in the archive, which keeps them all. */
export function releaseAddresses({ path }: ReleaseFile): string[] {
  const { version, build } = RELEASE;
  return [
    `https://download.documentfoundation.org/libreoffice/stable/${version}/${path.replace('{v}', version)}`,
    `https://downloadarchive.documentfoundation.org/libreoffice/old/${build}/${path.replace('{v}', build)}`,
  ];
}
