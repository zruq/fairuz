import { describe, expect, it } from 'vite-plus/test';
import { buildLoginPathEnv, cliSpawnCommand } from './cli-env.ts';

describe('cliSpawnCommand', () => {
  it('runs executables directly', () => {
    expect(cliSpawnCommand('/usr/local/bin/claude', ['-p', 'a "b"'], 'linux')).toEqual({
      command: '/usr/local/bin/claude',
      args: ['-p', 'a "b"'],
      windowsVerbatimArguments: false,
    });
    expect(cliSpawnCommand('C:\\Tools\\codex.exe', ['app-server'], 'win32')).toEqual({
      command: 'C:\\Tools\\codex.exe',
      args: ['app-server'],
      windowsVerbatimArguments: false,
    });
  });

  it('runs a Windows .cmd launcher through cmd.exe with every argument escaped', () => {
    expect(
      cliSpawnCommand('C:/npm/codex.cmd', ['app-server', '{"a":1}', 'x & y'], 'win32', {
        ComSpec: 'C:\\Windows\\system32\\cmd.exe',
      }),
    ).toEqual({
      command: 'C:\\Windows\\system32\\cmd.exe',
      args: [
        '/d',
        '/s',
        '/c',
        '"C:\\npm\\codex.cmd ^"app-server^" ^"{\\^"a\\^":1}^" ^"x^ ^&^ y^""',
      ],
      windowsVerbatimArguments: true,
    });
  });

  it('escapes twice for npm’s node_modules/.bin shims, and falls back to cmd.exe', () => {
    const { command, args } = cliSpawnCommand(
      'C:\\proj\\node_modules\\.bin\\claude.cmd',
      ['a b'],
      'win32',
      {},
    );
    expect(command).toBe('cmd.exe');
    expect(args.at(-1)).toBe('"C:\\proj\\node_modules\\.bin\\claude.cmd ^^^"a^^^ b^^^""');
  });

  it('refuses multi-line arguments to a .cmd launcher instead of cutting them short', () => {
    expect(() => cliSpawnCommand('C:\\npm\\claude.cmd', ['line 1\nline 2'], 'win32')).toThrow(
      /multi-line/,
    );
    expect(cliSpawnCommand('/bin/claude', ['line 1\nline 2'], 'linux').args).toEqual([
      'line 1\nline 2',
    ]);
  });
});

describe.skipIf(process.platform === 'win32')('buildLoginPathEnv', () => {
  it('drops what Electron, an AppImage launcher and Fairuz set for themselves', () => {
    const appDir = '/tmp/.mount_FairuzAbc123';
    const env = buildLoginPathEnv(
      {
        HOME: '/home/learner',
        LANG: 'ar_MA.UTF-8',
        EMPTY: '',
        FAIRUZ_SESSION_TOKEN: 'secret',
        ELECTRON_RUN_AS_NODE: '1',
        CHROME_DESKTOP: 'fairuz.desktop',
        APPIMAGE: '/home/learner/Fairuz.AppImage',
        APPDIR: appDir,
        ARGV0: './Fairuz.AppImage',
        OWD: '/home/learner',
        PATH: `${appDir}:${appDir}/usr/sbin:/usr/bin:/bin`,
        // What AppRun builds from variables that were not set: only its own folders and gaps.
        LD_LIBRARY_PATH: `${appDir}/usr/lib:`,
        GSETTINGS_SCHEMA_DIR: `${appDir}/usr/share/glib-2.0/schemas:`,
        XDG_DATA_DIRS: `${appDir}/usr/share/::/usr/share/gnome:/usr/share/`,
        NOT_THE_MOUNT: `${appDir}-other/bin`,
      },
      [],
    );
    const { PATH, ...rest } = env;
    expect(rest).toEqual({
      HOME: '/home/learner',
      LANG: 'ar_MA.UTF-8',
      EMPTY: '',
      XDG_DATA_DIRS: '/usr/share/gnome:/usr/share/',
      NOT_THE_MOUNT: `${appDir}-other/bin`,
    });
    expect(PATH?.split(':').slice(0, 3)).toEqual(['/usr/bin', '/bin', '/home/learner/.local/bin']);
    expect(PATH).not.toContain(appDir);
  });

  it('keeps the learner’s own library path', () => {
    const env = buildLoginPathEnv(
      { APPDIR: '/tmp/.mount_x', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib:/opt/cuda/lib', PATH: '' },
      [],
    );
    expect(env.LD_LIBRARY_PATH).toBe('/opt/cuda/lib');
    expect(buildLoginPathEnv({ LD_LIBRARY_PATH: '/a::/b' }, []).LD_LIBRARY_PATH).toBe('/a::/b');
  });

  it('adds the login shell’s folders where that shell has them, and keeps the order Fairuz started with', () => {
    const nvm = '/home/learner/.nvm/versions/node/v24.0.0/bin';
    const first = (path: string, shell: string[], count = 3) =>
      buildLoginPathEnv({ HOME: '/home/learner', PATH: path }, shell)
        .PATH?.split(':')
        .slice(0, count);
    // From a desktop icon.
    expect(first('/usr/bin:/snap/bin', [nvm, '/usr/bin'])).toEqual([nvm, '/usr/bin', '/snap/bin']);
    // From a terminal where another Node version is active.
    expect(first(`/other/node/bin:${nvm}:/usr/bin`, [nvm, '/usr/bin'])).toEqual([
      '/other/node/bin',
      nvm,
      '/usr/bin',
    ]);
    // The same, when one of the shell's folders is missing from that terminal.
    expect(first(`/other/node/bin:${nvm}:/usr/bin`, [nvm, '/opt/tools', '/usr/bin'], 4)).toEqual([
      '/other/node/bin',
      nvm,
      '/opt/tools',
      '/usr/bin',
    ]);
  });
});
