import {
  type AppSettings,
  type Crash,
  isPluginOn,
  type ProviderDescriptor,
  type ProvidersListResult,
  type Report,
} from '@fairuz/contracts';
import { create } from 'zustand';
import { z } from 'zod';
import { i18n } from '../i18n/i18n.ts';
import { theApp } from '../plugins/api/the-app.ts';
import { allPlugins, isRunning } from '../plugins/plugins.ts';
import { DEFAULT_APP_SETTINGS, resolveEffectiveProviderId } from './provider-selection.ts';
import { queryKeys } from './query-keys.ts';

const OpenReportSchema = z.object({
  kind: z.enum(['problem', 'idea']),
  /** What they wrote, and where an answer goes. */
  text: z.string(),
  email: z.string(),
  /** The version, the system and the last errors, for them to look over. Empty for an idea. */
  details: z.string(),
  /** Has something from the screen in it, so it is in sight from the start. */
  showsDetails: z.boolean(),
  /** Something failed just now: its details say enough, also without a word from them. */
  mayBeEmpty: z.boolean(),
  /** The window as it was before the report covered it, as a JPEG in Base64. */
  picture: z.string().nullable(),
  /** Whether that goes along. */
  hasPicture: z.boolean(),
});
export type OpenReport = z.infer<typeof OpenReportSchema>;

/** The report that is being written. `opened` counts them, for the window to begin anew. */
export const useReport = create<{
  report: OpenReport | null;
  opened: number;
  isSending: boolean;
  /** Just now, which is said for a moment. */
  isSent: boolean;
}>(() => ({ report: null, opened: 0, isSending: false, isSent: false }));

/** What ended by itself and has not been asked about yet. */
export const useCrash = create<{ crash: Crash | null }>(() => ({ crash: null }));

/** Once per page. Whatever goes wrong here is no reason not to start. */
export async function followCrash(): Promise<void> {
  const crash = await window.fairuz?.reports?.getCrash().catch(() => null);
  if (crash) useCrash.setState({ crash });
}

/** They were asked about it: by the bar, or by another screen that says the same. */
export function dismissCrash(): void {
  useCrash.setState({ crash: null });
  void window.fairuz?.reports?.dismissCrash().catch(() => undefined);
}

/** Only the app can send one. */
export const canReport = (): boolean => window.fairuz?.reports !== undefined;

const DRAFT = 'fairuz.report';
/** Apart from the words, which are saved with every letter. */
const DRAFT_PICTURE = 'fairuz.report.picture';

function save(key: string, value: string | null | undefined): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // There is not enough room, for the picture most likely.
  }
}

/** Once: it is there again as soon as it is shown. */
function takeDraft(): OpenReport | null {
  try {
    const words: unknown = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null');
    const picture = sessionStorage.getItem(DRAFT_PICTURE);
    save(DRAFT, null);
    save(DRAFT_PICTURE, null);
    return OpenReportSchema.safeParse({ ...(words as object | null), picture }).data ?? null;
  } catch {
    return null;
  }
}

/**
 * A page is loaded again when the server was replaced or the page itself stopped, and whoever reports
 * that things go wrong is the likeliest to see it. What they wrote is still there then.
 */
export function keepReport(): void {
  const draft = takeDraft();
  useReport.subscribe(({ report }, last) => {
    if (report === last.report) return;
    if (report?.picture !== last.report?.picture || !report) save(DRAFT_PICTURE, report?.picture);
    save(DRAFT, report && JSON.stringify({ ...report, picture: null }));
  });
  if (draft && canReport()) show(draft);
}

let isOpening = false;
let openedFrom: Element | null = null;

const show = (report: OpenReport) =>
  useReport.setState(({ opened }) => ({
    report,
    opened: opened + 1,
    isSending: false,
    isSent: false,
  }));

/**
 * `afterFailure` where something failed just now, and `said` is what an error on the screen says about
 * it.
 */
export async function openReport(
  kind: Report['kind'],
  { afterFailure = false, said }: { afterFailure?: boolean; said?: string } = {},
): Promise<void> {
  const shell = window.fairuz?.reports;
  if (!shell || isOpening || useReport.getState().isSending) return;
  isOpening = true;
  try {
    openedFrom = document.activeElement;
    const isProblem = kind === 'problem';
    const [facts, picture] = await Promise.all([
      isProblem ? shell.facts(said).catch(() => null) : null,
      isProblem ? shell.takePicture().catch(() => null) : null,
    ]);
    const about = [facts?.about, ...inUse()].filter(Boolean).join('\n');
    // One that was open is under the screen that leads here now, with what they wrote.
    const { report: last } = useReport.getState();
    show({
      kind,
      text: last?.text ?? '',
      email: last?.email ?? '',
      details: isProblem ? [about, facts?.said, facts?.log].filter(Boolean).join('\n\n') : '',
      showsDetails: Boolean(facts?.said),
      mayBeEmpty: afterFailure,
      picture,
      hasPicture: false,
    });
  } finally {
    isOpening = false;
  }
}

export const changeReport = (change: Partial<OpenReport>) =>
  useReport.setState(({ report }) => ({ report: report && { ...report, ...change } }));

/** Not while it is on its way: it would go out all the same. */
export function closeReport(): void {
  if (useReport.getState().isSending) return;
  useReport.setState({ report: null });
  const back = openedFrom;
  openedFrom = null;
  // Once the window is gone, which had the keyboard.
  requestAnimationFrame(() => {
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  });
}

/** Whether it got there. Then there is nothing left to do in its window. */
export async function sendReport(report: Report): Promise<boolean> {
  useReport.setState({ isSending: true });
  const isSent = (await window.fairuz?.reports?.send(report).catch(() => false)) ?? false;
  useReport.setState({ isSending: false, isSent });
  if (isSent) closeReport();
  return isSent;
}

/** In English, like the log below it. What is not known yet is left out. */
function inUse(): string[] {
  const lines = [`Interface: ${i18n.locale}`];
  try {
    const { queryClient } = theApp();
    const settings =
      queryClient.getQueryData<AppSettings>(queryKeys.settings) ?? DEFAULT_APP_SETTINGS;
    const found = queryClient.getQueryData<ProvidersListResult>(queryKeys.providers);
    if (found) {
      const { providers } = found;
      const chosen = resolveEffectiveProviderId({ providers, settings });
      const nameOf = ({ displayName, health }: ProviderDescriptor) =>
        [displayName, health.version].filter(Boolean).join(' ');
      const there = providers
        .filter(({ health }) => health.available)
        .map((one) => nameOf(one) + (one.id === chosen ? ', in use' : ''));
      lines.push(`AI: ${there.join('; ') || 'none'}`);
    }
    const on = allPlugins().filter(({ id }) => isRunning(id) && isPluginOn(settings.plugins, id));
    lines.push(`Plugins: ${on.map(({ id }) => id).join(', ') || 'none'}`);
  } catch {
    // The app has not come that far.
  }
  return lines;
}
