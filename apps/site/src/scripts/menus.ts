/** Every `<details>` here is a menu. A click elsewhere closes it, and so do Escape, a choice and Tab. */
export function menus(): void {
  for (const menu of document.querySelectorAll('details')) closes(menu);
}

function closes(menu: HTMLDetailsElement): void {
  document.addEventListener('pointerdown', ({ target }) => {
    if (!menu.contains(target as Node)) menu.open = false;
  });
  menu.addEventListener('focusout', ({ relatedTarget }) => {
    if (relatedTarget && !menu.contains(relatedTarget as Node)) menu.open = false;
  });
  // What is chosen can be a part of the same page.
  menu.addEventListener('click', ({ target }) => {
    if ((target as Element).closest('a')) menu.open = false;
  });
  menu.addEventListener('keydown', ({ key, shiftKey, target }) => {
    // It can be the last thing on a page, and then nothing says where the focus went.
    const isLast = target === [...menu.querySelectorAll('a')].at(-1);
    if (key === 'Tab' && !shiftKey && isLast) menu.open = false;
    if (key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary')!.focus();
  });
}
