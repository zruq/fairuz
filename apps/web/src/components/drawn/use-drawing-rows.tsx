import { ph, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { Crop, TutorDrawing } from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { type ReaderDrawings, useTutorDrawings } from '../../state/tutor-drawings.ts';
import type { ReaderNotice } from '../pdf/use-highlight-in-use.ts';
import { PenIcon } from '../ui/icons.tsx';
import { TutorDrawingRow } from './drawing-row.tsx';

/** The tutor's drawings in the list of highlights, and what the learner can do with them there. */
export interface DrawingRows {
  /** Those that stay, in the order of the file. */
  drawings: readonly TutorDrawing[];
  renderDrawing: (drawing: TutorDrawing) => ReactNode;
  /** Takes marks and drawings of the tutor off at once. */
  onRemoveAll: (marks: readonly Crop[]) => void;
}

export function useDrawingRows(
  resourceId: string,
  { kept }: ReaderDrawings,
  {
    onShow,
    setNotice,
    removeMarks,
  }: {
    onShow: (drawing: TutorDrawing) => void;
    setNotice: (notice: ReaderNotice) => void;
    /** `undo` brings back what went with them. */
    removeMarks: (marks: readonly Crop[], undo?: () => void) => void;
  },
): DrawingRows {
  const { t } = useLingui();
  const { change } = useTutorDrawings(resourceId);
  // What goes wrong comes back on the page by itself.
  const put = (ids: readonly string[], to: 'kept' | 'removed') =>
    void change(ids, to).catch(() => {});
  const remove = (drawings: readonly TutorDrawing[]) => {
    const ids = drawings.map(({ id }) => id);
    put(ids, 'removed');
    setNotice({
      Icon: PenIcon,
      text: t({
        message: plural(ph({ count: ids.length }), {
          one: '# drawing removed',
          other: '# drawings removed',
        }),
        comment: 'Things that the tutor had drawn on pages of a file',
      }),
      action: { label: t`Undo`, run: () => put(ids, 'kept') },
    });
  };
  return {
    drawings: kept,
    renderDrawing: (drawing) => (
      <TutorDrawingRow
        drawing={drawing}
        onOpen={() => onShow(drawing)}
        onRemove={() => remove([drawing])}
      />
    ),
    onRemoveAll: (marks) => {
      if (marks.length === 0) {
        remove(kept);
        return;
      }
      const ids = kept.map(({ id }) => id);
      if (ids.length > 0) put(ids, 'removed');
      removeMarks(marks, ids.length > 0 ? () => put(ids, 'kept') : undefined);
    },
  };
}
