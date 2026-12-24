const running = new Map<string, Promise<unknown>>();

/** One thing at a time for each `key`, such as an item: the next one waits until this one is done. */
export function inTurn<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = running.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  running.set(key, next);
  return next.finally(() => {
    if (running.get(key) === next) running.delete(key);
  });
}
