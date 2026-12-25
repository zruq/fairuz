import { describe, expect, it } from 'vite-plus/test';
import { isPermitted } from './permissions.ts';

describe('isPermitted', () => {
  it('allows what the app uses', () => {
    for (const permission of ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']) {
      expect(isPermitted(permission, true), permission).toBe(true);
    }
    // Electron never says that saving a picture comes from the page.
    expect(isPermitted('fileSystem', false)).toBe(true);
  });

  it('refuses the rest, and frames the clipboard', () => {
    for (const permission of ['media', 'geolocation', 'notifications', 'display-capture', 'hid']) {
      expect(isPermitted(permission, true), permission).toBe(false);
    }
    expect(isPermitted('clipboard-read', false)).toBe(false);
  });
});
