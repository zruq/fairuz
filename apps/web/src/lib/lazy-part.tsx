import type { AnyRouter } from '@tanstack/react-router';
import { type ComponentType, lazy, useState } from 'react';

/** Loads the code of each part. */
const loads = new Set<() => Promise<unknown>>();

/**
 * A part of the window whose code is not needed for the first screen. Unlike with only `lazy`, one
 * that is loaded is drawn at once: React keeps what a `Suspense` shows meanwhile for 0.3 s at least.
 */
export function lazyPart<P extends object>(
  importer: () => Promise<ComponentType<P>>,
): ComponentType<P> {
  let loaded: ComponentType<P> | null = null;
  const load = async () => {
    loaded ??= await importer();
    return { default: loaded };
  };
  loads.add(load);
  const Later = lazy(load) as ComponentType<P>;
  return function Part(props: P) {
    // The same one for as long as it is on screen: with another it would start anew.
    const [Component] = useState<ComponentType<P>>(() => loaded ?? Later);
    return <Component {...props} />;
  };
}

const whenIdle = () => new Promise<void>((done) => requestIdleCallback(() => done()));

/** What the other pages and parts need, one after the other while nothing else is going on. */
export async function loadPartsAhead(router: AnyRouter): Promise<void> {
  for (const route of Object.values<AnyRouter['routeTree']>(router.routesById)) {
    await whenIdle();
    // One that does not load says so when it is opened.
    await Promise.resolve(router.loadRouteChunk(route)).catch(() => undefined);
  }
  // A font is loaded with the first word in its script, which moves what is around it. The names of the
  // languages in Settings are such words.
  await document.fonts.load(`500 13px ${getComputedStyle(document.body).fontFamily}`, 'العربية');
  // A part can have parts of its own, which join the set as it loads.
  for (const load of loads) {
    await whenIdle();
    await load().catch(() => undefined);
  }
}
