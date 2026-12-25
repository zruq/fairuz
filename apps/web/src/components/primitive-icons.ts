import type { Artifact, ArtifactPrimitive } from '@fairuz/contracts';
import type { StudyAid } from '../state/use-study-aids.ts';
import {
  ChatIcon,
  type FileIcon,
  FlagIcon,
  PracticeIcon,
  QuizIcon,
  SignpostIcon,
  StopwatchIcon,
} from './ui/icons.tsx';

/** What a saved item is, at a glance. */
export const PRIMITIVE_ICONS: Record<ArtifactPrimitive, typeof FileIcon> = {
  thread: ChatIcon,
  assessment: QuizIcon,
  mistake: FlagIcon,
};

/** Of a saved item. */
export const artifactIcon = ({ primitive }: Artifact) => PRIMITIVE_ICONS[primitive];

/** By Skill id, for those that would share the icon of what they make with another. */
const STUDY_AID_ICONS: Readonly<Record<string, typeof FileIcon>> = {
  'practice-drill': PracticeIcon,
  'timed-practice': StopwatchIcon,
  'read-together': SignpostIcon,
};

/** Tells what can be made apart in a list; what was made goes by `PRIMITIVE_ICONS`. */
export const studyAidIcon = ({
  skillId,
  primitive,
  icon,
}: Pick<StudyAid, 'skillId' | 'primitive' | 'icon'>) =>
  icon ?? STUDY_AID_ICONS[skillId] ?? PRIMITIVE_ICONS[primitive];
