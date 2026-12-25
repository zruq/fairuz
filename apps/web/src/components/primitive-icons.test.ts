import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ArtifactPrimitiveSchema } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { studyAidIcon } from './primitive-icons.ts';

const SKILLS = join(import.meta.dirname, '../../../../skills');

it('gives everything that can be made an icon of its own', () => {
  const aids = globSync('*/*.md', { cwd: SKILLS }).flatMap((file) => {
    const text = readFileSync(join(SKILLS, file), 'utf8');
    const field = (name: string) => new RegExp(`^${name}: *(\\S+)`, 'm').exec(text)?.[1];
    const primitive = ArtifactPrimitiveSchema.safeParse(field('primitive')).data;
    return primitive && primitive !== 'thread' ? [{ skillId: field('id') ?? file, primitive }] : [];
  });
  // They were found.
  expect(aids.length).toBeGreaterThanOrEqual(3);
  const byIcon = Map.groupBy(aids, studyAidIcon);
  const shared = [...byIcon.values()].filter((same) => same.length > 1);
  expect(shared.map((same) => same.map((aid) => aid.skillId))).toEqual([]);
});
