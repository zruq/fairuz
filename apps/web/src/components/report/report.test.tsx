// @vitest-environment jsdom
import type { ReportFacts, ReportShell } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { threadErrorFromNotice } from '../../lib/server-messages.ts';
import { closeReport, followCrash, keepReport, openReport, useCrash } from '../../state/report.ts';
import { TurnFailure } from '../chat/turn-failure.tsx';
import { CrashBar } from './crash-bar.tsx';
import { ReportDialog } from './report-dialog.tsx';

const FACTS: ReportFacts = { about: 'Fairuz 0.1.0, .deb\nUbuntu, x64', log: 'the log', said: '' };
let shell: { [K in keyof ReportShell]: ReturnType<typeof vi.fn<ReportShell[K]>> };
let root: Root;

const show = async (children: ReactNode) =>
  act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        {children}
        <ReportDialog />
      </I18nProvider>,
    ),
  );
const page = () => document.body;
const button = (words: string) =>
  [...page().querySelectorAll('button')].find((one) => one.textContent === words);
const press = async (words: string) => act(async () => button(words)!.click());
const fields = () => [...page().querySelectorAll<HTMLTextAreaElement>('textarea, input')];
const write = (field: HTMLTextAreaElement | HTMLInputElement, text: string) =>
  act(async () => {
    // Past React, which would take no notice of it.
    Reflect.set(Object.getPrototypeOf(field) as object, 'value', text, field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  shell = {
    log: vi.fn(),
    facts: vi.fn(async (said?: string) => ({ ...FACTS, said: said ?? '' })),
    takePicture: vi.fn(async () => 'cGljdHVyZQ=='),
    send: vi.fn(async () => true),
    getCrash: vi.fn(async () => null),
    dismissCrash: vi.fn(async () => undefined),
  };
  vi.stubGlobal('fairuz', { reports: shell });
  root = createRoot(page().appendChild(document.createElement('div')));
  await show(null);
});
afterEach(async () => {
  await act(async () => {
    closeReport();
    useCrash.setState({ crash: null });
  });
  act(() => root.unmount());
  page().replaceChildren();
  vi.unstubAllGlobals();
});

it('sends what is on the screen, after they changed it, and the picture only when they add it', async () => {
  await act(() => openReport('problem'));
  expect(page().textContent).toContain('Goes to hello@fairuz.app.');
  expect(page().textContent).not.toContain('on X');
  const [text, email, picture, details] = fields();
  expect(details!.value).toContain('Fairuz 0.1.0, .deb\nUbuntu, x64\nInterface: en');
  expect(details!.value).toMatch(/\n\nthe log$/);
  // Nothing happened just now, so there is something to say.
  expect(button('Send')!.getAttribute('aria-disabled')).toBe('true');
  await write(text!, ' It stopped. ');
  await write(email!, 'a@example.com');
  await write(details!, 'only this');
  expect(page().querySelector('img')).toBeNull();
  await press('Send');
  expect(shell.send).toHaveBeenLastCalledWith({
    kind: 'problem',
    text: 'It stopped.',
    email: 'a@example.com',
    details: 'only this',
  });
  expect(page().textContent).toContain('Sent. Thank you.');
  expect(page().textContent).not.toContain('Report a problem');

  await act(() => openReport('problem'));
  await write(fields()[0]!, 'Again.');
  await act(async () => fields()[2]!.click());
  expect(page().querySelector('img')!.src).toBe('data:image/jpeg;base64,cGljdHVyZQ==');
  expect(picture!.type).toBe('checkbox');
  await press('Send');
  expect(shell.send.mock.lastCall![0]).toMatchObject({ text: 'Again.', picture: 'cGljdHVyZQ==' });
});

it('sends nothing but the words of an idea', async () => {
  await act(() => openReport('idea'));
  expect(shell.facts).not.toHaveBeenCalled();
  expect(shell.takePicture).not.toHaveBeenCalled();
  const link = page().querySelector('a')!;
  expect(link.closest('span')!.textContent).toBe('Or write to me on X: @z4uqv');
  expect(link.href).toBe('https://x.com/z4uqv');
  expect(fields()).toHaveLength(2);
  await write(fields()[0]!, 'Printing.');
  await press('Send');
  expect(shell.send).toHaveBeenCalledExactlyOnceWith({ kind: 'idea', text: 'Printing.' });
});

it('stays open with everything in it when it could not be sent, and can be copied', async () => {
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  shell.send.mockResolvedValueOnce(false);
  await act(() => openReport('problem'));
  await write(fields()[0]!, 'It stopped.');
  await write(fields()[3]!, 'only this');
  await press('Send');
  expect(page().querySelector('[role=alert]')!.textContent).toContain('hello@fairuz.app');
  expect(fields()[0]!.value).toBe('It stopped.');
  await press('Copy');
  expect(writeText).toHaveBeenCalledWith('hello@fairuz.app\n\nIt stopped.\n\nonly this');
  await press('Try again');
  expect(page().textContent).toContain('Sent. Thank you.');
});

it('cannot be closed while it is on its way, because it would go out all the same', async () => {
  const sending = Promise.withResolvers<boolean>();
  shell.send.mockReturnValueOnce(sending.promise);
  await act(() => openReport('idea'));
  await write(fields()[0]!, 'Printing.');
  await press('Send');
  await press('Cancel');
  await act(async () => closeReport());
  expect(button('Sending…')).toBeDefined();
  expect(fields()[0]!.readOnly).toBe(true);
  await act(async () => sending.resolve(true));
  expect(page().textContent).toContain('Sent. Thank you.');
});

it('has what they wrote when the page was loaded again, but not once it is sent', async () => {
  keepReport();
  await act(() => openReport('problem'));
  await write(fields()[0]!, 'It keeps stopping.');
  // As after a crash: nothing of the page gets to run any more.
  const loadAgain = () =>
    act(async () => {
      const kept = Object.entries(sessionStorage) as [string, string][];
      closeReport();
      for (const [name, value] of kept) sessionStorage.setItem(name, value);
      keepReport();
    });
  await loadAgain();
  expect(fields()[0]!.value).toBe('It keeps stopping.');
  // Another screen of a failure leads here as well.
  await act(() => openReport('problem', { afterFailure: true, said: 'exit code 1' }));
  expect(fields()[0]!.value).toBe('It keeps stopping.');
  expect(fields()[3]!.value).toContain('exit code 1');
  await act(async () => fields()[2]!.click());
  await loadAgain();
  expect(page().querySelector('img')).not.toBeNull();
  await press('Send');
  await loadAgain();
  expect(page().querySelector('form')).toBeNull();
  expect(sessionStorage).toHaveLength(0);
});

it('begins with the words, also where a link comes first, and gives the keyboard back', async () => {
  const from = page().appendChild(document.createElement('button'));
  from.focus();
  await act(() => openReport('idea'));
  await vi.waitFor(() => expect(document.activeElement).toBe(fields()[0]));
  await press('Cancel');
  await vi.waitFor(() => expect(document.activeElement).toBe(from));
});

it('closes once it is sent, says so for a moment, and gives the keyboard back', async () => {
  const from = page().appendChild(document.createElement('button'));
  from.focus();
  await act(() => openReport('idea'));
  await write(fields()[0]!, 'Printing.');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    await press('Send');
    expect(page().querySelector('form')).toBeNull();
    expect(page().querySelector('[role=status]')!.textContent).toBe('Sent. Thank you.');
    await act(async () => vi.advanceTimersByTime(5_000));
    expect(page().querySelector('[role=status]')!.textContent).toBe('');
  } finally {
    vi.useRealTimers();
  }
  await vi.waitFor(() => expect(document.activeElement).toBe(from));
});

it('stays where it was opened when the cover of a stopped server comes', async () => {
  await act(() => openReport('problem'));
  const cover = page().appendChild(document.createElement('dialog'));
  cover.open = true;
  await write(fields()[0]!, 'It stopped.');
  expect(cover.querySelector('form')).toBeNull();
  // From the cover it is over it.
  await act(() => openReport('problem', { afterFailure: true }));
  expect(cover.querySelector('form')).not.toBeNull();
});

it('does not send with half an address', async () => {
  await act(() => openReport('idea'));
  await write(fields()[0]!, 'Printing.');
  await write(fields()[1]!, 'leila@example');
  await press('Send');
  expect(shell.send).not.toHaveBeenCalled();
  expect(fields()[1]!.getAttribute('aria-invalid')).toBe('true');
  await write(fields()[1]!, 'leila@example.com');
  await press('Send');
  expect(shell.send).toHaveBeenCalledOnce();
});

it('asks once after a crash, and needs no words then', async () => {
  shell.getCrash.mockResolvedValue('app');
  await act(() => followCrash());
  await show(<CrashBar />);
  expect(page().textContent).toContain('Fairuz closed unexpectedly last time.');
  await press('Report it');
  expect(shell.dismissCrash).toHaveBeenCalledOnce();
  expect(page().textContent).not.toContain('last time');
  await press('Send');
  expect(shell.send.mock.lastCall![0]).toMatchObject({ kind: 'problem', text: '' });
});

it('leads from a failed reply to a report, but not when only their plan is used up', async () => {
  const failure = (code: string, detail?: string) => (
    <TurnFailure
      error={threadErrorFromNotice({
        code,
        params: { provider: 'Gemini' },
        message: 'No.',
        ...(detail ? { detail } : {}),
      })}
      canRetry
      onRetry={() => undefined}
      onDismiss={() => undefined}
    />
  );
  await show(failure('turn_quota_exceeded', 'the quota'));
  expect(button('Report a problem')).toBeUndefined();
  for (const lost of [
    'getaddrinfo ENOTFOUND api.example.com',
    'fetch failed (ENOTFOUND)',
    'Connection error.',
  ]) {
    await show(failure('turn_failed', lost));
    expect(button('Report a problem')).toBeUndefined();
  }
  await show(failure('turn_failed', 'exit code 1'));
  await press('Report a problem');
  expect(shell.facts).toHaveBeenLastCalledWith('exit code 1');
  // What the screen said is in it, so it is in sight before they send it.
  expect(page().querySelector<HTMLDetailsElement>('form details')!.open).toBe(true);
  expect(fields()[3]!.value).toContain('\n\nexit code 1\n\nthe log');
});

it('is not offered where there is no app around the page', async () => {
  vi.stubGlobal('fairuz', undefined);
  await act(() => openReport('problem'));
  expect(page().querySelector('form')).toBeNull();
});
