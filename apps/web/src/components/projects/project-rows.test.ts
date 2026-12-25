import type { Project } from '@fairuz/contracts';
import { beforeEach, afterEach, describe, expect, it } from 'vite-plus/test';
import type { ItemData } from '../../plugins/plugin.ts';
import { replacePlugins } from '../../plugins/plugins.ts';
import { savedPlan, STUDY_PLAN } from '../../plugins/testing/plans.tsx';
import type { ShownSource } from '../days/day-sources.ts';
import { itemSource } from '../days/item-source.tsx';
import { rowsOf, sortRows } from './project-rows.ts';

let putBack = () => {};
beforeEach(() => {
  putBack = replacePlugins([STUDY_PLAN]);
});
afterEach(() => putBack());

const TODAY = '2026-12-22';

const project = (id: string, name = id): Project => ({
  id,
  name,
  purpose: '',
  tutorNote: '',
  starts: [],
  setupReplyId: null,
  createdAt: '2026-09-01T09:00:00Z',
  updatedAt: '2026-09-01T09:00:00Z',
});
const plan = (projectId: string, exam: string | null, topics: string[] = []) =>
  savedPlan(
    { id: `${projectId}-${exam}`, projectId, title: 'Plan' },
    { exam, topics: topics.map((title) => ({ id: title, title, state: 'solid' })) },
  );
const ids = (rows: ReturnType<typeof sortRows>) => rows.map((r) => r.project.id);

const NOW = { today: TODAY, freeDays: [] };
/** With what the plugin of the plans says of each. */
const rowsWith = (projects: Project[], plans: ReturnType<typeof plan>[]) => {
  const { standing } = STUDY_PLAN.items!.plan!.next!;
  const standings = plans.flatMap(({ item: { id: key, projectId, title }, data }) => {
    const is = standing!(JSON.parse(data!) as ItemData, NOW);
    return is ? [{ ...is, key, projectId: projectId!, title }] : [];
  });
  const sources = plans.map((saved) => itemSource(saved, { name: '', place: 0 }, NOW)!);
  return rowsOf(projects, standings, sources as unknown as ShownSource[], TODAY);
};

describe('rowsOf', () => {
  it('takes the topics and the next deadline of everything a project has', () => {
    const [law, cell, greek] = rowsWith(
      [project('law'), project('cell'), project('greek')],
      [
        plan('law', '2027-01-14', ['Remedies']),
        plan('law', '2027-01-08', ['Parliament', 'Crown']),
        plan('cell', '2026-12-22', ['Membranes']),
        // Its exam has passed.
        plan('greek', '2026-12-21', ['Verbs']),
      ],
    );
    expect(law!.standings.map(({ text, dots }) => [text, dots!.map((d) => d.title)])).toEqual([
      ['1 of 1 solid', [expect.stringContaining('Remedies')]],
      ['2 of 2 solid', [expect.stringContaining('Parliament'), expect.stringContaining('Crown')]],
    ]);
    expect(law!.deadlines.map(({ day }) => day)).toEqual(['2027-01-08', '2027-01-14']);
    // Today's is still ahead.
    expect(cell!.deadlines[0]?.day).toBe('2026-12-22');
    expect(greek).toMatchObject({ standings: [], deadlines: [] });
  });
});

describe('sortRows', () => {
  const rows = () =>
    rowsWith(
      [
        project('c', 'Unit 10'),
        project('a', 'unit 2'),
        project('b', 'Éthique'),
        project('d', 'Zoo'),
      ],
      [plan('b', '2027-01-20'), plan('d', '2027-01-03')],
    );

  it('keeps the order they come in when sorted by last opened', () => {
    expect(ids(sortRows(rows(), 'opened', 'en'))).toEqual(['c', 'a', 'b', 'd']);
  });

  it('puts the nearest deadline first, then projects without one as they were', () => {
    expect(ids(sortRows(rows(), 'deadline', 'en'))).toEqual(['d', 'b', 'c', 'a']);
  });

  it('sorts names as people do, whatever the accents, case and numbers', () => {
    expect(ids(sortRows(rows(), 'name', 'en'))).toEqual(['b', 'a', 'c', 'd']);
  });
});
