import { vi } from 'vite-plus/test';

/**
 * `vi.waitFor` gives up after a second, which is too few while the machine is busy. Unlike that of
 * `expect.poll`, no setting changes it, so this does before the tests of a file.
 */
const { waitFor } = vi;
vi.waitFor = (look, options) =>
  waitFor(look, typeof options === 'number' ? options : { timeout: 10_000, ...options });
