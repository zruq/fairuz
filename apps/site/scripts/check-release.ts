/**
 * `node check-release.ts <folder>`: whether a release has every file that the website links to. The
 * buttons go straight to the newest one, so without it they would lead to “Not Found”.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { FILES } from '../src/site.ts';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('Usage: check-release.ts <folder>');

const missing = Object.values(FILES).filter((name) => !existsSync(join(folder, name)));
if (missing.length > 0) {
  throw new Error(`The website links to ${missing.join(', ')}, which this release does not have`);
}
