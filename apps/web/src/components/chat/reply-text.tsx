import type { Drew, MessageStep } from '@fairuz/contracts';
import { type ComponentProps, useMemo } from 'react';
import { lightForAMoment, lightNumber, useShowable } from '../../state/tutor-drawings.ts';
import { drawnIn } from './drawn-rows.tsx';
import { MessageText } from './message-text.tsx';

/** What the tutor writes. The numbers of what it drew stand there as on the page. */
export function ReplyText({
  steps,
  onShowDrawing,
  ...props
}: Omit<ComponentProps<typeof MessageText>, 'sent' | 'drawn'> & {
  steps: readonly MessageStep[];
  onShowDrawing: (drew: Drew) => void;
}) {
  const drew = useMemo(() => drawnIn(steps), [steps]);
  const showable = useShowable(drew);
  // Of one that was taken off, or that never came to be, a number is only a letter.
  const drawings = drew.filter(({ drawingId }) => showable.has(drawingId));
  const numbers = [...new Set(drawings.flatMap((one) => one.numbers))].join('');
  /** The last one that has it: a reply can speak of several. */
  const drawingOf = (number: number) => drawings.findLast((one) => one.numbers.includes(number));
  return (
    <MessageText
      {...props}
      drawn={
        numbers === ''
          ? undefined
          : {
              numbers,
              onPoint: (number) => {
                const one = number === null ? undefined : drawingOf(number);
                lightNumber(one?.drawingId ?? null, number ?? 0);
              },
              onPress: (number, isTouch) => {
                const one = drawingOf(number);
                if (!one) return;
                onShowDrawing(one);
                // Nothing stays over it that could stop pointing.
                if (isTouch) lightForAMoment(one.drawingId, number);
              },
            }
      }
    />
  );
}
