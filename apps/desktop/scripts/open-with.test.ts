import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

/**
 * Fairuz is under Open With and never takes files over from another app for them. What the packages do with
 * these settings was tried by hand, on Ubuntu and under Wine; this keeps the settings from drifting.
 */
const read = (path: string) =>
  readFileSync(resolve(import.meta.dirname, '..', path), 'utf8').replaceAll(/^\s*[#;].*$/gmu, '');
const config = read('electron-builder.yml');

describe('Open With', () => {
  it('uses no option of the builder that takes files over', () => {
    expect(config).not.toMatch(/fileAssociations|mimeTypes|MimeType/u);
  });

  it('is only another app for them on a Mac', () => {
    expect(config.match(/LSItemContentTypes: .*/gu)).toEqual([
      'LSItemContentTypes: [com.adobe.pdf]',
      'LSItemContentTypes: [org.idpf.epub-container]',
    ]);
    expect(config.match(/LSHandlerRank: .*/gu)).toEqual([
      'LSHandlerRank: Alternate',
      'LSHandlerRank: Alternate',
    ]);
  });

  it('comes last on Linux, in an entry that is no second icon', () => {
    expect(config).toContain(
      'resources/open-with.desktop=/usr/share/applications/zz.app.fairuz.Fairuz.open-with.desktop',
    );
    const entry = read('resources/open-with.desktop');
    expect(entry).toContain('MimeType=application/pdf;application/epub+zip;\n');
    expect(entry).toContain('NoDisplay=true\n');
    expect(entry).toContain('InitialPreference=0\n');
    // Where the deb puts it.
    const [, product] = /^productName: (.*)$/mu.exec(config)!;
    const [, name] = /executableName: (.*)$/mu.exec(config)!;
    expect(entry).toContain(`Exec=/opt/${product}/${name} %U\n`);
  });

  it('writes no default on Windows, and deletes no key that others may use', () => {
    const script = read('resources/installer.nsh');
    const keysOfAll = String.raw`"Software\Classes\.${'${EXT}'}`;
    const lines = script.split('\n').filter((line) => line.includes(keysOfAll));
    expect(lines.map((line) => line.trim().split(' ')[0])).toEqual([
      'WriteRegNone',
      'DeleteRegValue',
      '!insertmacro',
      '!insertmacro',
    ]);
    expect(lines[0]).toContain(String.raw`\OpenWithProgids" "Fairuz.${'${EXT}'}"`);
    // It is about values as well, which `/ifempty` does not look at.
    expect(script.match(/\/ifempty/gu)).toHaveLength(1);
    expect(script).toMatch(
      /EnumRegValue[^\n]*\n\s*\$\{if\} \$\{Errors\}\n\s*DeleteRegKey \/ifempty/u,
    );
  });
});
