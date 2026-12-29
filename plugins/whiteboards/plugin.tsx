import { definePlugin } from 'fairuz';
import { lazy } from 'react';
import { carryOver } from './carry-over';
import { describeBoard, isBoardEmpty } from './describe';

/**
 * Drawing by hand: whiteboards, sketches in notes and drawn quiz answers. Excalidraw
 * is large, so it loads when something is drawn or shown for the first time.
 */
export default definePlugin({
  items: {
    board: {
      version: 1,
      View: lazy(() => import('./board-view').then((m) => ({ default: m.BoardView }))),
      hasFind: true,
      toMarkdown: describeBoard,
      toImage: async (data) => (await import('./picture')).boardPicture(data),
      isEmpty: isBoardEmpty,
      carryOver,
      next: { hasOwnToChat: true },
    },
  },
  tools: {
    whiteboards_draw: async (input, core) => (await import('./draw-tool')).draw(input, core),
  },
});
