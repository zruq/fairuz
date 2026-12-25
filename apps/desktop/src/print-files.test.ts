import { describe, expect, it } from 'vite-plus/test';
import { addressIn, fileAt } from './print-files.ts';

const files = { 'text/a b#1.xhtml': { name: 'f0', type: 'text/html' } };

describe('files of a book being printed', () => {
  it('are found at their address, however they are called', () => {
    const address = addressIn('book', 'text/a b#1.xhtml');
    expect(address).toBe('fairuz-print://book/text/a%20b%231.xhtml');
    expect(fileAt(files, address)?.name).toBe('f0');
    expect(fileAt(files, `${address}#place`)?.name).toBe('f0');
  });

  it('are the only ones that answer', () => {
    for (const path of ['text/b.xhtml', '../f0', 'constructor', '%E0%A4%A']) {
      expect(fileAt(files, `fairuz-print://book/${path}`)).toBeUndefined();
    }
  });
});
