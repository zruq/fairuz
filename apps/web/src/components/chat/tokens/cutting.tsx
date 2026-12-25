import type { Crop } from '@fairuz/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isRtl } from '../../../lib/pdf-words.ts';
import {
  JOIN,
  type PictureText,
  type PictureWord,
  readPictureText,
  wrapWords,
} from './picture-text.ts';

/* A passage looks as it does on its page: words under a yellow pen. The colours are fixed, since
   paper stays paper in both themes. */

/** The words in a passage's picture; `null` while reading it, `false` without one or when its words can't be told apart. */
export function usePictureText(crop: Crop, src: string | null): PictureText | null | false {
  const [text, setText] = useState<{ src: string; text: PictureText | null } | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    void readPictureText(crop, src, isRtl(crop.extractedText)).then((read) => {
      if (live) setText({ src, text: read });
    });
    return () => {
      live = false;
    };
    // The picture's address is new whenever what it shows is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  if (!src) return false;
  if (text?.src !== src) return null;
  return text.text ?? false;
}

function Piece({
  text,
  piece,
  scale,
  height,
  drop = 0,
}: {
  text: PictureText;
  piece: PictureWord;
  scale: number;
  height: number;
  /** How far under the top of its row it starts. */
  drop?: number;
}) {
  return (
    <span
      className="fairuz-cutting-piece"
      style={{
        width: piece.w * scale,
        height,
        marginTop: drop,
        backgroundImage: `url("${text.src}")`,
        backgroundSize: `${text.width * scale}px ${text.height * scale}px`,
        backgroundPosition: `${-piece.x * scale}px ${-(text.lines[piece.line]?.y ?? 0) * scale}px`,
      }}
    />
  );
}

/** A passage as printed, wrapped like text to any width, at reading size. */
export function PictureLines({ text, alt }: { text: PictureText; alt: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { scale, lines, baselines, words, rtl } = text;
  const baseline = (piece: PictureWord) => baselines[piece.line] ?? 0;
  const join = JOIN * (lines[0]?.h ?? 0);
  const rows = useMemo(
    () => (width > 0 ? wrapWords(words, (width - 6) / scale, join) : []),
    [words, width, scale, join],
  );
  return (
    <span
      ref={ref}
      role="img"
      aria-label={alt}
      dir={rtl ? 'rtl' : 'ltr'}
      className="-mx-[3px] flex min-h-4 flex-col gap-0.5"
    >
      {rows.map((row, i) => {
        // Words from two lines stand on the same one here.
        const lowest = Math.max(...row.map(baseline));
        return (
          <span key={i} className="fairuz-cutting-row" style={{ columnGap: join * scale }}>
            {row.map((piece) => (
              <Piece
                key={`${piece.line}-${piece.x}`}
                text={text}
                piece={piece}
                scale={scale}
                height={(lines[piece.line]?.h ?? 0) * scale}
                drop={(lowest - baseline(piece)) * scale}
              />
            ))}
          </span>
        );
      })}
    </span>
  );
}

/** Room for a line of print in a token, in pixels. */
const TOKEN_LINE = 18;

/** The first words of a passage's picture, small enough to stand in a line of text. */
export function PictureStart({ text, maxWidth }: { text: PictureText; maxWidth: number }) {
  const line = text.words[0]?.line ?? 0;
  const printed = text.lines[line]?.h || TOKEN_LINE;
  // Its letters are a little smaller than those of the sentence, however tight the line is.
  const scale = Math.min(TOKEN_LINE / printed, text.scale * 0.8);
  const pieces = useMemo(
    () =>
      wrapWords(
        text.words.filter((w) => w.line === line),
        maxWidth / scale,
        0,
      )[0] ?? [],
    [text, line, maxWidth, scale],
  );
  return (
    <span
      aria-hidden
      className="isolate flex overflow-hidden bg-[#ffeb9e]"
      style={{ maxWidth }}
      dir={text.rtl ? 'rtl' : 'ltr'}
    >
      {pieces.map((piece) => (
        <Piece key={piece.x} text={text} piece={piece} scale={scale} height={printed * scale} />
      ))}
    </span>
  );
}

/** A passage as text alone, in the reading font. */
export function TextLines({ text }: { text: string }) {
  return (
    <p dir="auto" className="font-reading text-[0.8125rem] leading-6">
      <span className="fairuz-cutting-text">{text}</span>
    </p>
  );
}

/** An area is framed by its corners, as on its page. */
export function Corners() {
  const corner = 'absolute size-2 border-[#017e99]/75';
  return (
    <>
      <i className={`${corner} top-0 left-0 rounded-tl-xs border-t-2 border-l-2`} />
      <i className={`${corner} top-0 right-0 rounded-tr-xs border-t-2 border-r-2`} />
      <i className={`${corner} bottom-0 left-0 rounded-bl-xs border-b-2 border-l-2`} />
      <i className={`${corner} right-0 bottom-0 rounded-br-xs border-r-2 border-b-2`} />
    </>
  );
}

/** Style for paper in the dark theme: white, a little dimmed. */
export const PAPER = 'fairuz-paper bg-[#ffffff] text-[#172225]';
