import { BlockList, isIP } from 'node:net';

/** Addresses that lead nowhere but this computer and the network around it. */
const NEARBY = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  NEARBY.addSubnet(address, bits, 'ipv4');
}
for (const [address, bits] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  NEARBY.addSubnet(address, bits, 'ipv6');
}

/** Whether an IP address belongs to this computer or the network it is on. */
export function isNearby(address: string): boolean {
  const mapped = /^::ffff:(\d+(?:\.\d+){3})$/i.exec(address)?.[1];
  const plain = mapped ?? address;
  const version = isIP(plain);
  return version > 0 && NEARBY.check(plain, version === 6 ? 'ipv6' : 'ipv4');
}

export interface Network {
  /** The IP addresses of a host. Fails when this computer cannot look it up. */
  resolve(host: string): Promise<string[]>;
  usesProxy(url: string): Promise<boolean>;
}

/**
 * What a page may ask for: nothing around this computer, which the learner can reach and the site
 * could not. The page they want may be there itself, on their school's network or this computer.
 */
export function guardOf(page: string, network: Network): (url: string) => Promise<boolean> {
  const hostOf = (url: string) => new URL(url).hostname.replace(/^\[|\]$/g, '');
  const whereIs = async (host: string) => {
    const addresses = await network.resolve(host).catch(() => []);
    if (addresses.length === 0) return 'unknown';
    const nearby = addresses.filter(isNearby).length;
    return nearby === 0 ? 'far' : nearby === addresses.length ? 'nearby' : 'both';
  };
  const pageHost = hostOf(page);
  let pageStarts: ReturnType<typeof whereIs> | undefined;

  return async (url) => {
    if (/^(?:data|blob):/.test(url)) return true;
    if (!/^(?:https?|wss?):/.test(url)) return false;
    const host = hostOf(url);
    const start = host === pageHost ? await (pageStarts ??= whereIs(host)) : null;
    if (start === 'nearby') return true;
    // Asked each time, of the page's own host too: a name can lead elsewhere from one moment to the
    // next, and a site may do that on purpose.
    const now = await whereIs(host);
    if (now === 'far') return true;
    // Some networks leave looking up names to their proxy.
    return start === 'unknown' && now === 'unknown' && network.usesProxy(url);
  };
}
