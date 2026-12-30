import { drawingIdOf, markdownToPlainLine, picturesIn } from '@fairuz/contracts';
import type { ComponentProps } from 'react';
import { useDrawingImageUrlBuilder } from '../../../state/use-workbench-data.ts';
import { RichMarkdown } from '../../rich-markdown.tsx';
import type { ShownPicture } from '../../ui/larger-picture.tsx';

/** What a quiz says, with its pictures. */
export function QuizText(
  props: Omit<ComponentProps<typeof RichMarkdown>, 'drawingUrl' | 'showsPictures'>,
) {
  const drawingUrl = useDrawingImageUrlBuilder();
  return <RichMarkdown {...props} drawingUrl={drawingUrl} />;
}

/** The pictures in a text of a quiz, those that can be shown. */
export function usePicturesIn(text: string): ShownPicture[] {
  const drawingUrl = useDrawingImageUrlBuilder();
  return picturesIn(text).flatMap(({ words, address }) => {
    const drawingId = drawingIdOf(address);
    const src = drawingId && drawingUrl(drawingId);
    return src ? [{ src, words: markdownToPlainLine(words) }] : [];
  });
}
