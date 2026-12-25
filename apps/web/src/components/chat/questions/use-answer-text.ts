import { useLingui } from '@lingui/react/macro';
import { type AnswerText, WEEKDAYS, readAnswer } from '@fairuz/contracts';
import { useDayFormat } from '../../../lib/day-format.ts';

/**
 * An answer to one of the tutor's questions as the learner reads it: “An exam or a test, January
 * 14, 2027”. Also what their message says; the tutor gets the exact values beside it.
 */
export function useAnswerText(): AnswerText {
  const { t } = useLingui();
  const format = useDayFormat();
  return (question, answer) => {
    const { day, minutes, weekdays, words } = readAnswer(question, answer);
    const parts = minutes === null ? [] : [format.duration(minutes)];
    if (weekdays.length === WEEKDAYS.length) {
      parts.push(t({ message: 'every day', comment: 'After a study time: “45 min, every day”' }));
    } else if (weekdays.length === WEEKDAYS.length - 1) {
      const off = WEEKDAYS.findIndex((d) => !weekdays.includes(d));
      const weekday = format.weekday(off, 'long');
      parts.push(
        t({
          message: `every day except ${weekday}`,
          comment: 'After a study time: “45 min, every day except Friday”',
        }),
      );
    } else if (weekdays.length > 0) {
      parts.push(format.weekdays(weekdays.map((d) => WEEKDAYS.indexOf(d))));
    }
    parts.push(...words);
    if (day) parts.push(format.fullDay(day));
    else if (question.dateOption !== null && answer[0] === question.dateOption && !words[1]) {
      parts.push(t({ message: 'no date yet', comment: 'After “An exam or a test”, as in a list' }));
    }
    // Side by side, not a list: Arabic would join a list with “and”.
    return parts.reduce(
      (said, part) =>
        said
          ? t({
              message: `${said}, ${part}`,
              comment: 'Two parts of one answer, e.g. “45 min, every day”',
            })
          : part,
      '',
    );
  };
}
