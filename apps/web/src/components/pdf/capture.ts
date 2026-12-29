import {
  type CaptureKind,
  type Crop,
  type NormalizedBBox,
  type PageSpot,
  type Placed,
  type Spot,
  type TextSpot,
} from '@fairuz/contracts';

/** What the learner has selected and not saved yet. */
export interface Selected<S extends Spot = Spot> extends Placed {
  spot: S;
  captureKind: CaptureKind;
  extractedText: string;
  /** Its text alone would lose something, so a picture goes with it. */
  attachPng: boolean;
}
/** On a page of a PDF. */
export type PendingSelection = Selected<PageSpot>;
/** In the text of a file. */
export type TextSelection = Selected<TextSpot>;

export type CaptureSubmission = Selected & {
  /** `highlight` only saves it; the others also put it in the message box of a chat. */
  mode: 'new_thread' | 'add_to_current' | 'highlight';
};

/** A highlight on a page of a PDF, and one in a text. A file has only one kind of them. */
export type PageCrop = Crop & { spot: PageSpot };
export type TextCrop = Crop & { spot: TextSpot };
export const isOnPage = (crop: Crop): crop is PageCrop => crop.spot.in === 'page';
export const isInText = (crop: Crop): crop is TextCrop => crop.spot.in === 'text';

/** What to save to have a highlight again that was removed. `boxes` are its lines on the page. */
export function captureAgain(crop: Crop, boxes?: NormalizedBBox[]): CaptureSubmission {
  const { spot, pageNum, captureKind, extractedText, imagePath } = crop;
  return {
    pageNum,
    // An area has none, and is told from others by that.
    spot: spot.in === 'page' && captureKind !== 'crop' && boxes ? { ...spot, boxes } : spot,
    captureKind,
    extractedText,
    attachPng: imagePath !== null,
    mode: 'highlight',
  };
}
