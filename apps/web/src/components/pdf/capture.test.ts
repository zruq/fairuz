import type { Crop } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { captureAgain } from './capture.ts';

const bbox = { x: 0.1, y: 0.1, width: 0.4, height: 0.2 };
const crop = (captureKind: Crop['captureKind']) =>
  ({
    pageNum: 3,
    spot: { in: 'page', bbox, boxes: [] },
    captureKind,
    extractedText: 'A cell',
    imagePath: null,
  }) as unknown as Crop;

describe('a highlight that is brought back', () => {
  it('is in the same place, so that it is the same one', () => {
    expect(captureAgain(crop('crop'), [bbox]).spot).toEqual({ in: 'page', bbox, boxes: [] });
    expect(captureAgain(crop('text_highlight'), [bbox]).spot).toEqual({
      in: 'page',
      bbox,
      boxes: [bbox],
    });
  });
});
