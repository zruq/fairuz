import type { PluginItem, WordsPlace } from '@fairuz/contracts';
import type { MessageDescriptor } from '@lingui/core';
import type { ComponentType } from 'react';
import type * as api from 'fairuz';

/**
 * A plugin as core has it: what its code gives, joined with its words and icons. Core keeps
 * its items, and shows them in the sidebar, in tabs, in search and in notes; a plugin only draws them
 * and turns them into what the tutor reads.
 *
 * What its code gives and gets is in `plugins/fairuz.d.ts`, the same for every plugin.
 */
export type {
  AnyPassage,
  DayPickerProps,
  HomeWidget,
  HomeWidgetProps,
  Item,
  ItemChange,
  ItemData,
  ItemViewHandle,
  ItemViewProps,
  Passage,
  ToolAnswer,
  ToolCore,
  Tutor,
  TutorQuestion,
} from 'fairuz';

/** Which item a tool means. */
export type ItemTarget = Parameters<api.ToolCore['change']>[0];

type Icon = ComponentType<{ size?: number; className?: string }>;

export interface Plugin {
  /** Saved with its items, like the names of their kinds: neither may ever change. */
  id: string;
  name: MessageDescriptor;
  /** What it adds, in one line, for Settings. */
  about?: MessageDescriptor;
  /** The source of its picture for Settings, an SVG. */
  picture?: string;
  icon?: Icon;
  /** What its study aids are called, by their names in `plugin.json`. */
  aids?: Readonly<Record<string, MessageDescriptor>>;
  items?: Record<string, ItemKind>;
  ownData?: DataFormat;
  page?: PluginPage;
  homeWidget?: api.HomeWidget;
  /** In the header of the window, on every page. */
  header?: { View: ComponentType };
  /** Buttons for a passage that the learner selected. */
  selection?: Record<string, PassageButton>;
  /** The kind of its items that is for drawing by hand. */
  drawing?: string;
  /** The code of the tools it gives the tutor, by name. All else about them is in its manifest. */
  tools?: Record<string, PluginTool>;
}

export interface PluginTool {
  /**
   * What the tutor did, for the chat: “Drew on your whiteboard”. Shown for old replies too, also
   * while the plugin is off.
   */
  label: MessageDescriptor;
  /** The same while it does it, and while it writes what it is done with. */
  doing?: MessageDescriptor;
  /** Its input is only checked against what the tutor was told about it. */
  run: (input: unknown, core: api.ToolCore) => Promise<string | api.ToolAnswer>;
}

export interface PassageButton {
  label: MessageDescriptor;
  icon: Icon;
  /** Shown for a moment once it is done. */
  done?: MessageDescriptor;
  /** Where else than in files it is. Its action takes words without a file then, `AnyPassage`. */
  alsoIn: readonly WordsPlace[];
  action: api.PassageAction;
}

/** One page over the whole window. */
export interface PluginPage extends api.Page {
  icon: Icon;
}
export type PageButtonPlace = NonNullable<api.Page['buttons']>[number];

/** How data of the plugin's is saved, and read again. */
export type DataFormat = Omit<api.ItemKind, 'View' | 'hasCover' | 'scrolls'>;

export interface ItemKind extends api.ItemKind {
  icon: Icon;
  /** One of them: “Whiteboard”. */
  name: MessageDescriptor;
  /** The section in the sidebar. */
  plural: MessageDescriptor;
  /** The button that makes one. */
  create: MessageDescriptor;
  /**
   * For what the tutor makes: the button sends this in a new chat, instead of making an empty item.
   * As with `openers`, it is in the learner's words, and a `skillId` starts that study aid.
   */
  askForNew?: ItemOpener;
  /** Said once in the sidebar, before there is one. */
  about?: MessageDescriptor;
  /**
   * What the learner can say about one with a click, in a chat with nothing in it yet: up to
   * three, the likeliest first. With a `skillId` it starts that study aid. Without any there are some
   * that fit everything.
   */
  openers?: readonly ItemOpener[];
  /** What `toMarkdown` gives reads well for people too: it can be copied, and is searched. */
  readable: boolean;
  /** “2 whiteboards” */
  counted: (count: number) => string;
  /** The name a new one is saved with, in English whatever the language. */
  defaultTitle: string;
  /** Shows a default name in the learner's language, and any other as it is. */
  displayTitle: (item: Pick<PluginItem, 'title' | 'inNote'>) => string;
  /** Left out when it can't be put in notes. */
  inNote?: ItemInNote;
}

/** Something the learner says to the tutor with a click. */
export interface ItemOpener {
  message: MessageDescriptor;
  skillId?: string;
}

export interface ItemInNote {
  /** In the `/` menu and the toolbar of a note. */
  label: MessageDescriptor;
  hint: MessageDescriptor;
  keywords: string;
  /** What one without a caption is saved as, in English. */
  defaultTitle: string;
  /** When there is less room than this, it opens over the whole window. */
  minWidth: number;
}
