import {
  type ArtifactPrimitive,
  OWN_DATA_KIND,
  type PluginItem,
  READ_TOGETHER_SKILL_ID,
  type SkillDefinition,
} from '@fairuz/contracts';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useMemo } from 'react';
import { i18n } from '../i18n/i18n.ts';
import { skillText } from '../lib/default-titles.ts';
import { PRIMITIVE_LABELS } from '../lib/labels.ts';
import { CHECK, type Opener, QUIZ, READ } from '../lib/openers.ts';
import type { ItemKind } from '../plugins/plugin.ts';
import { allPlugins, itemKind } from '../plugins/plugins.ts';
import { usePlugins } from '../plugins/use-plugins.ts';
import { useSkillsData } from './use-workbench-data.ts';

export interface StudyAid {
  skillId: string;
  label: string;
  /** What it makes. */
  primitive: ArtifactPrimitive;
  /** What goes out to the tutor when it is picked. */
  message: string;
  /** Other words it is found by: what it makes, such as “quiz”, and its id. */
  keywords: string;
  /** Of what it makes, when that is a plugin's own. */
  icon?: ItemKind['icon'];
  /** The name of its plugin, where another one beside it is called the same. */
  from?: string;
}

/** Of our own, and as many of those that plugins bring, which have what ours leave as well. */
const MAX_SUGGESTED = 5;

/** What it makes of a plugin's own: one of its items, or something for what it keeps for itself. */
function ownOf({
  plugin,
}: SkillDefinition): { name: ItemKind['name']; icon?: ItemKind['icon'] } | null {
  if (!plugin?.kind) return null;
  if (plugin.kind !== OWN_DATA_KIND) return itemKind({ pluginId: plugin.id, kind: plugin.kind });
  const from = allPlugins().find(({ id }) => id === plugin.id);
  return from ? { name: from.name, icon: from.page?.icon } : null;
}

/** What makes it easy to find: “Check what I know” is a quiz, and does not say so. */
function kindLabel(skill: SkillDefinition) {
  const { id, primitive } = skill.frontmatter;
  const own = ownOf(skill);
  if (own) return own.name;
  if (id === READ_TOGETHER_SKILL_ID) return msg({ message: 'Guide', context: 'study aid' });
  return PRIMITIVE_LABELS[primitive];
}

export interface StudyAids {
  /** The first few. */
  suggested: StudyAid[];
  /** Every one, to look one up by name. */
  all: StudyAid[];
}

/** Ours, as one goes through something new: read it, see what stayed, practise, then a test. */
const OUR_ORDER = [READ, CHECK, QUIZ, 'timed-practice'];

/** What the tutor can make on request, in the interface language and the same order everywhere. */
export function studyAidsFrom(skills: readonly SkillDefinition[]): StudyAids {
  const made = skills.filter((s) => s.pack !== 'core');
  const place = ({ frontmatter: { id } }: SkillDefinition) =>
    OUR_ORDER.includes(id) ? OUR_ORDER.indexOf(id) : OUR_ORDER.length;
  const ours = made.filter((s) => !s.plugin).toSorted((a, b) => place(a) - place(b));
  const theirs = inTurns(made.filter((s) => s.plugin));
  const aids = toAids([...ours, ...theirs]);
  // Ours would otherwise take all the room, and nobody would see what a plugin can do.
  const first = ours.slice(0, MAX_SUGGESTED);
  const suggested = [...first, ...theirs.slice(0, 2 * MAX_SUGGESTED - first.length)];
  return { suggested: suggested.map((s) => aids.get(s)!), all: [...aids.values()] };
}

/** What the learner says to start one. */
const openerOf = (skill: SkillDefinition): Opener => ({
  message: skillText(skill).message,
  skillId: skill.frontmatter.id,
});

/**
 * What can be said on the first pages of a file. What takes several replies to make is for more than
 * one sitting.
 */
export const firstPageOpeners = (skills: readonly SkillDefinition[], isLong: boolean): Opener[] =>
  inTurns(
    skills.filter(({ plugin }) => plugin?.onFirstPages && (isLong || !plugin.takesReplies)),
  ).map(openerOf);

/**
 * The same for a project as a whole: what is made with the learner over several replies, such as a study
 * plan, until the project has one.
 */
export const projectOpeners = (
  skills: readonly SkillDefinition[],
  items: readonly Pick<PluginItem, 'pluginId' | 'kind'>[],
): Opener[] =>
  inTurns(
    skills.filter(
      ({ plugin }) =>
        plugin?.takesReplies &&
        !items.some(({ pluginId, kind }) => pluginId === plugin.id && kind === plugin.kind),
    ),
  ).map(openerOf);

/** Those of a plugin that are offered on the first pages of a file, as they are said there. */
export function useFirstPageMessages(pluginId: string): readonly string[] {
  const skills = useSkillsInUse();
  return skills
    .filter(({ plugin }) => plugin?.id === pluginId && plugin.onFirstPages)
    .map((skill) => skillText(skill).message);
}

/** Those for a passage that is selected, whatever file it is in. */
export function passageAidsFrom(skills: readonly SkillDefinition[]): readonly StudyAid[] {
  const fitting = skills.filter(({ plugin }) => plugin?.onPassage);
  return [...toAids(inTurns(fitting).slice(0, MAX_SUGGESTED)).values()];
}

/** As they stand in one list, where two can be called the same. */
function toAids(skills: readonly SkillDefinition[]): Map<SkillDefinition, StudyAid> {
  const aids = new Map(skills.map((skill) => [skill, toAid(skill)]));
  const labels = [...aids.values()].map(({ label }) => label);
  for (const [{ plugin }, aid] of aids) {
    const { name } = allPlugins().find(({ id }) => id === plugin?.id) ?? {};
    if (name && labels.filter((label) => label === aid.label).length > 1) aid.from = i18n._(name);
  }
  return aids;
}

function toAid(skill: SkillDefinition): StudyAid {
  const { label, message } = skillText(skill);
  const { id, primitive } = skill.frontmatter;
  const keywords = `${i18n._(kindLabel(skill))} ${id.replace(/[-_/]/g, ' ')}`;
  const icon = ownOf(skill)?.icon;
  return { skillId: id, label, primitive, message, keywords, ...(icon && { icon }) };
}

/** The first of each plugin, then the second of each, so that one with many leaves room for others. */
function inTurns(skills: readonly SkillDefinition[]): SkillDefinition[] {
  const place = (skill: SkillDefinition) =>
    skills.filter((s) => s.plugin?.id === skill.plugin?.id).indexOf(skill);
  return skills.toSorted((a, b) => place(a) - place(b));
}

/** Those of plugins that are off are nowhere. */
export function useSkillsInUse(): readonly SkillDefinition[] {
  const { skills } = useSkillsData();
  const plugins = usePlugins();
  return useMemo(
    () => skills.filter(({ plugin }) => !plugin || plugins.some(({ id }) => id === plugin.id)),
    [skills, plugins],
  );
}

export function usePassageAids(): readonly StudyAid[] {
  const { t } = useLingui();
  const skills = useSkillsInUse();
  return useMemo(
    () => passageAidsFrom(skills),
    // As below.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [skills, t],
  );
}

export function useStudyAids(): StudyAids {
  const { t } = useLingui();
  const skills = useSkillsInUse();
  return useMemo(
    () => studyAidsFrom(skills),
    // `studyAidsFrom` reads the active language; `t` changes with it.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [skills, t],
  );
}
