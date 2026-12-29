/** On a phone, which Fairuz does not run on, the button sends the link on instead. The browser makes
 * a whole address of it. */
export function sends(): void {
  for (const button of document.querySelectorAll<HTMLElement>('[data-send]')) {
    button.onclick = () =>
      navigator
        .share({ title: 'Fairuz', url: button.dataset['send']! })
        .catch(({ name }: Error) => {
          // Closing the menu is fine. When there is none after all, the usual button is back.
          if (name !== 'AbortError') delete document.documentElement.dataset['system'];
        });
  }
}
