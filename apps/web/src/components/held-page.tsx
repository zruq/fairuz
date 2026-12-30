import {
  Component,
  createContext,
  createRef,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
} from 'react';
import { create } from 'zustand';
import { painted } from '../lib/painted.ts';
import { stillOf } from '../lib/still-of.ts';

/** How many pages are waited for: see `LoadingLine`. */
export const useHeldPages = create(() => ({ count: 0 }));
const waitFor = (by: 1 | -1) => useHeldPages.setState(({ count }) => ({ count: count + by }));

/** Longer than this, and the page is shown as it is. It says itself what is still loading. */
const MOST_MS = 5000;

/** Holds the page back that it is called in, and gives the end of that. */
const PageHold = createContext<(() => () => void) | null>(null);

/** While `isLoading`, the page that this is on is not shown yet, and the one before it stays. */
export function useHoldsPage(isLoading: boolean): void {
  const hold = useContext(PageHold);
  useLayoutEffect(() => (isLoading ? hold?.() : undefined), [isLoading, hold]);
}

/** Lets go of the page around it: what is in here can take its time, as something small in a note. */
export const HoldsNoPage = ({ children }: { children: ReactNode }) => (
  <PageHold value={null}>{children}</PageHold>
);

/** Says once for each page that nothing in it is loading any more: at once, if nothing was. */
function WhenReady({
  pageKey,
  onReady,
  children,
}: {
  pageKey: string;
  onReady: () => void;
  children: ReactNode;
}) {
  const around = useContext(PageHold);
  const holds = useRef(0);
  const isOver = useRef(false);
  const latest = useRef(onReady);
  latest.current = onReady;
  const say = useCallback(() => {
    if (isOver.current) return;
    isOver.current = true;
    latest.current();
  }, []);
  const hold = useCallback(() => {
    const endAround = around?.();
    holds.current += 1;
    return () => {
      endAround?.();
      holds.current -= 1;
      // Something else can start to load where this ended, or be drawn a moment later.
      void painted().then(() => {
        if (holds.current === 0) say();
      });
    };
  }, [around, say]);
  useLayoutEffect(() => {
    isOver.current = false;
    if (holds.current === 0) say();
    const timer = window.setTimeout(say, MOST_MS);
    return () => {
      isOver.current = true;
      window.clearTimeout(timer);
    };
  }, [pageKey, say]);
  return <PageHold value={hold}>{children}</PageHold>;
}

interface HeldPageProps {
  /** Another page has another one. */
  pageKey: string;
  /** Pages of another place are not held here, but around that. */
  place?: string;
  className?: string;
  children: ReactNode;
}

/**
 * One page after the other. The last one stays on the screen, as a still, until the next has loaded
 * what it shows. So nobody sees an empty page in between.
 */
export class HeldPage extends Component<HeldPageProps> {
  private readonly page = createRef<HTMLDivElement>();
  private readonly over = createRef<HTMLDivElement>();
  private readyKey: string | null = null;
  private still: ReturnType<typeof stillOf> | null = null;
  private isWaiting = false;

  override getSnapshotBeforeUpdate(before: HeldPageProps): null {
    const { pageKey, place } = this.props;
    // While one is up, the page under it was never seen, and gets none.
    const { current: page } = this.page;
    const { current: over } = this.over;
    if (before.pageKey !== pageKey && before.place === place && !this.still && page && over) {
      this.still = stillOf(page, over);
    }
    return null;
  }

  override componentDidUpdate(before: HeldPageProps): void {
    if (before.pageKey === this.props.pageKey || !this.still || this.isWaiting) return;
    if (this.readyKey === this.props.pageKey) {
      this.end();
      return;
    }
    this.still.show();
    this.page.current!.dataset.held = '';
    this.isWaiting = true;
    waitFor(1);
  }

  override componentWillUnmount(): void {
    this.end();
  }

  private end(): void {
    this.still?.remove();
    this.still = null;
    if (this.page.current) delete this.page.current.dataset.held;
    if (this.isWaiting) waitFor(-1);
    this.isWaiting = false;
  }

  override render() {
    const { pageKey, className = '', children } = this.props;
    return (
      <div className="held-page">
        <div ref={this.page} className={className}>
          <WhenReady
            pageKey={pageKey}
            onReady={() => {
              this.readyKey = pageKey;
              if (this.isWaiting) this.end();
            }}
          >
            {children}
          </WhenReady>
        </div>
        {/* A place of its own: with something new beside it, all styles of a page are worked out again. */}
        <div ref={this.over} />
      </div>
    );
  }
}
