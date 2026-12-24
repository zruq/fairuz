import { resolve } from 'node:path';
import {
  type ArtifactPrimitive,
  type SkillDefinition,
  SkillFrontmatterSchema,
} from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { SkillLoader } from '../../../server/src/skills/skill-loader.ts';
import { FileIcon } from '../components/ui/icons.tsx';
import { DECK, notable } from '../plugins/testing/deck.tsx';
import { allPlugins, itemKind, replacePlugins } from '../plugins/plugins.ts';
import { firstPageOpeners, passageAidsFrom, studyAidsFrom } from './use-study-aids.ts';

/** What an aid of a plugin does only when it asks for it. */
const OFF = { onFirstPages: false, recipeOnly: false };

const skill = (
  id: string,
  primitive: ArtifactPrimitive,
  more: { mode?: string; chipLabel?: string; message?: string } = {},
): SkillDefinition => ({
  frontmatter: SkillFrontmatterSchema.parse({
    id,
    name: id,
    description: 'What it is.',
    primitive,
    schemaVersion: 1,
    ...more,
  }),
  // The app's own start by themselves.
  pack: id === 'about-project' ? 'core' : 'reading',
  body: '',
  filePath: `${id}.md`,
  updatedAt: '2026-12-24T00:00:00.000Z',
});

const SKILLS = [
  skill('about-project', 'thread'),
  skill('timed-practice', 'assessment', { chipLabel: 'Practice exam' }),
  ...['a', 'b', 'c'].map((id) => skill(id, 'thread')),
  skill('diagnostic-quiz', 'assessment', {
    chipLabel: 'Check what I know',
    message: 'Quiz me to see what I know.',
  }),
  skill('breakdown', 'thread', { chipLabel: 'Key terms' }),
];

const bundled = new SkillLoader({
  skillsDir: resolve(import.meta.dirname, '../../../../skills'),
  watch: false,
}).list().skills;

it('has ours in the order one goes through something new, and any other one after them', () => {
  const inOrder = ['read-together', 'diagnostic-quiz', 'practice-drill', 'timed-practice'];
  const { suggested, all } = studyAidsFrom(bundled);
  expect(suggested.map((aid) => aid.skillId)).toEqual(inOrder);
  expect(all).toEqual(suggested);
  const more = studyAidsFrom([skill('a', 'thread'), ...bundled]).all;
  expect(more.map((aid) => aid.skillId)).toEqual([...inOrder, 'a']);
});

it('suggests the first few, and still finds the others by name', () => {
  const { suggested, all } = studyAidsFrom(SKILLS);
  const first = ['diagnostic-quiz', 'timed-practice', 'a', 'b', 'c'];
  expect(suggested.map((aid) => aid.skillId)).toEqual(first);
  // The app's own are no study aids.
  expect(all.map((aid) => aid.skillId)).toEqual([...first, 'breakdown']);
  const found = (word: string) =>
    all.filter((aid) => aid.keywords.includes(word)).map((aid) => aid.skillId);
  expect(found('Quiz')).toEqual(['diagnostic-quiz', 'timed-practice']);
});

it('sends what the learner says by picking one, or else its name', () => {
  const { all } = studyAidsFrom(SKILLS);
  const message = (id: string) => all.find((aid) => aid.skillId === id)?.message;
  expect(message('diagnostic-quiz')).toBe('Quiz me to see what I know.');
  expect(message('timed-practice')).toBe('Practice exam');
});

it('suggests as many of plugins as of ours, each plugin in its turn', () => {
  const of = (pluginId: string, kind: string | null, ...names: string[]) =>
    names.map((name) => ({
      ...skill(`${pluginId}/${name}`, kind ? 'thread' : 'assessment'),
      pack: 'plugins',
      plugin: { id: pluginId, kind, tools: [], onPassage: false, ...OFF },
    }));
  const skills = [
    ...SKILLS,
    ...of('flashcards', 'deck', 'make', 'more', 'most', 'all'),
    ...of('exams', null, 'oral', 'written'),
    ...of('flashcards', 'own-data', 'words'),
  ];
  const page = { icon: FileIcon, View: () => null };
  const putBack = replacePlugins([{ ...notable, page }]);
  const { suggested, all } = studyAidsFrom(skills);
  const { icon } = itemKind(DECK)!;
  const ownIcon = allPlugins()[0]!.page!.icon;
  putBack();
  const theirs = [
    'flashcards/make',
    'exams/oral',
    'flashcards/more',
    'exams/written',
    'flashcards/most',
  ];
  const ours = ['diagnostic-quiz', 'timed-practice', 'a', 'b', 'c'];
  expect(suggested.map((aid) => aid.skillId)).toEqual([...ours, ...theirs]);
  // The whole list has them the same way.
  const ids = all.map((aid) => aid.skillId);
  expect(ids).toEqual([...ours, 'breakdown', ...theirs, 'flashcards/all', 'flashcards/words']);
  // Where there are few of ours, those of plugins have the room.
  const few = skills.filter(({ frontmatter: { id } }) => !['b', 'c', 'breakdown'].includes(id));
  const { suggested: more } = studyAidsFrom(few);
  expect(more.filter(({ skillId }) => skillId.includes('/'))).toHaveLength(7);
  // Found by what it makes, and looks like it.
  const [make, oral, words] = ['flashcards/make', 'exams/oral', 'flashcards/words'].map((id) =>
    all.find((aid) => aid.skillId === id),
  );
  expect(make).toMatchObject({ keywords: 'Deck flashcards make', icon });
  expect(oral).toMatchObject({ keywords: 'Quiz exams oral' });
  expect(oral).not.toHaveProperty('icon');
  expect(words).toMatchObject({ keywords: 'Decks flashcards words', icon: ownIcon });
});

/** As a plugin brings it. */
const ofPlugin = (
  id: string,
  more: { label?: string; onPassage?: boolean } = {},
): SkillDefinition => {
  const { label = id, onPassage = false } = more;
  return {
    ...skill(id, 'thread', { chipLabel: label }),
    pack: 'plugins',
    plugin: { ...OFF, id: id.split('/')[0]!, kind: null, tools: [], onPassage },
  };
};

it('has ours as without plugins, wherever those stand in the list', () => {
  const theirs = [ofPlugin('flashcards/any'), ofPlugin('flashcards/more'), ofPlugin('exams/exam')];
  for (const [ours, skills] of [SKILLS, bundled].flatMap((some) => [
    [some, [...some, ...theirs]] as const,
    [some, [...theirs, ...some]] as const,
  ])) {
    const without = studyAidsFrom(ours);
    const { suggested, all } = studyAidsFrom(skills);
    const count = without.suggested.length;
    const inTurns = ['flashcards/any', 'exams/exam', 'flashcards/more'];
    expect(suggested.slice(0, count)).toEqual(without.suggested);
    expect(suggested.slice(count).map(({ skillId }) => skillId)).toEqual(inTurns);
    expect(all.slice(0, without.all.length)).toEqual(without.all);
    expect(all).toHaveLength(without.all.length + theirs.length);
  }
});

it('says which plugin one is from where another has the same name', () => {
  const putBack = replacePlugins([notable]);
  const skills = [
    ...SKILLS,
    ofPlugin('flashcards/terms', { label: 'Key terms' }),
    ofPlugin('flashcards/make', { label: 'Cards' }),
  ];
  const { all } = studyAidsFrom(skills);
  putBack();
  const from = (id: string) => all.find((aid) => aid.skillId === id)!.from;
  expect(from('flashcards/terms')).toBe('Decks');
  expect(from('flashcards/make')).toBeUndefined();
  expect(from('breakdown')).toBeUndefined();
});

it('has a few for a passage, each plugin in its turn', () => {
  const onPassage = true;
  const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) =>
    ofPlugin(`flashcards/${n}`, { onPassage }),
  );
  const skills = [...SKILLS, ...many, ofPlugin('exams/oral', { onPassage }), ofPlugin('exams/no')];
  expect(passageAidsFrom(skills).map((aid) => aid.skillId)).toEqual([
    'flashcards/a',
    'exams/oral',
    'flashcards/b',
    'flashcards/c',
    'flashcards/d',
  ]);
});

it('says on the first pages of a file what the aids of plugins have for it, each in its turn', () => {
  const of = (id: string, next: Partial<SkillDefinition['plugin']>): SkillDefinition => ({
    ...skill(id, 'thread', { message: `Do ${id}` }),
    pack: 'plugins',
    plugin: { ...OFF, id: id.split('/')[0]!, kind: null, tools: [], onPassage: false, ...next },
  });
  const takesReplies = { called: 'plan', tool: 'plans_make', meanwhile: 'Ask.', quizIsIn: '' };
  const skills = [
    ...SKILLS,
    of('before/list', { onFirstPages: true }),
    of('before/more', { onFirstPages: true }),
    of('decks/make', {}),
    of('plans/make', { onFirstPages: true, takesReplies }),
    of('people/who', { onFirstPages: true }),
  ];
  const on = (isLong: boolean) => firstPageOpeners(skills, isLong).map((one) => one.skillId);
  expect(firstPageOpeners(skills, true)[0]).toEqual({
    message: 'Do before/list',
    skillId: 'before/list',
  });
  expect(on(true)).toEqual(['before/list', 'plans/make', 'people/who', 'before/more']);
  // A plan is for more than one sitting.
  expect(on(false)).toEqual(['before/list', 'people/who', 'before/more']);
});
