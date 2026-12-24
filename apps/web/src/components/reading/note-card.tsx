import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { NormalizedBBox, ReadingPart, TextSettings, TextTheme } from '@fairuz/contracts';
import { type RefObject, useMemo, useRef, useState } from 'react';
import { fitWide } from '@fairuz/contracts/in-page';
import { dressFrame, frameDocument, framePolicy } from '../../lib/text-style.ts';
import { usePlaceBeside } from '../pdf/use-place-beside.ts';

/** A footnote, shown where its sign is. It has a frame of its own, for the same reasons. */
export function NoteCard({
  box,
  viewport,
  content,
  files,
  settings,
  theme,
  ratio,
  page,
  onGo,
  onLink,
}: {
  box: NormalizedBBox;
  viewport: RefObject<HTMLElement | null>;
  /** The part the note is in, with nothing else in its body. */
  content: ReadingPart;
  files: string;
  settings: TextSettings;
  theme: TextTheme;
  ratio: number;
  /** The page the note is on. */
  page: string;
  onGo: () => void;
  onLink: (link: Element) => void;
}) {
  const { t } = useLingui();
  const { ref, style } = usePlaceBeside(box, undefined, viewport);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(0);
  const html = useMemo(
    () =>
      frameDocument(content, { files, policy: framePolicy(files, window.location.origin), theme }),
    [content, files, theme],
  );
  const label = t({
    message: 'Footnote',
    comment: 'Screen-reader name of a footnote shown in place',
  });

  function show() {
    const document = frame.current?.contentDocument;
    if (!document?.body || document.URL !== 'about:srcdoc') return;
    const root = document.documentElement;
    dressFrame(root, { settings, theme, ratio, windowHeight: 400 });
    root.setAttribute('data-fairuz-note', '');
    fitWide(document);
    for (const type of ['click', 'auxclick'] as const) {
      document.addEventListener(type, (e) => {
        const link = (e.target as Element | null)?.closest?.('a[href]');
        if (!link) return;
        e.preventDefault();
        if (type === 'click') onLink(link);
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      frame.current?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    setHeight(root.getBoundingClientRect().height);
  }

  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      style={{ ...style, width: 'min(28rem, calc(100% - 1rem))' }}
      className="fairuz-sheet absolute z-20 flex max-h-72 flex-col overflow-hidden"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <iframe
          ref={frame}
          title={label}
          sandbox="allow-same-origin"
          srcDoc={html}
          onLoad={show}
          className="block w-full border-0"
          style={{ height, colorScheme: theme.dark ? 'dark' : 'light' }}
        />
      </div>
      <button
        type="button"
        onClick={onGo}
        className="shrink-0 cursor-pointer border-t border-stone-200 px-3 py-1.5 text-start text-xs text-quiet hover:bg-tint hover:text-tint-words focus-visible:-outline-offset-2"
      >
        <Trans>Go to page {ph({ page })}</Trans>
      </button>
    </div>
  );
}
