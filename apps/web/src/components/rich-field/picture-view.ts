import type { PictureInAnswer } from '@fairuz/contracts';
import { createContext, type ReactNode } from 'react';

/**
 * A picture in the text of a field. It has a `sketchId` when they can go on drawing it, which they
 * can't with the copy of a sketch.
 */
export interface PictureInField extends PictureInAnswer {
  isSelected: boolean;
  remove: () => void;
}

/** How the pictures in a field are shown. Without this they look as in a note. */
export const PictureView = createContext<((picture: PictureInField) => ReactNode) | null>(null);
