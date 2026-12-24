import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { ProfileService } from './profile-service.ts';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fairuz-profile-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('ProfileService', () => {
  it.each([true, false])('saves edit after edit (on disk: %s)', (persistToDisk) => {
    const profile = new ProfileService(join(dir, 'profile.md'), { persistToDisk });
    const first = profile.updateProfile('One', profile.getProfile().version);
    expect(first).toEqual(profile.getProfile());
    const second = profile.updateProfile('Two', first.version);
    expect(second.version).not.toBe(first.version);
    expect(profile.getProfile().content).toBe('Two\n');
  });

  it('refuses to overwrite a note that was edited elsewhere', () => {
    const file = join(dir, 'profile.md');
    const profile = new ProfileService(file);
    const opened = profile.updateProfile('Mine', profile.getProfile().version);
    writeFileSync(file, 'Edited in another app\n');
    expect(() => profile.updateProfile('Mine, longer', opened.version)).toThrow(
      expect.objectContaining({ notice: expect.objectContaining({ code: 'profile_changed' }) }),
    );
    expect(readFileSync(file, 'utf8')).toBe('Edited in another app\n');

    profile.updateProfile('Mine, longer', profile.getProfile().version);
    expect(readFileSync(file, 'utf8')).toBe('Mine, longer\n');
  });
});
