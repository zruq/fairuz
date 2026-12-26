/** The button that copies a line for an AI, and shows it under that. What it returns puts another wish in it. */
export function copyLine(box: HTMLElement): (wish: string) => void {
  const [button, shown] = ['copy', 'line'].map((name) =>
    box.querySelector<HTMLElement>(`[data-part='${name}']`)!,
  ) as [HTMLElement, HTMLElement];
  const { line, copied } = button.dataset as { line: string; copied: string };
  const says = button.textContent;
  let timer = 0;
  const select = () => getSelection()?.selectAllChildren(shown);
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(shown.textContent.trim());
      button.textContent = copied;
      clearTimeout(timer);
      timer = window.setTimeout(() => (button.textContent = says), 2200);
    } catch {
      // Then it is selected, and they copy it themselves.
      select();
    }
  };
  // The address of the guide.
  const link = shown.querySelector('bdi')!;
  return (wish) => {
    // With what somebody wrote, so nothing in it can be read as HTML.
    const parts = line
      .split(/(\{\w+\})/)
      .map((part) => ({ '{link}': link, '{wish}': wish })[part] ?? part);
    shown.replaceChildren(...parts);
  };
}
