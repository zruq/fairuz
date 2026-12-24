import { type WorkbenchState, workbenchStore } from './workbench-store.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Pictures in message boxes, and in messages that wait for their turn. */
const waitingIn = ({ composerDrawings, queuedMessages }: WorkbenchState): string[] =>
  [
    ...Object.values(composerDrawings),
    ...Object.values(queuedMessages).flatMap((messages) =>
      messages.map(({ drawings }) => drawings),
    ),
  ].flatMap((drawings) => drawings.map(({ id }) => id));

/**
 * Has the server erase the pictures that nothing uses, once it is there and every day from then on. It
 * can't do so by itself: a picture in a message that is not sent yet is only known here, and would be
 * gone after a day.
 */
export function eraseUnusedDrawings(store = workbenchStore): void {
  const erase = () => {
    const state = store.getState();
    if (state.connection.status !== 'connected') return;
    state.rpcClient?.eraseUnusedDrawings(waitingIn(state)).catch((err: unknown) => {
      console.warn('[fairuz] could not have unused pictures erased:', err);
    });
  };
  store.subscribe(({ connection }, before) => {
    if (connection.status === 'connected' && before.connection.status !== 'connected') erase();
  });
  setInterval(erase, DAY_MS);
}
