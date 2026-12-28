import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  type ProviderSetupOperation,
  type ProviderSetupState,
  type ProviderSetupSupport,
  type ServerMessage,
  serverMessage,
  type SetupProviderId,
} from '@fairuz/contracts';
import { userError } from '../user-error.ts';
import {
  buildLoginPathEnv,
  resolveCliBinary,
  spawnCli,
  switchCliInstall,
  type VendorCli,
} from './cli-env.ts';
import { loginShellPathReady, refreshLoginShellPath } from './login-path.ts';
import { killProcess, spawnTracked, stopProcess, waitUntilStopped } from './process-tree.ts';
import { isCliInstalled, uninstallCli } from './uninstall-cli.ts';

/**
 * In-app setup for the CLI providers. Students rarely know how to install a CLI, so the
 * Settings page runs the vendor's own install script and then the CLI's own sign-in command.
 * Fairuz never downloads, bundles or patches a vendor binary itself, and never reads, stores or
 * forwards the credentials a sign-in saves: success is the command's exit code plus the adapter's
 * passive auth probe.
 */

interface VendorSetup {
  cli: VendorCli;
  displayName: string;
  /**
   * What the install puts on the machine. The card is named for the account ("ChatGPT"), but
   * "ChatGPT installed (v0.179.0)" reads like the desktop app, so install messages name the tool.
   */
  toolName: string;
  /** The vendor's official install script (as of Dec 2026). */
  install: {
    posixUrl: string;
    /** Null when the vendor has no script for Windows. */
    windowsUrl: string | null;
    /** The shell the vendor pipes its POSIX script into. */
    posixShell: 'bash' | 'sh';
    /** Variables the vendor documents for a non-interactive install. */
    env?: Record<string, string>;
    /** Rough download size when it is big enough to set expectations (as of Dec 2026). */
    downloadMb?: number;
  };
  /** Left out when its sign-in asks questions, which only a terminal can answer. */
  account?: {
    signInArgs: string[];
    /** The CLI's own command. It signs out everywhere the CLI is used, which Settings says first. */
    signOutArgs: string[];
    /** Hosts a printed sign-in link may point at; anything else is ignored. */
    signInHosts: RegExp;
  };
  /** The vendor's page on how to install it, for a system without a script. */
  guideUrl?: string;
}

const VENDORS: Record<SetupProviderId, VendorSetup> = {
  antigravity_cli: {
    cli: 'agy',
    displayName: 'Gemini',
    toolName: 'Antigravity',
    install: {
      posixUrl: 'https://antigravity.google/cli/install.sh',
      windowsUrl: 'https://antigravity.google/cli/install.ps1',
      posixShell: 'bash',
    },
    account: {
      signInArgs: ['login'],
      signOutArgs: ['logout'],
      signInHosts: /(?:^|\.)(?:google\.com|antigravity\.google)$/u,
    },
  },
  claude_code: {
    cli: 'claude',
    displayName: 'Claude',
    toolName: 'Claude Code',
    install: {
      posixUrl: 'https://claude.ai/install.sh',
      windowsUrl: 'https://claude.ai/install.ps1',
      posixShell: 'bash',
    },
    account: {
      signInArgs: ['auth', 'login', '--claudeai'],
      signOutArgs: ['auth', 'logout'],
      signInHosts: /(?:^|\.)(?:claude\.ai|claude\.com|anthropic\.com)$/u,
    },
  },
  codex_cli: {
    cli: 'codex',
    displayName: 'ChatGPT',
    toolName: 'Codex',
    install: {
      posixUrl: 'https://chatgpt.com/codex/install.sh',
      windowsUrl: 'https://chatgpt.com/codex/install.ps1',
      posixShell: 'sh',
      // Skips the script's "Start Codex now?" prompt.
      env: { CODEX_NON_INTERACTIVE: '1' },
      // 198 MB for 0.179.0 on Linux x64. The script caps its first download at 5 minutes and
      // then starts over from a mirror, so a slow connection pays for part of it twice.
      downloadMb: 200,
    },
    account: {
      signInArgs: ['login'],
      signOutArgs: ['logout'],
      signInHosts: /(?:^|\.)(?:openai\.com|chatgpt\.com)$/u,
    },
  },
  opencode: {
    cli: 'opencode',
    displayName: 'OpenCode',
    toolName: 'OpenCode',
    install: {
      posixUrl: 'https://opencode.ai/v2/install',
      windowsUrl: null,
      posixShell: 'bash',
      // 129 MB for 2.6.7 on Linux x64.
      downloadMb: 130,
    },
    guideUrl: 'https://opencode.ai/docs',
  },
};

// Codex alone downloads ~200 MB (as of Dec 2026): slow student wifi needs far more than 15 minutes.
const INSTALL_TIMEOUT_MS = 60 * 60_000;
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
const SIGN_OUT_TIMEOUT_MS = 30_000;
const VERIFY_TIMEOUT_MS = 30_000;
const KILL_GRACE_MS = 3_000;
/** When the server exits: how long an installer gets to clean up after itself. */
const SHUTDOWN_GRACE_MS = 1_500;
/** After a command exits, how long to wait for the rest of its output. */
const OUTPUT_GRACE_MS = 1_000;
const OUTPUT_TAIL_LINES = 6;
const INSTALL_STOPPED = serverMessage('setup_install_stopped', {}, 'Install stopped.');
/** Exit code of the install wrapper when the vendor's script could not be downloaded. */
export const DOWNLOAD_FAILED_EXIT = 97;

// Strips CSI and OSC terminal escape sequences before scanning CLI output.
const ANSI_ESCAPE = new RegExp(
  `${String.fromCharCode(27)}(?:\\][^${String.fromCharCode(7)}${String.fromCharCode(27)}]*(?:${String.fromCharCode(7)}|${String.fromCharCode(27)}\\\\)|\\[[0-9;?]*[ -/]*[@-~])`,
  'gu',
);
const HTTPS_TOKEN = /https:\/\/\S+/gu;
const TRAILING_URL_PUNCTUATION = /[.,;:!?)>\]"']+$/u;
const CODE_PROMPT =
  /paste (?:the |your )?(?:authorization )?code|enter (?:the |your )?(?:authorization )?code/iu;
const VERSION_PATTERN = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/u;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE, '');
}

/** The first https link in CLI output that points at one of the vendor's sign-in hosts. */
export function extractSignInUrl(text: string, hosts: RegExp): string | null {
  for (const match of stripAnsi(text).matchAll(HTTPS_TOKEN)) {
    const candidate = match[0].replace(TRAILING_URL_PUNCTUATION, '');
    if (candidate.length > 16_384) continue;
    const url = URL.parse(candidate);
    if (
      url &&
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      hosts.test(url.hostname)
    ) {
      return candidate;
    }
  }
  return null;
}

/** The vendor's documented one-liner, shown on the card so a learner can run it themselves. */
export function vendorInstallCommand(
  providerId: SetupProviderId,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const { install } = VENDORS[providerId];
  const env = Object.entries(install.env ?? {});
  if (platform === 'win32') {
    if (!install.windowsUrl) return null;
    const prefix = env.map(([key, value]) => `$env:${key}='${value}'; `).join('');
    return `${prefix}irm ${install.windowsUrl} | iex`;
  }
  const prefix = env.map(([key, value]) => `${key}=${value} `).join('');
  return `curl -fsSL ${install.posixUrl} | ${prefix}${install.posixShell}`;
}

/**
 * What Fairuz actually runs: the same script, but downloaded before it runs. In `curl | bash` a
 * failed download just feeds bash nothing, which exits 0, so an offline learner would be told the
 * install "finished". A failed download exits with DOWNLOAD_FAILED_EXIT instead.
 */
export function vendorInstallScript(
  providerId: SetupProviderId,
  platform: NodeJS.Platform = process.platform,
): string {
  const { install } = VENDORS[providerId];
  const env = Object.entries(install.env ?? {});
  if (platform === 'win32') {
    const prefix = env.map(([key, value]) => `$env:${key}='${value}'; `).join('');
    // `-ErrorAction Stop` only on the download: a global `$ErrorActionPreference` would also
    // apply inside the vendor's script and abort an install the documented one-liner completes.
    return [
      `try { $script = Invoke-RestMethod '${install.windowsUrl}' -ErrorAction Stop } catch { [Console]::Error.WriteLine($_); exit ${DOWNLOAD_FAILED_EXIT} }`,
      `${prefix}Invoke-Expression $script`,
    ].join('; ');
  }
  const prefix = env.map(([key, value]) => `${key}=${value} `).join('');
  return [
    `script=$(curl -fsSL '${install.posixUrl}') || exit ${DOWNLOAD_FAILED_EXIT}`,
    `printf '%s\\n' "$script" | ${prefix}${install.posixShell}`,
  ].join('\n');
}

/**
 * The line shown for the whole install. The scripts download silently, so there is no progress
 * to relay: say how big the wait can be and that it does not need watching (the card adds a timer).
 */
function installingMessage(vendor: VendorSetup): ServerMessage {
  const { downloadMb } = vendor.install;
  const account = accountIfDifferent(vendor);
  const what = account ? `${vendor.toolName}, the app Fairuz uses for ${account}` : vendor.toolName;
  return serverMessage(
    'setup_installing',
    { tool: vendor.toolName, account, downloadMb: downloadMb ?? null },
    downloadMb
      ? `Installing ${what}. It is a download of about ${downloadMb} MB, which can take ten minutes or more on a slow connection. You can keep using Fairuz while it runs.`
      : `Installing ${what}. This can take a few minutes on a slow connection. You can keep using Fairuz while it runs.`,
  );
}

/** The account's name when the tool goes by another ("Codex" for ChatGPT), else null. */
function accountIfDifferent(vendor: VendorSetup): string | null {
  return vendor.toolName === vendor.displayName ? null : vendor.displayName;
}

function accountOf({ toolName, account }: VendorSetup): NonNullable<VendorSetup['account']> {
  if (!account) throw new Error(`Fairuz cannot sign in to ${toolName}.`);
  return account;
}

export function isSetupProviderId(value: string): value is SetupProviderId {
  return Object.hasOwn(VENDORS, value);
}

interface ScriptCommand {
  command: string;
  args: string[];
}

function defaultScriptCommand(
  providerId: SetupProviderId,
  platform: NodeJS.Platform,
): ScriptCommand {
  const script = vendorInstallScript(providerId, platform);
  if (platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    };
  }
  return { command: '/bin/sh', args: ['-c', script] };
}

export interface ProviderSetupServiceOptions {
  emit: (state: ProviderSetupState) => void;
  /** A setup finished (or was stopped part-way): re-probe providers so cards update. */
  onProvidersChanged?: () => void;
  /** Where to note which tools Fairuz installed. */
  installedToolsDir: string;
  /** Does `remove` while the AI does nothing for Fairuz: Windows deletes no program that runs. */
  whileClosed?: (providerId: SetupProviderId, remove: () => Promise<void>) => Promise<void>;
  /** Tests replace the vendor script and CLI with fakes. */
  scriptCommand?: (providerId: SetupProviderId, platform: NodeJS.Platform) => ScriptCommand;
  resolveCli?: (cli: VendorCli) => string;
  /** Extra args placed before the CLI's own (tests run a node script as the CLI). */
  cliArgsPrefix?: string[];
  env?: () => NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  installTimeoutMs?: number;
  signInTimeoutMs?: number;
}

interface RunningOperation {
  operation: ProviderSetupOperation;
  /** Null while an install still checks for an existing CLI (the slot is already reserved). */
  child: ChildProcess | null;
  cancelled: boolean;
  /** Over, whatever came of it. */
  ended?: Promise<unknown>;
  /** Forgets the output read so far, so an answered code prompt doesn't count as a new one. */
  forgetOutput?: () => void;
}

export class ProviderSetupService {
  private readonly options: ProviderSetupServiceOptions;
  private readonly platform: NodeJS.Platform;
  private readonly states = new Map<SetupProviderId, ProviderSetupState>();
  private readonly running = new Map<SetupProviderId, RunningOperation>();
  private closed = false;

  constructor(options: ProviderSetupServiceOptions) {
    this.options = options;
    this.platform = options.platform ?? process.platform;
    for (const { cli } of Object.values(VENDORS)) this.forgetIfGone(cli);
  }

  support(providerId: SetupProviderId): ProviderSetupSupport {
    const { cli, install, account, guideUrl } = VENDORS[providerId];
    const canInstall =
      this.platform === 'linux' ||
      this.platform === 'darwin' ||
      (this.platform === 'win32' && install.windowsUrl !== null);
    return {
      canInstall,
      canSignIn: account !== undefined,
      canUninstall: this.isOurs(cli),
      installCommand: vendorInstallCommand(providerId, this.platform),
      guideUrl: canInstall ? null : (guideUrl ?? null),
    };
  }

  list(): ProviderSetupState[] {
    return (Object.keys(VENDORS) as SetupProviderId[]).map((id) => this.get(id));
  }

  get(providerId: SetupProviderId): ProviderSetupState {
    return (
      this.states.get(providerId) ?? {
        providerId,
        operation: null,
        phase: 'idle',
        message: null,
        signInUrl: null,
        acceptsCode: false,
        startedAt: null,
        updatedAt: new Date().toISOString(),
      }
    );
  }

  /** Runs the vendor's install script. A CLI that already works is never reinstalled. */
  async install(providerId: SetupProviderId): Promise<ProviderSetupState> {
    this.assertOpen();
    const busy = this.running.get(providerId);
    if (busy) return this.get(providerId);
    const vendor = VENDORS[providerId];
    const tool = vendor.toolName;
    if (!this.support(providerId).canInstall) {
      throw userError(
        'setup_unsupported',
        { tool },
        `Fairuz cannot install ${tool} on this system.`,
      );
    }

    // Reserve the slot before the first await, so a second click while the existing-CLI check
    // runs joins this operation instead of starting another installer.
    const { promise: ended, resolve: end } = Promise.withResolvers<void>();
    const op: RunningOperation = { operation: 'install', child: null, cancelled: false, ended };
    this.running.set(providerId, op);
    this.update(providerId, {
      operation: 'install',
      phase: 'running',
      message: serverMessage('setup_checking', { tool }, `Checking for ${tool}…`),
      signInUrl: null,
      acceptsCode: false,
      startedAt: new Date().toISOString(),
    });
    const release = () => {
      if (this.running.get(providerId) === op) this.running.delete(providerId);
      end();
      this.options.onProvidersChanged?.();
    };

    await loginShellPathReady();
    const existing = await this.findWorkingCli(vendor.cli);
    if (op.cancelled) {
      release();
      return this.update(providerId, { phase: 'cancelled', message: INSTALL_STOPPED });
    }
    if (existing) {
      release();
      return this.update(providerId, {
        phase: 'succeeded',
        message: serverMessage(
          'setup_already_installed',
          { tool, version: existing.version },
          `${tool} is already installed${versionSuffix(existing.version)}.`,
        ),
      });
    }

    // Before it begins: cut off halfway, it can leave hundreds of megabytes behind. A copy that is there
    // already is the learner's own, also when it is broken, unless it is noted.
    if (!isCliInstalled(vendor.cli)) this.noteInstalled(vendor.cli);
    let child: ChildProcess;
    try {
      const script = (this.options.scriptCommand ?? defaultScriptCommand)(
        providerId,
        this.platform,
      );
      // The whole tree, so a cancel stops curl and the shell together.
      child = spawnTracked(
        script.command,
        script.args,
        { cwd: homedir(), env: this.childEnv(), stdio: ['ignore', 'pipe', 'pipe'] },
        'tree',
      );
    } catch (err) {
      // The slot is already reserved: free it, or the card would sit on "Checking…" for good.
      this.forgetIfGone(vendor.cli);
      release();
      return this.update(providerId, {
        phase: 'failed',
        message: serverMessage(
          'setup_installer_not_started',
          { tool },
          `Fairuz couldn’t start the ${tool} installer.`,
          err instanceof Error ? err.message : String(err),
        ),
      });
    }
    op.child = child;
    const tail = collectTail(child);
    const state = this.update(providerId, {
      message: installingMessage(vendor),
    });

    void this.awaitExit(child, this.options.installTimeoutMs ?? INSTALL_TIMEOUT_MS, providerId)
      .then(async (outcome) => {
        // One that took too long was only just asked to stop.
        if (outcome.kind === 'timeout') await waitUntilStopped([child], KILL_GRACE_MS + 1_000);
        this.forgetIfGone(vendor.cli);
        if (op.cancelled) {
          return this.update(providerId, { phase: 'cancelled', message: INSTALL_STOPPED });
        }
        if (outcome.kind === 'timeout') {
          return this.update(providerId, {
            phase: 'failed',
            message: serverMessage(
              'setup_install_timed_out',
              { tool },
              `The ${tool} installer took too long and was stopped.`,
            ),
          });
        }
        if (outcome.kind === 'exit' && outcome.code === DOWNLOAD_FAILED_EXIT) {
          return this.update(providerId, {
            phase: 'failed',
            message: serverMessage(
              'setup_download_failed',
              { tool },
              `Couldn’t download the ${tool} installer. Check your internet connection and try again.`,
              tail(),
            ),
          });
        }
        if (outcome.kind === 'error' || outcome.code !== 0) {
          return this.update(providerId, {
            phase: 'failed',
            message: serverMessage(
              'setup_install_failed',
              { tool, exitCode: outcome.kind === 'exit' ? outcome.code : null },
              `The ${tool} installer failed${outcome.kind === 'exit' ? ` (exit code ${outcome.code})` : ''}.`,
              outcome.kind === 'error' ? outcome.error.message : tail(),
            ),
          });
        }
        this.update(providerId, {
          message: serverMessage('setup_verifying', { tool }, `Checking that ${tool} starts.`),
        });
        // The installer may have edited the learner's shell profile, so a read that began before
        // it finished does not count.
        await loginShellPathReady();
        await refreshLoginShellPath();
        const installed = await this.findWorkingCli(vendor.cli);
        if (!installed) {
          return this.update(providerId, {
            phase: 'failed',
            message: serverMessage(
              'setup_installed_not_starting',
              { tool },
              `The ${tool} installer finished, but Fairuz cannot start it. Restart Fairuz and try again.`,
              tail(),
            ),
          });
        }
        return this.update(providerId, {
          phase: 'succeeded',
          message: serverMessage(
            'setup_installed',
            {
              tool,
              version: installed.version,
              account: vendor.account ? vendor.displayName : null,
            },
            `${tool} installed${versionSuffix(installed.version)}.${vendor.account ? ` Next, sign in to ${vendor.displayName}.` : ''}`,
          ),
        });
      })
      .finally(release);
    return state;
  }

  /**
   * Runs the CLI's own sign-in command. The CLI opens the learner's browser itself; the link it
   * prints is offered too, and a code the page shows can be pasted back to the CLI's stdin.
   */
  async signIn(providerId: SetupProviderId): Promise<ProviderSetupState> {
    this.assertOpen();
    const busy = this.running.get(providerId);
    if (busy) return this.get(providerId);
    const vendor = VENDORS[providerId];
    const { signInArgs, signInHosts } = accountOf(vendor);
    const account = vendor.displayName;
    const binary = this.resolveCli(vendor.cli);
    const args = [...(this.options.cliArgsPrefix ?? []), ...signInArgs];
    // Stopping a sign-in stops only the CLI: a browser it cold-started through `xdg-open` is one
    // of its children and must stay open.
    const child = spawnCli(
      binary,
      args,
      { cwd: homedir(), env: this.childEnv(), stdio: ['pipe', 'pipe', 'pipe'] },
      'process',
    );
    const op: RunningOperation = { operation: 'sign_in', child, cancelled: false };
    this.running.set(providerId, op);
    const tail = collectTail(child);
    child.stdin?.on('error', () => {});

    let seen = '';
    op.forgetOutput = () => {
      seen = '';
    };
    const scan = (chunk: Buffer) => {
      seen = (seen + chunk.toString('utf8')).slice(-32_768);
      const current = this.get(providerId);
      if (current.phase !== 'running' || this.running.get(providerId) !== op) return;
      const found = extractSignInUrl(seen, signInHosts);
      // Output comes in pieces, so the first read of a link can be cut short.
      const url =
        found && (!current.signInUrl || found.startsWith(current.signInUrl))
          ? found
          : current.signInUrl;
      const acceptsCode = current.acceptsCode || CODE_PROMPT.test(stripAnsi(seen));
      if (url !== current.signInUrl || acceptsCode !== current.acceptsCode) {
        this.update(providerId, {
          signInUrl: url,
          acceptsCode,
          message: serverMessage(
            'sign_in_in_browser',
            { account },
            `Finish signing in to ${account} in your browser.`,
          ),
        });
      }
    };
    child.stdout?.on('data', scan);
    child.stderr?.on('data', scan);

    const state = this.update(providerId, {
      operation: 'sign_in',
      phase: 'running',
      message: serverMessage(
        'sign_in_opening',
        { account },
        `Opening the ${account} sign-in page…`,
      ),
      signInUrl: null,
      acceptsCode: false,
      startedAt: new Date().toISOString(),
    });

    op.ended = this.awaitExit(child, this.options.signInTimeoutMs ?? SIGN_IN_TIMEOUT_MS, providerId)
      .then((outcome) => {
        if (op.cancelled) {
          return this.update(providerId, {
            phase: 'cancelled',
            message: serverMessage('sign_in_stopped', {}, 'Sign-in stopped.'),
            signInUrl: null,
            acceptsCode: false,
          });
        }
        if (outcome.kind === 'exit' && outcome.code === 0) {
          return this.update(providerId, {
            phase: 'succeeded',
            message: serverMessage('sign_in_done', { account }, `Signed in to ${account}.`),
            signInUrl: null,
            acceptsCode: false,
          });
        }
        const missing = outcome.kind === 'error' && isMissingBinary(outcome.error);
        return this.update(providerId, {
          phase: 'failed',
          message: missing
            ? serverMessage(
                'sign_in_tool_missing',
                { tool: vendor.toolName },
                `${vendor.toolName} is not installed yet. Install it first.`,
              )
            : outcome.kind === 'timeout'
              ? serverMessage('sign_in_timed_out', {}, 'Sign-in timed out. Try again.')
              : serverMessage(
                  'sign_in_failed',
                  { account },
                  `Sign-in to ${account} did not finish.`,
                  outcome.kind === 'error' ? outcome.error.message : tail(),
                ),
          signInUrl: null,
          acceptsCode: false,
        });
      })
      .finally(() => {
        if (this.running.get(providerId) === op) this.running.delete(providerId);
        this.options.onProvidersChanged?.();
      });
    return state;
  }

  /** Runs the CLI's own sign-out command, which forgets the account for everything that uses it. */
  async signOut(providerId: SetupProviderId): Promise<ProviderSetupState> {
    this.assertOpen();
    if (this.running.has(providerId)) return this.get(providerId);
    const vendor = VENDORS[providerId];
    const account = vendor.displayName;
    const child = spawnCli(
      this.resolveCli(vendor.cli),
      [...(this.options.cliArgsPrefix ?? []), ...accountOf(vendor).signOutArgs],
      { cwd: homedir(), env: this.childEnv(), stdio: ['ignore', 'pipe', 'pipe'] },
      'process',
    );
    const op: RunningOperation = { operation: 'sign_out', child, cancelled: false };
    this.running.set(providerId, op);
    const tail = collectTail(child);
    const state = this.update(providerId, {
      operation: 'sign_out',
      phase: 'running',
      message: serverMessage('sign_out_running', { account }, `Signing out of ${account}…`),
      signInUrl: null,
      acceptsCode: false,
      startedAt: new Date().toISOString(),
    });
    op.ended = this.awaitExit(child, SIGN_OUT_TIMEOUT_MS, providerId)
      .then((outcome) =>
        // What it says once it worked is that it offers to sign in again.
        outcome.kind === 'exit' && outcome.code === 0
          ? this.update(providerId, { phase: 'succeeded', message: null })
          : this.update(providerId, {
              phase: 'failed',
              message: serverMessage(
                'sign_out_failed',
                { account },
                `Couldn’t sign out of ${account}. Try again.`,
                outcome.kind === 'error' ? outcome.error.message : tail(),
              ),
            }),
      )
      .finally(() => {
        if (this.running.get(providerId) === op) this.running.delete(providerId);
        this.options.onProvidersChanged?.();
      });
    return state;
  }

  /** Removes a tool that Fairuz installed. Chats, settings and the sign-in stay (`uninstall-cli.ts`). */
  uninstall(providerId: SetupProviderId): ProviderSetupState {
    this.assertOpen();
    const { cli, toolName: tool } = VENDORS[providerId];
    if (this.running.has(providerId)) return this.get(providerId);
    if (!this.isOurs(cli)) {
      // Removed by hand since the window last looked, which it should do again.
      this.forgetIfGone(cli);
      this.options.onProvidersChanged?.();
      return this.get(providerId);
    }
    const op: RunningOperation = { operation: 'uninstall', child: null, cancelled: false };
    this.running.set(providerId, op);
    const state = this.update(providerId, {
      operation: 'uninstall',
      phase: 'running',
      message: serverMessage('uninstall_running', { tool }, `Uninstalling ${tool}…`),
      signInUrl: null,
      acceptsCode: false,
      startedAt: new Date().toISOString(),
    });
    const remove = () => uninstallCli(cli);
    op.ended = (this.options.whileClosed?.(providerId, remove) ?? remove())
      .then(() => {
        rmSync(this.noteOf(cli), { force: true });
        // What it says once it worked is that it offers to install it again.
        this.update(providerId, { phase: 'succeeded', message: null });
      })
      .catch((err: unknown) =>
        this.update(providerId, {
          phase: 'failed',
          message: serverMessage(
            'uninstall_failed',
            { tool },
            `Couldn’t uninstall ${tool} completely. It may still be open. Close it, then try again.`,
            err instanceof Error ? err.message : String(err),
          ),
        }),
      )
      .finally(() => {
        if (this.running.get(providerId) === op) this.running.delete(providerId);
        this.options.onProvidersChanged?.();
      });
    return state;
  }

  /**
   * All that Fairuz installed, before everything else is deleted. What is under way is stopped first: an
   * install can leave a tool behind as well.
   */
  async uninstallAll(): Promise<void> {
    for (const providerId of Object.keys(VENDORS) as SetupProviderId[]) {
      const { cli, toolName: tool } = VENDORS[providerId];
      this.cancel(providerId);
      await this.running.get(providerId)?.ended;
      this.uninstall(providerId);
      await this.running.get(providerId)?.ended;
      if (this.isOurs(cli)) {
        throw userError('uninstall_failed', { tool }, `Fairuz could not uninstall ${tool}.`);
      }
    }
  }

  /** Passes a one-time code from the vendor's page to the waiting sign-in command. */
  submitSignInCode(providerId: SetupProviderId, code: string): ProviderSetupState {
    const op = this.running.get(providerId);
    if (!op || op.operation !== 'sign_in' || !op.child?.stdin?.writable) {
      throw userError(
        'sign_in_code_not_expected',
        {},
        'No sign-in is waiting for a code. Start signing in again.',
      );
    }
    // Never logged or stored: it is a one-time credential.
    op.forgetOutput?.();
    op.child.stdin.write(`${code.trim()}\n`);
    return this.update(providerId, {
      message: serverMessage('sign_in_checking_code', {}, 'Checking the code…'),
      acceptsCode: false,
    });
  }

  cancel(providerId: SetupProviderId): ProviderSetupState {
    const op = this.running.get(providerId);
    if (!op) return this.get(providerId);
    op.cancelled = true;
    this.stop(op);
    return this.get(providerId);
  }

  isRunning(operation: ProviderSetupOperation): boolean {
    return [...this.running.values()].some((op) => op.operation === operation);
  }

  /** Stops everything, and gives it a moment to clean up before the server's last kill. */
  async shutdown(): Promise<void> {
    this.closed = true;
    const ops = [...this.running.values()];
    for (const op of ops) {
      op.cancelled = true;
      this.stop(op);
    }
    this.running.clear();
    const children = ops.flatMap((op) => op.child ?? []);
    await waitUntilStopped(children, SHUTDOWN_GRACE_MS);
  }

  private assertOpen(): void {
    if (this.closed) throw userError('server_shutting_down', {}, 'Server is shutting down');
  }

  /**
   * An empty file for a tool that Fairuz installed. The uninstaller for Windows looks for it too, and asks
   * whether the tool should go as well (`apps/desktop/resources/installer.nsh`).
   */
  private noteOf(cli: VendorCli): string {
    return join(this.options.installedToolsDir, cli);
  }

  private isOurs(cli: VendorCli): boolean {
    return existsSync(this.noteOf(cli)) && isCliInstalled(cli);
  }

  /**
   * Somebody removed it by hand, and the next one in its place can be their own. Not whenever it is looked
   * at: a tool that updates itself is gone for a moment.
   */
  private forgetIfGone(cli: VendorCli): void {
    if (isCliInstalled(cli)) return;
    try {
      rmSync(this.noteOf(cli), { force: true });
    } catch (err) {
      console.error('[fairuz] forgetting an AI tool that is gone failed:', err);
    }
  }

  private noteInstalled(cli: VendorCli): void {
    try {
      mkdirSync(this.options.installedToolsDir, { recursive: true });
      writeFileSync(this.noteOf(cli), '');
    } catch (err) {
      console.error('[fairuz] noting an installed AI tool failed:', err);
    }
  }

  private resolveCli(cli: VendorCli): string {
    return this.options.resolveCli?.(cli) ?? resolveCliBinary(cli);
  }

  private childEnv(): NodeJS.ProcessEnv {
    return this.options.env?.() ?? buildLoginPathEnv();
  }

  private update(
    providerId: SetupProviderId,
    patch: Partial<Omit<ProviderSetupState, 'providerId' | 'updatedAt'>>,
  ): ProviderSetupState {
    const next: ProviderSetupState = {
      ...this.get(providerId),
      ...patch,
      providerId,
      updatedAt: new Date().toISOString(),
    };
    this.states.set(providerId, next);
    this.options.emit(next);
    return next;
  }

  private stop(op: RunningOperation): void {
    if (op.child) stopProcess(op.child, KILL_GRACE_MS);
  }

  private awaitExit(
    child: ChildProcess,
    timeoutMs: number,
    providerId: SetupProviderId,
  ): Promise<
    { kind: 'exit'; code: number | null } | { kind: 'error'; error: Error } | { kind: 'timeout' }
  > {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (
        value:
          | { kind: 'exit'; code: number | null }
          | { kind: 'error'; error: Error }
          | { kind: 'timeout' },
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        const op = this.running.get(providerId);
        if (op?.child === child) this.stop(op);
        finish({ kind: 'timeout' });
      }, timeoutMs);
      timer.unref();
      child.once('error', (error) => finish({ kind: 'error', error }));
      child.once('close', (code) => finish({ kind: 'exit', code }));
      // `close` also waits for everything the command started, such as the browser a sign-in
      // opened, which can stay open for hours.
      child.once('exit', (code) => {
        setTimeout(() => finish({ kind: 'exit', code }), OUTPUT_GRACE_MS).unref();
      });
    });
  }

  /** The learner's own CLI or the one the vendor's installer left, whichever starts, else null. */
  private async findWorkingCli(cli: VendorCli): Promise<{ version: string | null } | null> {
    const binary = this.resolveCli(cli);
    const found = await this.verifyCli(cli);
    if (found || this.options.resolveCli) return found;
    return (await switchCliInstall(cli, binary, VERIFY_TIMEOUT_MS)) ? this.verifyCli(cli) : null;
  }

  /** The CLI resolves and prints a version, or null. */
  private verifyCli(cli: VendorCli): Promise<{ version: string | null } | null> {
    const binary = this.resolveCli(cli);
    return new Promise((resolve) => {
      let output = '';
      let child: ChildProcess;
      try {
        child = spawnCli(binary, [...(this.options.cliArgsPrefix ?? []), '--version'], {
          cwd: homedir(),
          env: this.childEnv(),
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch {
        resolve(null);
        return;
      }
      const timer = setTimeout(() => {
        killProcess(child);
        resolve(null);
      }, VERIFY_TIMEOUT_MS);
      timer.unref();
      child.stdout?.on('data', (chunk: Buffer) => {
        output = (output + chunk.toString('utf8')).slice(0, 4096);
      });
      child.stderr?.resume();
      child.once('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        resolve(code === 0 ? { version: VERSION_PATTERN.exec(output)?.[0] ?? null } : null);
      });
    });
  }
}

function isMissingBinary(error: Error): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

/** Keeps the last few output lines of a child, for a failure message the learner can act on. */
function collectTail(child: ChildProcess): () => string {
  let text = '';
  const append = (chunk: Buffer) => {
    text = (text + chunk.toString('utf8')).slice(-8192);
  };
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  return () =>
    stripAnsi(text)
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(-OUTPUT_TAIL_LINES)
      .join('\n')
      .slice(-600);
}

function versionSuffix(version: string | null): string {
  return version ? ` (v${version})` : '';
}
