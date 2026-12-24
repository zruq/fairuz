import { type ServerActivity, type UpdateState, UpdateStateSchema } from '@fairuz/contracts';
import { create } from 'zustand';
import type { FairuzUpdatesBridge } from '../global.d.ts';
import { workbenchStore } from './workbench-store.ts';

/** A server that is busy or gone must not keep the learner from restarting. */
const ACTIVITY_TIMEOUT_MS = 2_000;

/** What the desktop shell last said about updates; `off` without it. */
export const useUpdateState = create<{ state: UpdateState }>(() => ({ state: { phase: 'off' } }));

/** Once per page. */
export function followUpdates(bridge: Pick<FairuzUpdatesBridge, 'getState' | 'onState'>): void {
  let heard = false;
  const show = (value: unknown) => {
    const { data } = UpdateStateSchema.safeParse(value);
    if (data) useUpdateState.setState({ state: data });
  };
  bridge.onState((state) => {
    heard = true;
    show(state);
  });
  void bridge
    .getState()
    .then((state) => {
      // A change that arrived while asking is newer than this answer.
      if (!heard) show(state);
    })
    .catch(() => undefined);
}

export type RestartCost = keyof ServerActivity;

/** What restarting now would stop. Messages not sent yet are still there afterwards. */
export async function restartCosts(): Promise<RestartCost[]> {
  const { rpcClient } = workbenchStore.getState();
  const activity = await Promise.race([
    rpcClient?.activity().catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ACTIVITY_TIMEOUT_MS)),
  ]);
  return (['turn', 'install', 'signIn', 'backup'] as const).filter((what) => activity?.[what]);
}
