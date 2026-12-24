import { getWords, pageLinkMarkdown } from 'fairuz';
import { type Chart, fileOf, listIn, type Need, type Reading } from './list';
import * as words from './words';

const row = (cells: readonly (string | number)[]): string =>
  `| ${cells.map((cell) => String(cell).replaceAll('|', '\\|')).join(' | ')} |`;
const table = (head: readonly string[], rows: readonly (string | number)[][]): string =>
  [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

function chartTable(chart: Chart): string {
  if (chart.kind === 'bars') {
    const unit = chart.unit ? ` (${chart.unit})` : '';
    return table(
      ['', ...chart.parts.map((part) => `${part}${unit}`)],
      chart.rows.map(({ label, values }) => [label, ...values]),
    );
  }
  const { x, y, lines } = chart;
  const at = [...new Set(lines.flatMap(({ points }) => points.map(([value]) => value)))];
  return table(
    [x, ...lines.map(({ name }) => `${name} (${y})`)],
    at
      .toSorted((a, b) => a - b)
      .map((value) => [
        value,
        ...lines.map(({ points }) => points.find(([one]) => one === value)?.[1] ?? ''),
      ]),
  );
}

function readingLine(reading: Reading, isOnly: boolean) {
  const { title, author, part, why, address, suits, resourceId } = reading;
  const name = address ? `[${title}](${address})` : `*${title}*`;
  const who = suits && !isOnly ? `${getWords().say(words.forWhom[suits])}: ` : '';
  // Which file it is, once it is in the project.
  const file = resourceId ? ` ${pageLinkMarkdown(resourceId, 1)}` : '';
  return `- ${who}${[name, author, part].filter(Boolean).join(', ')}${file}${why ? `. ${why}` : ''}`;
}

const needTexts = ({ name, uses, told, places, dates, chart, readings, known }: Need) =>
  [
    `**${name}**${known ? ' ✓' : ''}${uses ? `: ${uses}` : ''}`,
    told,
    (places ?? []).map((place) => `- ${place.name}: ${place.about ?? ''}`).join('\n'),
    (dates ?? []).map(({ when, what }) => `- ${when}: ${what}`).join('\n'),
    chart && chartTable(chart),
    readings.map((one) => readingLine(one, readings.length === 1)).join('\n'),
  ].filter(Boolean);

/** As Markdown, for the tutor, a note or the clipboard. */
export function listMarkdown(data: object): string {
  const list = listIn(data);
  if (!list) return '';
  const { book, parts } = list;
  return [
    `# ${[book.title, book.author].filter(Boolean).join(', ')}`,
    ...parts.flatMap((part) => {
      const { number, title, pageNum, begins, remark, needs, notes } = part;
      const file = fileOf(list, part);
      const page = pageNum && file ? ` ${pageLinkMarkdown(file, pageNum)}` : '';
      const start = begins ? ` · ${getWords().say(words.start)}` : '';
      return [
        ...needs.flatMap(needTexts),
        `## ${[number, title].filter(Boolean).join(' ')}${page}${start}`,
        ...(remark ? [remark] : []),
        ...notes.map(({ name, text }) => `**${name}**: ${text}`),
      ];
    }),
  ].join('\n\n');
}
