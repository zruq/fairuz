/**
 * Gives the window of Fairuz what lies under it: dragged with the mouse, or pressed. The mark moves
 * as it does in the app (`onboarding/ring.tsx`).
 */
import { all, part } from './steps.ts';

/** As many first pages as the app shows. */
const MOST = 3;
/** How far the stone can go under the arc, and how far the arc leans after it, in degrees. */
const REACH = { side: 2.9, up: 0.7, down: 2.4 };
const TILT = 4;
/** With less than that, it was a click. */
const DRAG = 6;

const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Said to the other windows, which go on with what somebody gave this one. */
export const GIVEN = 'given';
/** What lies under the arc, the last one last. */
export const given = () => all('[data-setup="give"] .ring .thing');

export function give(): void {
  const root = document.querySelector<HTMLElement>('[data-setup="give"]')!;
  const [stage, ring, held, choose] = (['stage', 'ring', 'held', 'choose'] as const).map((name) =>
    part(name, root),
  ) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const buttons = all('[data-thing]', root);
  const thingOf = (button: HTMLElement) => button.querySelector<HTMLElement>('.thing')!;
  const isHeld = (button: HTMLElement) =>
    held.querySelector(`[data-held="${button.dataset['thing']}"]`) !== null;

  addEventListener('pointermove', ({ clientX, clientY }) => {
    if ('full' in ring.dataset) return;
    const box = ring.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) return;
    const x = clientX - (box.left + box.width / 2);
    const y = clientY - (box.top + box.height / 2);
    const far = Math.hypot(x, y) + box.width * 0.2;
    ring.style.setProperty('--x', `${(x / far) * REACH.side}px`);
    ring.style.setProperty('--y', `${(y / far) * (y < 0 ? REACH.up : REACH.down)}px`);
    ring.style.setProperty('--tilt', `${(x / far) * TILT}deg`);
  });

  /** A copy that goes over everything else, from where the thing lies. */
  const lift = (button: HTMLElement) => {
    const thing = thingOf(button);
    const box = thing.getBoundingClientRect();
    const flying = thing.cloneNode(true) as HTMLElement;
    flying.classList.add('flying');
    flying.style.width = `${thing.offsetWidth}px`;
    // From its middle, since it lies a little askew.
    flying.style.left = `${box.left + (box.width - thing.offsetWidth) / 2}px`;
    flying.style.top = `${box.top + (box.height - thing.offsetHeight) / 2}px`;
    root.append(flying);
    return flying;
  };

  const land = async (button: HTMLElement, flying = lift(button)) => {
    const id = button.dataset['thing']!;
    for (const each of buttons) each.setAttribute('aria-pressed', String(each === button));
    for (const note of all('[data-note]', root))
      note.toggleAttribute('data-shown', note.dataset['note'] === id);

    held.querySelector(`[data-held="${id}"]`)?.remove();
    const page = thingOf(button).cloneNode(true) as HTMLElement;
    page.dataset['held'] = id;
    page.style.visibility = 'hidden';
    held.append(page);
    while (held.children.length > MOST) held.firstElementChild!.remove();
    [...held.children].forEach((each, i, { length }) =>
      (each as HTMLElement).style.setProperty('--i', String(i - (length - 1) / 2)),
    );
    for (const each of buttons) each.toggleAttribute('data-in', isHeld(each));

    ring.dataset['full'] = '';
    part('empty', root).hidden = true;
    part('none', root).hidden = true;
    choose.dataset['again'] = '';
    choose.textContent = choose.dataset['more']!;
    if (!isStill) {
      const [from, to] = [flying.getBoundingClientRect(), page.getBoundingClientRect()];
      const x = to.left + to.width / 2 - (from.left + from.width / 2);
      const y = to.top + to.height / 2 - (from.top + from.height / 2);
      const { rotate } = getComputedStyle(page);
      const size = page.offsetWidth / flying.offsetWidth;
      await flying
        .animate([{}, { transform: `translate(${x}px, ${y}px) scale(${size})`, rotate }], {
          duration: 460,
          easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)',
          fill: 'forwards',
        })
        .finished.catch(() => undefined);
    }
    page.style.visibility = '';
    flying.remove();
    document.dispatchEvent(new Event(GIVEN));
  };

  choose.onclick = () => void land(buttons.find((each) => !isHeld(each)) ?? buttons[0]!);

  for (const button of buttons) {
    let wasDragged = false;
    button.onclick = () => {
      if (!wasDragged) void land(button);
      wasDragged = false;
    };
    button.onpointerdown = (down) => {
      wasDragged = false;
      // A finger moves the page, so there it is pressed.
      if (down.pointerType === 'touch' || down.button !== 0) return;
      let flying: HTMLElement | undefined;
      const isOver = ({ clientX, clientY }: PointerEvent) => {
        const box = stage.parentElement!.getBoundingClientRect();
        return (
          clientX > box.left && clientX < box.right && clientY > box.top && clientY < box.bottom
        );
      };
      const listening = new AbortController();
      const { signal } = listening;
      const move = (e: PointerEvent) => {
        const [x, y] = [e.clientX - down.clientX, e.clientY - down.clientY];
        if (!flying) {
          if (Math.hypot(x, y) < DRAG) return;
          wasDragged = true;
          flying = lift(button);
          button.dataset['out'] = '';
          document.documentElement.style.cursor = 'grabbing';
        }
        flying.style.translate = `${x}px ${y}px`;
        ring.toggleAttribute('data-dragging', isOver(e));
      };
      const end = async (e: PointerEvent) => {
        listening.abort();
        document.documentElement.style.cursor = '';
        delete ring.dataset['dragging'];
        if (!flying) return;
        if (e.type === 'pointerup' && isOver(e)) {
          delete button.dataset['out'];
          return land(button, flying);
        }
        // Back to where it was.
        if (!isStill) {
          const way = { duration: 260, easing: 'ease-out' };
          await flying.animate([{}, { translate: '0px 0px' }], way).finished.catch(() => undefined);
        }
        flying.remove();
        delete button.dataset['out'];
      };
      addEventListener('pointermove', move, { signal });
      addEventListener('pointerup', (e) => void end(e), { signal });
      addEventListener('pointercancel', (e) => void end(e), { signal });
    };
  }
}
