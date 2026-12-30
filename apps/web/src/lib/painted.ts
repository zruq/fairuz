/** Waits until what was just changed is on the screen. A window that is hidden draws nothing. */
export const painted = (): Promise<void> =>
  new Promise((done) => {
    requestAnimationFrame(() => setTimeout(done));
    setTimeout(done, 100);
  });
