import type * as next from 'fairuz/next';
import { createElement } from 'react';
import { useDayNow } from '../../state/use-day-now.ts';
import { untilSaved } from '../../state/work-under-way.ts';
import { AddFile } from './add-file.tsx';
import { getPageNames, getPageTexts, useOpenedPages, usePageNames } from './files.ts';
import { openChat, openMistake, openNotePage } from './going.ts';
import { placeOf } from '../items/place-on-page.ts';
import { openNote, useNotesOnPages } from './margin-notes.ts';
import {
  getHighlightPicture,
  getHighlights,
  getHighlightsWithText,
  getMistakes,
  getNotePages,
  getNotePagesWithText,
  useHighlights,
  useMistakes,
  useNotePages,
} from './record.ts';
import { RememberKnown } from './remember-known.tsx';
import { mentionOf, StartChat } from './start-chat.tsx';
import { startedPlugin } from './started-plugin.ts';
import {
  changeDays,
  EntryDetails,
  EntryFacts,
  getNow,
  keepDayFree,
  openDays,
  PickDay,
  StartEntry,
  useDays,
} from './days.tsx';
import { Scale } from './scale.tsx';
import { ToChat } from './to-chat.tsx';
import { useTopics } from './topics.ts';
import { finishWork, getWork, StartWork, useWork, WorkSheets } from './work.tsx';

/** The same for `import { … } from 'fairuz/next'`: what may still change. */
export function fairuzNextFor(pluginId: string): typeof next {
  return {
    placeOf,
    useNotesOnPages,
    openNote: (itemId, noteId) => openNote(startedPlugin(pluginId), itemId, noteId),

    ToChat,
    StartChat: (props) => createElement(StartChat, { ...props, plugin: startedPlugin(pluginId) }),
    mentionOf,
    AddFile,
    RememberKnown,
    Scale,

    usePageNames,
    getPageNames,

    useOpenedPages,
    useTopics,
    openChat,
    openMistake,

    useHighlights,
    getHighlights,
    getHighlightsWithText,
    getHighlightPicture,
    useNotePages,
    getNotePages,
    getNotePagesWithText,
    openNotePage,
    useMistakes,
    getMistakes,
    getPageTexts,

    useNow: useDayNow,
    getNow,
    // What fails there is said as for a change made in the app.
    keepDayFree: (...what) => untilSaved(keepDayFree(...what), pluginId),

    useDays,
    changeDays: (sourceId, change) => untilSaved(changeDays(sourceId, change), pluginId),
    openDays,
    PickDay,
    StartEntry,
    EntryFacts,
    EntryDetails,

    StartWork,
    WorkSheets,
    useWork,
    getWork,
    finishWork,
  };
}
