import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

/**
 * The uninstaller for Windows asks whether what somebody has in Fairuz should go, and the AI tools that
 * Fairuz installed. What it does then was tried by hand, under Wine; this keeps it from deleting more.
 */
const read = (path: string) => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');
const script = read('resources/installer.nsh').replaceAll(/^\s*;.*$/gmu, '');

describe('Uninstalling on Windows', () => {
  it('knows each tool that Fairuz can install on Windows by the name it is noted under', () => {
    const asked = [...script.matchAll(/!insertmacro offerToRemove (\w+) /gu)].map(([, cli]) => cli);
    const vendors = read('../server/src/providers/setup-service.ts')
      .split(/^ {4}cli: /mu)
      .slice(1)
      .filter((vendor) => !vendor.includes('windowsUrl: null'))
      .map((vendor) => /^'(\w+)'/u.exec(vendor)?.[1]);
    expect(new Set(asked)).toEqual(new Set(vendors));
    for (const cli of asked) expect(script).toContain(`!macro removeRestOf_${cli} REST\n`);
  });

  it('deletes these folders and no others, such as the ones of an AI with chats and the sign-in', () => {
    expect(
      [...script.matchAll(/!insertmacro deleteFolder (.*)/gu)].map(([, folder]) => folder),
    ).toEqual([
      '"${REST}"',
      '"${REST}"',
      String.raw`"$LOCALAPPDATA\Fairuz"`,
      String.raw`"$LOCALAPPDATA\fairuz-updater"`,
    ]);
    const rests = [...script.matchAll(/!insertmacro offerToRemove .* ("[^"]*")\n/gu)];
    expect(rests.map(([, rest]) => rest)).toEqual([
      String.raw`"$3\claude"`,
      String.raw`"$3\packages\standalone"`,
      String.raw`"$LOCALAPPDATA\agy\bin\agy.exe"`,
    ]);
  });

  it('does not go through links to folders', () => {
    expect(script).not.toMatch(/RMDir +\/r/iu);
  });

  it('keeps everything unless somebody says yes', () => {
    const questions = [...script.matchAll(/MessageBox (\S*MB_YESNO\S*)/gu)].map(([, how]) => how);
    expect(questions).toHaveLength(2);
    for (const how of questions) expect(how).toContain('MB_DEFBUTTON2');
    expect(/!macro deleteData\n([\s\S]*?)!macroend/u.exec(script)?.[1]).toMatch(
      /^\s*\$\{if\} \$2 == "delete"\n[\s\S]*\$\{endIf\}\s*$/u,
    );
  });

  it('asks nobody during an update, and deletes nothing', () => {
    const uninstall = /!macro customUnInstall\n([\s\S]*?)!macroend/u.exec(script)?.[1];
    expect(uninstall).toMatch(
      /^\s*\$\{ifNot\} \$\{isUpdated\}[\s\S]*askWhatElseGoes\s*\$\{endIf\}\s*$/u,
    );
  });
});
