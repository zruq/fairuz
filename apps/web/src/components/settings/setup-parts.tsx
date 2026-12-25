import { Trans, useLingui } from '@lingui/react/macro';
import { type FormEvent, useEffect, useState } from 'react';
import type { AiChoice } from '@fairuz/contracts';
import { formatElapsed } from '../../lib/provider-setup.ts';
import { useProviderCatalogs } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';

/** Cancel takes the place of the button that started a step, so a double click must not reach it. */
export const DOUBLE_CLICK_MS = 1_000;

/** What a CLI or its installer printed, as it is: usually English, so it stays left to right. */
export function RawDetail({ text }: { text: string | undefined }) {
  return text ? (
    <pre
      dir="ltr"
      className="mt-1 text-start font-mono text-2xs break-words whitespace-pre-wrap opacity-80"
    >
      {text}
    </pre>
  ) : null;
}

/** Time since `startedAt`, ticking once a second while `active`; null when there is nothing to show. */
export function useElapsed(startedAt: string | null | undefined, active: boolean): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  if (!active || !startedAt) return null;
  const started = Date.parse(startedAt);
  return Number.isNaN(started) ? null : formatElapsed(now - started);
}

/** For a sign-in page that shows a code instead of coming back by itself. */
export function SignInCode({
  isSending,
  onSubmit,
}: {
  isSending: boolean;
  onSubmit: (code: string) => void;
}) {
  const { t } = useLingui();
  const [code, setCode] = useState('');
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!code.trim()) return;
    onSubmit(code.trim());
    setCode('');
  };
  return (
    <form onSubmit={submit} className="mt-2 flex gap-2">
      <input
        type="text"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder={t`If the page shows a code, paste it here`}
        aria-label={t`Sign-in code`}
        autoComplete="off"
        spellCheck={false}
        className="fairuz-field h-7 min-h-0 min-w-0 flex-1 py-0"
      />
      <Button type="submit" variant="secondary" disabled={!code.trim() || isSending}>
        <Trans context="sign-in code">Submit</Trans>
      </Button>
    </form>
  );
}

/** Something for the learner to run in a terminal, to select or copy. */
export function TerminalCommand({ command }: { command: string }) {
  return (
    <code
      dir="ltr"
      className="mt-1 block rounded bg-stone-100 px-2 py-1 font-mono break-all text-stone-800 select-all"
    >
      {command}
    </code>
  );
}

/**
 * Whether a model of Ollama answers. Unless somebody raises it, those have room for far less than the
 * tutor's instructions and tools, and Ollama leaves out the rest without a word (as of 2026-12-26).
 */
export function useIsOllama(ai: AiChoice | null): boolean {
  const [catalog] = useProviderCatalogs(['opencode'], () => false);
  const model = ai?.model ?? catalog?.defaultModelId;
  return ai?.providerId === 'opencode' && model?.startsWith('ollama/') === true;
}

export function OllamaRoom() {
  return (
    <Trans comment="Context length is a setting of the app Ollama: how much a model can take in at once. 64k is a number of tokens">
      Set the context length in Ollama to 64k or more. With less, the model misses most of what
      Fairuz sends it.
    </Trans>
  );
}
