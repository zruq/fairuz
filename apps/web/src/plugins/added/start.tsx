import type { AddedPlugin } from '@fairuz/contracts';
import { Trans } from '@lingui/react/macro';
import type { QueryClient } from '@tanstack/react-query';
import type { PluginCode } from 'fairuz';
import { type ReactNode, useEffect, useState } from 'react';
import { BareWindow, OpeningWindow } from '../../components/boot-screen.tsx';
import { ReportButton } from '../../components/report/report-button.tsx';
import { Button } from '../../components/ui/button.tsx';
import { dismissCrash } from '../../state/report.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { followLostWork } from '../api/saving.ts';
import { addPlugins, type LoadedPlugin } from '../plugins.ts';
import { didNotLoad, followErrors } from './errors.ts';
import { joined, mismatchOf } from './join.tsx';
import { uncoverWhenQuiet } from './last-look.ts';
import { runPlugin } from './modules.ts';
import { takeHowToStart } from './restart.ts';
import { countTakenQuizzes } from '../items/taken-quizzes.ts';
import { useTurnedOff } from './turned-off.tsx';

type Stage = 'loading' | 'asking' | 'ready';

/** Once for the page, whoever renders. There is one client for it. */
const started = new WeakMap<QueryClient, Promise<Stage>>();

/**
 * Loads the plugins from outside before the first thing is drawn. The list stays as it is until
 * the window starts again, so nothing else has to wait for a plugin. Whatever goes wrong here, the
 * app opens.
 */
export function PluginGate({
  queryClient,
  children,
}: {
  queryClient: QueryClient;
  children: ReactNode;
}) {
  const [stage, setStage] = useState<Stage>('loading');
  useEffect(() => {
    let isHere = true;
    const starting = started.get(queryClient) ?? start(queryClient, takeHowToStart());
    started.set(queryClient, starting);
    void starting.then((next) => isHere && setStage(next));
    return () => {
      isHere = false;
    };
  }, [queryClient]);

  // This screen says it, and leads to a report too. Once is enough.
  const isAsking = stage === 'asking';
  useEffect(() => {
    if (isAsking) dismissCrash();
  }, [isAsking]);

  const isLoading = stage === 'loading';
  useEffect(() => {
    if (!isLoading) void uncoverWhenQuiet(queryClient);
  }, [isLoading, queryClient]);

  if (stage === 'ready') return children;
  if (stage === 'loading') return <OpeningWindow />;
  const answer = (withAdded: boolean) => {
    setStage('loading');
    const starting = start(queryClient, withAdded);
    started.set(queryClient, starting);
    void starting.then(setStage);
  };
  return (
    <BareWindow>
      <p role="alert" className="max-w-md text-center text-sm text-balance">
        <Trans>Fairuz wasn’t closed properly last time. A plugin may be the reason.</Trans>
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={() => answer(false)}>
          <Trans>Start without added plugins</Trans>
        </Button>
        <Button onClick={() => answer(true)}>
          <Trans>Start as usual</Trans>
        </Button>
        <ReportButton />
      </div>
    </BareWindow>
  );
}

async function start(queryClient: QueryClient, withAdded: boolean | undefined): Promise<Stage> {
  try {
    await workbenchStore.getState().connectOnce(queryClient);
    // Without a connection the workbench says what is missing.
    if (workbenchStore.getState().connection.status !== 'connected') return 'ready';
    const started = await getReadyRpcClient().startPlugins({ withAdded });
    const { plugins, running, mustAsk, isPaused } = started;
    if (mustAsk) return 'asking';
    // While all of them are off, it waits for a start with them.
    const isNews = ({ offByChange }: AddedPlugin) => offByChange === 'new' && !isPaused;
    useTurnedOff.setState({ plugins: plugins.filter(isNews) });
    if (running.length > 0) followErrors();
    followLostWork();
    // One after the other would add up, and none of them needs another.
    const loaded = await Promise.allSettled(plugins.map((plugin) => load(plugin, running)));
    addPlugins(loaded.map((one) => (one.status === 'fulfilled' ? one.value : null)));
    // Taken when no window was there to see to them, such as one whose marks came late.
    void countTakenQuizzes(queryClient);
  } catch (err) {
    console.error('[fairuz] the added plugins could not be loaded:', err);
  }
  return 'ready';
}

/** Null when nothing is known of it. One that does not load is there with its words. */
async function load(
  { id, json, icons }: AddedPlugin,
  running: readonly string[],
): Promise<LoadedPlugin | null> {
  if (!json) return null;
  const asleep = () => ({ plugin: joined({ json, icons }, null), isRunning: false });
  if (!running.includes(id)) return asleep();
  try {
    const code = await runPlugin(id);
    const wrong = mismatchOf(json, code);
    if (wrong !== null) throw new Error(wrong);
    return { plugin: joined({ json, icons }, code as PluginCode), isRunning: true };
  } catch (err) {
    console.error(`[fairuz] the plugin ${id} could not be loaded:`, err);
    // Before anything asks which plugins are on.
    await didNotLoad(id, err);
    return asleep();
  }
}
