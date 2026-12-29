/** What pages with steps share: which system those are for, and lines to copy. */
const root = document.documentElement;
export const all = (what: string, within: ParentNode = document) => [
  ...within.querySelectorAll<HTMLElement>(what),
];

/** What a script changes has a name in `data-part`. */
export const part = (name: string, within: ParentNode = document) =>
  within.querySelector<HTMLElement>(`[data-part="${name}"]`)!;

/** The address goes along, so that it leads others to the same, but the page stays where it is. */
export const name = (id: string) => history.replaceState(history.state, '', `#${id}`);

/** The steps for one system at a time. */
export function systems(): void {
  for (const tab of all('.tabs [data-system]')) {
    tab.onclick = (e) => {
      e.preventDefault();
      root.dataset['about'] = tab.dataset['system'];
      name(tab.dataset['system']!);
    };
  }
  // From the menu beside the button, for example.
  addEventListener('hashchange', () => {
    const system = all('.system').find(({ id }) => `#${id}` === location.hash);
    if (!system) return;
    root.dataset['about'] = system.id;
    system.scrollIntoView();
  });
}

/** The buttons beside a line for the terminal. */
export function copying(): void {
  for (const button of all('[data-copy]')) {
    const words = button.textContent;
    button.onclick = async () => {
      await navigator.clipboard.writeText(button.dataset['copy']!);
      button.textContent = button.dataset['copied']!;
      setTimeout(() => (button.textContent = words), 1600);
    };
  }
}
