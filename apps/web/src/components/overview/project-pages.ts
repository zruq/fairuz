import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import type { ComponentType, SVGProps } from 'react';
import { OVERVIEW_SECTIONS, type OverviewSection } from '../../lib/workbench-search.ts';
import type { TabRef } from '../../state/workbench-tabs.ts';
import {
  ChatIcon,
  ClockIcon,
  FileIcon,
  FlagIcon,
  HighlightIcon,
  InfoIcon,
  NoteIcon,
  OverviewIcon,
  QuizIcon,
} from '../ui/icons.tsx';

interface PageOfProject {
  name: MessageDescriptor;
  Icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
}

/** The pages of a project itself, as the sidebar and the tabs name them. */
export const PROJECT_PAGES: Record<OverviewSection, PageOfProject> = {
  overview: {
    name: msg({
      message: 'Overview',
      comment: 'The page of a project that shows all there is in it',
    }),
    Icon: OverviewIcon,
  },
  days: {
    name: msg({
      message: 'By day',
      comment: 'Page of a project: what was done on which day',
    }),
    Icon: ClockIcon,
  },
  files: { name: msg({ message: 'Files', context: 'sidebar section' }), Icon: FileIcon },
  chats: { name: msg`Chats`, Icon: ChatIcon },
  highlights: {
    name: msg({ message: 'Highlights', context: 'PDF highlights list' }),
    Icon: HighlightIcon,
  },
  notes: {
    name: msg({
      message: 'Notes and boards',
      comment: 'Page of a project with what they wrote and drew: notes, whiteboards',
    }),
    Icon: NoteIcon,
  },
  aids: {
    name: msg({ message: 'Study aids', context: 'section of a project' }),
    Icon: QuizIcon,
  },
  mistakes: { name: msg`Mistakes`, Icon: FlagIcon },
  about: { name: msg`About this project`, Icon: InfoIcon },
};

/** Which page a tab shows. One from a newer Fairuz, with a page this one has not, is the overview. */
export const projectPage = ({ id }: Pick<TabRef, 'id'>): OverviewSection =>
  OVERVIEW_SECTIONS.find((page) => page === id) ?? 'overview';
