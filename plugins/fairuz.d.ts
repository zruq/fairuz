/**
 * All that a plugin gets from Fairuz: `import { … } from 'fairuz'`. Version 1.
 *
 * The app is checked against this file, so it says how things are. `AGENTS.md` beside it says how to
 * write a plugin.
 *
 * From Fairuz 1.0 on, what is in here keeps working when Fairuz is updated. Until then it can still
 * change, but seldom, and with another number of the version when a plugin has to be changed for it.
 * What is new is in `fairuz/next` first, further down, and may change there with any update.
 *
 * Where a value is one of a few words, such as `place` of a view or `kind` of a `DayChange`, a later
 * Fairuz can have more of them. So say what you do with one you don't know: show it as
 * the plainest one there is, or leave it out, and never throw.
 */
declare module 'fairuz' {
  import type { ComponentProps, ComponentType, ReactElement, ReactNode } from 'react';
  import type {
    ExactPlace,
    NextOfDialog,
    NextOfItemKind,
    NextOfItemViewHandle,
    NextOfItemViewProps,
    NextOfToolCore,
    NextOfTutor,
  } from 'fairuz/next';

  // ─── A plugin ─────────────────────────────────────────────────────────────────────────────────

  /**
   * What `plugin.tsx` gives: `export default definePlugin({ … })`. All words and icons are in
   * `plugin.json`, which names the same items, tools and buttons, because Fairuz shows some of them
   * while none of this code runs.
   */
  export interface PluginCode {
    /** What the plugin saves in projects, by the names in `plugin.json`. */
    // Each has a type of its own for its data, which its functions name.
    // oxlint-disable-next-line typescript/no-explicit-any
    items?: Record<string, ItemKind<any>>;
    /**
     * How the one thing is saved that the plugin keeps for itself, see `useOwnData`. Without this it
     * has version 1.
     */
    // oxlint-disable-next-line typescript/no-explicit-any
    ownData?: Pick<ItemKind<any>, 'version' | 'upgrade' | 'carryOver'>;
    page?: Page;
    /** On Projects Home, beside the projects. */
    homeWidget?: HomeWidget;
    /**
     * In the header of the window, on every page: for what goes on while they read, such as a timer.
     * There is little room, so it is one button or a few words. What is higher than 2.25rem or wider
     * than 15rem is cut off, so anything that opens from it is a `Menu` or a `Dialog`. A `ghost` button
     * is like the others there.
     */
    header?: { View: ComponentType };
    /** Buttons for a passage the learner selected, by the names in `plugin.json`. */
    selection?: Record<string, PassageAction>;
    /** What happens when the tutor uses a tool, by the names in `plugin.json`. */
    tools?: Record<string, Tool>;
  }

  /** Gives the plugin back as it is. It is there for its types. */
  export function definePlugin(plugin: PluginCode): PluginCode;

  // ─── Items ────────────────────────────────────────────────────────────────────────────────────

  /**
   * What an item saves: a JSON object in a format of the plugin's own, up to 20 million characters.
   * Give its type to what works with it, such as `ItemViewProps<Deck>` or `useOwnData<Days>()`. That
   * is a promise of yours: Fairuz does not check what is in it.
   */
  export type ItemData = Record<string, unknown>;

  /** Something the plugin saved in a project: a tab, a place on the pages of the project, or a block in a note. */
  export interface Item {
    id: string;
    /** By the name in `plugin.json`. */
    kind: string;
    projectId: string;
    title: string;
    inNote: boolean;
    createdAt: string;
    updatedAt: string;
  }

  export interface ItemKind<Data extends object = ItemData> {
    /**
     * The number of the format of its data, 1 at first. Raise it whenever an older version of the
     * plugin could not read the new one: no version is ever given data with a higher number.
     */
    version: number;
    /**
     * Makes data of an older format into this one, `from` being the number it was saved with. Fairuz
     * runs it before anything else of the plugin sees the data. It is saved so with the next change.
     */
    upgrade?: (data: ItemData, from: number) => Data;
    View: ComponentType<ItemViewProps<Data>>;
    /** The view has a search of its own for `Ctrl+F`, so Fairuz leaves that key to it. */
    hasFind?: boolean;
    /**
     * What the tutor reads of it. Without it and `toImage`, the tutor does not see the item. Fairuz asks
     * for this, the picture and `topicsOf` when an item is saved. So when you change one of them, it holds
     * for items that are there already only from their next change on.
     */
    toMarkdown?: (data: Data) => string;
    /**
     * A picture of it on white, made from the data alone. Null when there is nothing to show. The
     * tutor sees it, and so does a note while the item is closed.
     */
    toImage?: (data: Data) => Promise<Blob | null>;
    /** Whether there is nothing in it. Without this, only what was never saved counts as empty. */
    isEmpty?: (data: Data) => boolean;
    /**
     * The ideas it is about, by name, such as those on a map: up to 500, each in a few words like
     * “Quotient groups”. While the item is in the sidebar, the tutor hears of these names when it says
     * what a quiz or a chat is about. Without this it may well call the same idea something else there,
     * and `useTopics` of `fairuz/next` would not find it. Of very many it hears of those of the items changed last.
     */
    topicsOf?: (data: Data) => readonly string[];
    /**
     * Its tab begins with the cover of ink that the glossaries, plans and quizzes of Fairuz have, with
     * its name and the buttons of `header`. The view then gets the paper under it,
     * which ends where the tab does, so what is longer scrolls in the view. Without this there is a
     * narrow bar above the view, which then has the whole tab.
     */
    hasCover?: boolean;
    /**
     * With `hasCover`, for something to read or to look things up in: the view is as long as it needs
     * to be, and the whole tab scrolls. The name goes out of sight with it, and what is in `header`
     * stays at the top, on a line of its own. Fairuz brings them back to where they were.
     */
    scrolls?: boolean;
    /**
     * Brings what the learner did from one version of an item to another: they made `now` of `from`,
     * and this returns `to` with the same done to it. That is also `now` with what differs between
     * `from` and `to` put into it, whichever is easier. With this, Undo of what the tutor changed
     * costs them nothing. Null when it can't keep all they did. Then, as without this, Undo says first
     * that what they did since goes.
     *
     * An item had the line A. The tutor added B, and then the learner wrote C. For Undo, `now` is ABC,
     * `from` is AB and `to` is A: C is what they did, so it returns AC. Redo then has AC, A and AB,
     * and gets ABC. `from` and `to` can be null, for an item with nothing in it.
     */
    carryOver?: (now: Data, from: Data | null, to: Data | null) => Data | null;
    /** What a kind of item can have that may still change: notes in the margin of a file. */
    next?: NextOfItemKind<Data>;
  }

  export interface ItemViewProps<Data extends object = ItemData> {
    item: Item;
    /**
     * What was saved, null when nothing was. It is only for the start, so it can go into `useState`:
     * when something else changes the item, the tutor or `changeItem`, the view starts again with
     * what is there then, unless its handle has `show`. What the learner did and was not saved yet
     * is in it.
     */
    data: Data | null;
    place: 'tab' | 'note';
    /** Edited somewhere else meanwhile. */
    readOnly: boolean;
    /**
     * The learner changed something. Call it at once, for every change: Fairuz saves in a pause,
     * or every few seconds while there is none. `read` gives what to save. It is called later, maybe
     * after the view is gone, so it must not ask the view.
     *
     * What a view says before they did anything in it is not theirs, so it is not saved. What they do
     * inside an iframe never reaches Fairuz, but for that the iframe has the focus. So leave the
     * focus to them.
     */
    onChange: (read: () => Data) => void;
    /**
     * For a view that has something of what `ItemViewHandle` names, and only then: called once the
     * data is on screen, and with null when it no longer is.
     */
    onReady: (handle: ItemViewHandle<Data> | null) => void;
    /** Where buttons of its own go in a tab, with `createPortal` of `react-dom`. */
    header: HTMLElement | null;
    /**
     * With `hasCover`: the line under the name, for what is in it in a few quiet words, such as
     * “42 terms”. Also with `createPortal`.
     */
    subtitle: HTMLElement | null;
    /** In a note: buttons that the view has to find a place for, such as Done. */
    controls?: ReactNode;
    /** In a note: shown over the whole window. */
    expanded?: boolean;
    tutor: Tutor;
    /** What a view can be told that may still change: that it is an answer to a question. */
    next?: NextOfItemViewProps;
  }

  export interface ItemViewHandle<Data extends object = ItemData> {
    /**
     * The tutor or `changeItem` changed the data from `before` to `after`, or that was taken back,
     * and the learner may have gone on meanwhile. Puts in what changed as one step to undo, keeps
     * what the learner did, and returns the data as it is then. Without this the view starts again,
     * which is enough for a simple one.
     */
    show?: (after: Data, before: Data | null) => Data;
    /** Whether Escape does something in the view now, such as closing a menu. */
    usesEscape?: () => boolean;
    /**
     * Goes to the search of the view, for `Ctrl+F`. Fairuz knows which of the things on screen those
     * keys are for. A view that listens for them itself has `hasFind` instead.
     */
    find?: () => void;
    /** What a view can have that may still change: its own way back from what the tutor changed. */
    next?: NextOfItemViewHandle;
  }

  // ─── Items from anywhere else ─────────────────────────────────────────────────────────────────

  export interface Project {
    id: string;
    name: string;
  }

  /** All projects. It changes by itself. */
  export function useProjects(): readonly Project[];

  /** A file of a project, such as a book. */
  export interface ProjectFile {
    id: string;
    projectId: string;
    title: string;
    /** The page they have open in it, or read last, counted from 1. Null when they never opened it. */
    page: number | null;
    /** What that page is called: the number that is printed there, such as `xii`, else its place. */
    pageName: string | null;
  }

  /** The files of a project. It changes by itself, also with each page they turn. */
  export function useFiles(projectId: string): readonly ProjectFile[];
  /** For code that is no component, such as a tool. */
  export function getFiles(projectId: string): Promise<readonly ProjectFile[]>;
  /** A line of a table of contents. Chapters have the lowest `level`, and what is in them a higher one. */
  export interface Chapter {
    title: string;
    /** Where it begins, counted from 1, and what that page is called. */
    page: number;
    pageName: string;
    level: number;
  }
  /**
   * The table of contents of a file, in the order of the pages. Empty when it has none, as with most
   * papers and scans, and until it is loaded.
   */
  export function useContents(projectId: string, fileId: string | undefined): readonly Chapter[];
  export interface ItemFilter {
    /** By the name in `plugin.json`. Left out: all of the plugin's kinds. */
    kind?: string;
    /** Left out: those of all projects. */
    projectId?: string;
  }

  /** The plugin's own items, without those in notes. It changes by itself. */
  export function useItems(filter?: ItemFilter): readonly Item[];
  /**
   * The same with what is in them. That can be a lot, so use it only for what needs it. Of an item that
   * is open, it is a few seconds behind: it changes whenever something is saved.
   */
  export function useItemsWithData<Data extends object = ItemData>(
    filter?: ItemFilter,
  ): readonly ItemWithData<Data>[];
  /** For code that is no component, such as a tool. */
  export function getItems(filter?: ItemFilter): Promise<readonly Item[]>;
  /** With what the learner did in them last, also in one that is open. */
  export function getItemsWithData<Data extends object = ItemData>(
    filter?: ItemFilter,
  ): Promise<readonly ItemWithData<Data>[]>;
  /**
   * One of them by its id, with what the learner did in it last. Null when there is none any more, or
   * only a newer version of the plugin can read it. It can be in any project, so a tool that is given
   * an id looks at `projectId` as well.
   */
  export function getItemWithData<Data extends object = ItemData>(
    itemId: string,
  ): Promise<ItemWithData<Data> | null>;

  export interface ItemWithData<Data extends object = ItemData> extends Item {
    /** Null until something is in it. */
    data: Data | null;
  }

  /**
   * What is to be in an item, made of what is in it. Null for a new one. It has no effects and can be
   * called again, with what the learner did meanwhile. When it gives back what was there, nothing is
   * saved, and there is nothing to undo. To refuse, throw an `Error`: then nothing is changed, and
   * whoever asked for the change gets it. In a tool, the tutor is told its message.
   */
  export type ItemChange<Data extends object = ItemData> = (data: Data | null) => Data;

  /**
   * Which item is meant, of one of the plugin's own kinds. It is looked for in one project: in a tool
   * that is the one of the chat, `core.projectId`, and in `changeItem` the one you name.
   */
  export type ItemTarget =
    | { kind: string; itemId: string }
    /** The one of the sidebar with this name, else a new one. A name has at most 160 characters. */
    | { kind: string; title: string }
    /**
     * The one of the sidebar that changed last, else a new one. That has the name of its kind in
     * `plugin.json`, as one that they make in the sidebar.
     */
    | { kind: string; latest: true };

  /**
   * Changes an item from outside its view, or makes one, and saves it. It is safe while the item is
   * open. One that is not given by its id needs the project that it is in.
   *
   * **It counts as the learner's work,** so it is for something they just did, such as making a card of
   * a passage. A tool uses `core.change`: that counts as the tutor's, and the learner can undo it.
   * With this one they could not, and nothing would say that the tutor was there. A tab that was opened
   * in passing stays open once they changed its item, as after `onChange`.
   *
   * Rejects when it could not be saved, as when the item is gone or Fairuz has no connection to its
   * server for a moment. So empty a field only once this is done, and what they wrote is still there.
   * When nobody catches it, Fairuz says that something could not be saved.
   */
  export function changeItem<Data extends object = ItemData>(
    target: Extract<ItemTarget, { itemId: string }> | (ItemTarget & { projectId: string }),
    change: ItemChange<Data>,
  ): Promise<Item>;

  // ─── Data of the plugin's own ─────────────────────────────────────────────────────────────────

  /**
   * One JSON object for the whole plugin, for what is in no project: settings, the days of a timer,
   * a list of words. It is saved like an item and is in no list. Undefined until it is loaded, and
   * null while there is nothing in it.
   */
  export function useOwnData<Data extends object = ItemData>(): Data | null | undefined;
  /** For code that is no component, such as a tool. */
  export function getOwnData<Data extends object = ItemData>(): Promise<Data | null>;
  /**
   * Changes it and saves that, as the learner's work. A tool uses `core.changeOwnData`, for the same
   * reason as with `changeItem`, and this rejects as that does.
   */
  export function changeOwnData<Data extends object = ItemData>(
    change: ItemChange<Data>,
  ): Promise<void>;

  // ─── Other places ─────────────────────────────────────────────────────────────────────────────

  /**
   * One page over the whole window. Fairuz draws only its header above it, where the logo leads to
   * all projects, and nothing says what the page is. So it begins with a heading, and one that is
   * opened in the middle of something else needs a button with `closePage`.
   */
  export interface Page {
    /** It has all the room there is, and scrolls by itself: `height: 100%; overflow-y: auto`. */
    View: ComponentType;
    /**
     * The ways to it, with the plugin's name: a button above the list of projects, and a line in the
     * ⋯ menu of everything that has days, such as a study plan. Left out for a page that only the
     * plugin itself opens.
     */
    buttons?: readonly ('projects' | 'days')[];
  }

  /**
   * Beside the projects on Projects Home, in a card with the plugin's name. It draws nothing at all while it has
   * nothing to show, and then takes no space. It is 17rem wide, wider in a small window, and stands
   * right on the page, with a line above it and no card or heading around it.
   */
  export type HomeWidget =
    | { picksDay?: false; View: ComponentType<HomeWidgetProps> }
    /** It is right below today's work, because it picks the day that is shown there. */
    | { picksDay: true; View: ComponentType<DayPickerProps> };

  export interface HomeWidgetProps {
    /** The project that is pointed at in the list. */
    projectId: string | null;
    /** The day whose work is shown, `YYYY-MM-DD`: today, until a widget picks another. */
    day: string;
  }

  export interface DayPickerProps extends HomeWidgetProps {
    pickDay: (day: string) => void;
  }

  /** What the learner selected in a file. */
  export interface Passage {
    /**
     * As **Copy** gives it: a passage of a PDF is one line, with words that were split at the end of
     * a line put together. In a text such as a web page there is a line break between paragraphs.
     */
    text: string;
    /** The sentences it stands in, with it. */
    sentences: string;
    projectId: string;
    file: { id: string; title: string };
    /** Counted from 1 in the file. For `PageLink` and `openFile`. */
    page: number;
    /** What to show: the number that is printed on the page, such as `xii`, else its place. */
    pageName: string;
  }

  /** Words in a chat, a note or saved work: what they selected, or the word of a right click. */
  export interface PassageOutsideFiles {
    /**
     * As they read. Each paragraph, entry of a list, cell of a table and line of code is a line, and
     * none is empty. A formula is TeX between `$`, and between `$$` when it stands in a line of its
     * own. A link to a page is in it as it is shown: “p. 12”.
     */
    text: string;
    /** The sentences it stands in, with it. */
    sentences: string;
    projectId: string;
    file: null;
    page: null;
    pageName: null;
  }

  /** What a button gets that has `alsoIn` in `plugin.json`. Ask for `file` before you use it. */
  export type AnyPassage = Passage | PassageOutsideFiles;

  /**
   * A button beside **Copy**, once something with words is selected in a file. It does something, or
   * opens a small view beside the passage. Nothing happens before it is pressed: selecting is also how
   * one highlights and copies.
   *
   * `alsoIn` in `plugin.json` names where else it is: `menu` is the menu of a right click on words in
   * chats, notes and saved work, and `replies` the bar over selected words of a reply. There is no file
   * and no page in either, so give what takes the passage the type `AnyPassage`, or
   * `PassageViewProps<AnyPassage>`. Without `alsoIn` it only ever gets a `Passage`.
   */
  export type PassageAction =
    | {
        /** Once this is done the button says so for a moment, with `done` of `plugin.json`. */
        run: (passage: Passage) => void | Promise<void>;
      }
    | { View: ComponentType<PassageViewProps> };

  /**
   * In a card that is 18.5rem wide inside and never wider, so put most fields under each other. It
   * scrolls when it is long. To let them choose where a passage goes, `useItems` has the items there
   * are.
   */
  export interface PassageViewProps<Selected extends AnyPassage = Passage> {
    passage: Selected;
    /** There is no item that the learner's next message could be about. */
    tutor: Pick<Tutor, 'sendToChat' | 'start' | 'ask'>;
    close: () => void;
  }

  // ─── The tutor ────────────────────────────────────────────────────────────────────────────────

  /**
   * What the tutor can do with the plugin. `input` is what `plugin.json` describes. There is no view
   * to rely on: the item may not be open. Returns what the tutor is told, which is all that a tool
   * does that only looks something up. An error that is thrown is told as well, so it says what to do.
   * There are 60 seconds for it.
   */
  export type Tool = (input: never, core: ToolCore) => Promise<string | ToolAnswer>;

  export interface ToolAnswer {
    text: string;
    /**
     * A picture for the tutor to look at, such as how a page came out. Without one, the tutor gets
     * the picture of the item that was changed. At most 2,000 pixels a side are of use.
     */
    picture?: Blob;
  }

  export interface ToolCore {
    projectId: string;
    /** Aborts when nobody waits for the answer any more. */
    signal: AbortSignal;
    /**
     * Changes one item or makes it, at most once in a call, as the tutor's work. `changeItem` is for
     * the learner's. Resolves once that is saved, and rejects when nothing was changed. Fairuz shows the result where the item is open, and offers Undo there.
     */
    change: <Data extends object = ItemData>(
      target:
        | ItemTarget
        | {
            kind: string;
            /** A new one in a note. The learner finds it there, at the end. */
            inNote: { notePageId: string } | { noteTitle: string };
            caption?: string;
          },
      change: ItemChange<Data>,
    ) => Promise<Item>;
    /**
     * The same for the plugin's own data, in place of the `changeOwnData` that is imported: that one is
     * for what the learner does. Only for a plugin with a page, which is where Undo is then.
     */
    changeOwnData: <Data extends object = ItemData>(change: ItemChange<Data>) => Promise<void>;
    /** What may still change with an update, as `fairuz/next`. */
    next: NextOfToolCore;
  }

  /**
   * What a view tells the tutor and asks it. The learner sees all of it: it goes with their message
   * as something they can open. It is in the learner's language, in whole words, and shortened to
   * 2,000 characters.
   *
   * It is the same object for as long as the view is open, so an effect can name it.
   */
  export interface Tutor {
    /**
     * What the learner has in front of them, which goes with every message they write while they can
     * see it. Say it again when it changes, and null when there is nothing to say. When there is an
     * answer they have not seen, say that there is one and never what it is.
     */
    onScreen: (text: string | null) => void;
    /**
     * What just happened, for their next message: “12 cards, 3 wrong”, and which. It goes along by
     * itself, and a line above that message shows it, for them to read too. Say it when something is
     * over, not at every step. The last one counts, and null takes it back.
     */
    happened: (text: string | null) => void;
    /**
     * They are done with it, and what the tutor does next depends on how it went: for a button such as
     * **Done**. What `happened` last goes to the tutor at once and gets a reply. Fairuz says in the chat
     * that it looked at their result, in a line of its own and not as a message of theirs. Like `start`, it
     * needs a click or key of theirs in the view. Only a view of an item has something to finish.
     *
     * It goes to the chat of what they work on, where a step of that is done in the item, or else to the
     * one in which the tutor made it. Without those it is the one they were last in.
     */
    finished: () => void;
    /**
     * Puts words, a picture or an item in the message box of the chat that is open, for them to write
     * about and send. The button for it is `ToChat` of `fairuz/next`, which is the same everywhere in
     * Fairuz.
     */
    sendToChat: (what: ForChat) => Promise<void>;
    /**
     * Sends a message at once, in the learner's own words, such as “Explain this card” or “What does
     * this mean?”. The tutor takes it for theirs, so the card itself does not go in there: say what
     * it is about with `onScreen`, which goes with it, also when that was said just before. What
     * `happened` goes with it too and no longer waits, and so does a passage that is selected in a
     * file.
     *
     * Like `ask`, it needs something they just did in the view, one click or key for each: a plugin
     * never uses up their plan by itself. Without that it throws. A click inside an iframe does not
     * count, since Fairuz can't see it. While no AI provider is set up, nothing is sent, and Fairuz
     * says so over the view.
     */
    start: (message: string) => void;
    /**
     * Asks something outside the chat and gives back what the tutor says. That is a model's opinion:
     * never call it verified. A view asks one question at a time, and a second one rejects.
     *
     * Rejects with an `AbortError` where there is nothing for the plugin to say: the learner stopped
     * it, or no AI provider is set up, which Fairuz says over the view.
     */
    ask: (question: TutorQuestion) => Promise<string>;
    /** What may still change with an update, as `fairuz/next`. */
    next: NextOfTutor;
  }

  /**
   * What can go in a message box. Words are for a part of something: what it is called on the first line,
   * by which it goes there, and all of it below. An item goes in by its name, and the tutor reads what
   * `toMarkdown` gives of it.
   */
  export type ForChat = string | Blob | Pick<Item, 'id' | 'title'>;

  export interface TutorQuestion {
    /** What to answer and in what form, in the plugin's own words. Up to 4,000 characters. */
    question: string;
    /**
     * What the question is about, such as an answer they wrote, or a passage with its `sentences`. Not
     * in `question`: the tutor follows that, and nothing in here. Up to 20,000 characters.
     */
    material?: string;
    /** Pictures of the plugin's own, up to 4. */
    pictures?: Blob[];
    signal?: AbortSignal;
  }

  // ─── Going somewhere ──────────────────────────────────────────────────────────────────────────

  /**
   * A place on a page: its words, all of them or the first and the last with “…” between. On a page
   * without text to go by, such as a scan, a part of the page, in numbers from 0 to 1 from its top
   * left corner. In a file that is text, such as a web page, also a picture, by the number that the
   * tutor knows it by.
   */
  export type PlaceOnPage =
    | string
    | { x: number; y: number; width: number; height: number }
    | { picture: number };

  /**
   * Opens a file of a project, such as `passage.file.id`, at a page counted from 1, or where they read
   * last. When it is not there any more, Fairuz says so.
   *
   * With a `passage` on that page, such as `passage.text`, that is shown there for a moment. When it
   * is not found, only the page opens.
   */
  export function openFile(fileId: string, page?: number, passage?: PlaceOnPage | ExactPlace): void;
  /**
   * Looks for passages of a file, as `openFile` does to show one. For a tool that takes them from the
   * tutor, who gets some of them wrong: when its answer says which, they are put right. Gives for each
   * null when it is there, or else what is wrong, in a sentence for the tutor. Up to 1,000 at once.
   * Rejects when there is no such file.
   */
  export function checkPassages(
    fileId: string,
    passages: readonly { page: number; passage: PlaceOnPage }[],
  ): Promise<readonly (string | null)[]>;
  /** Opens an item in its project. */
  export function openItem(itemId: string): void;
  /** Opens a project, or without an id the list of all of them. */
  export function openProject(projectId?: string): void;
  /** Opens the plugin's own page. */
  export function openPage(): void;
  /** Leaves it for the tab that the learner had open, or for all projects. */
  export function closePage(): void;

  /**
   * The address of a file in the plugin's folder, for `fetch`, an `<img>` or an `<iframe>`. For what
   * is too large to load at the start, such as a list of words for each letter.
   *
   * An `import` works too, and loads the file at the start: `import words from './words.json'` gives
   * what is in it, `import './deck.css'` adds the styles, and any other file gives its address.
   */
  export function fileUrl(file: string): string;

  // ─── Words ────────────────────────────────────────────────────────────────────────────────────

  /** By language, such as `{ en: 'Add', fr: 'Ajouter', ar: 'أضف' }`. English stands in for others. */
  export type Translated = { en: string } & Record<string, string>;
  /** By language, then by plural form: `{ en: { one: '{count} card', other: '{count} cards' } }`. */
  export type TranslatedCount = { en: Plurals } & Record<string, Plurals>;
  /** What a form is left out for has `other`. */
  export type Plurals = { other: string } & Partial<
    Record<'zero' | 'one' | 'two' | 'few' | 'many', string>
  >;

  export interface Words {
    /** The words for the learner's language, with what goes into `{name}`. */
    say: (text: Translated, values?: Record<string, string | number>) => string;
    /** The same with a number, which decides the plural form and goes into `{count}`. */
    count: (
      text: TranslatedCount,
      count: number,
      values?: Record<string, string | number>,
    ) => string;
    /** As the language writes it: `1 234,5` in French. The digits are 0 to 9, in Arabic too. */
    number: (value: number, options?: Intl.NumberFormatOptions) => string;
    /** A day such as `2026-03-14` is that day, wherever they are. */
    date: (value: Date | string, options?: Intl.DateTimeFormatOptions) => string;
    /** Of the app, such as `en`, `fr` or `ar`. */
    language: string;
    /** Which way the app runs. For text that a learner wrote, `dir="auto"` is better. */
    direction: 'ltr' | 'rtl';
  }

  /** In a component, which is drawn again when the language changes. */
  export function useWords(): Words;
  /** For code that is no component. */
  export function getWords(): Words;

  /**
   * Text as the search of the app compares it: capitals, accents and vowel marks don't count, so
   * “theoreme” finds “Théorème”. Fold what was typed as well as what it is looked for in.
   */
  export function foldText(text: string): string;
  /**
   * What a name is looked up by, in the forms that a text can have it in: “vector space” is found as
   * “Vector spaces”, and “المُلك” as “ملك”. The first is the name as it is. So keep something by all of
   * them, and look it up by the first of what a text has. There are none without a letter or a digit.
   */
  export function nameKeys(name: string): readonly string[];

  /** For what is drawn in colours of its own, such as on a canvas. CSS has the variables of the app. */
  export function useTheme(): 'light' | 'dark';

  // ─── Parts of the app ─────────────────────────────────────────────────────────────────────────

  /** With all that a `<button>` takes, such as `form` or `title`. */
  export interface ButtonProps extends Omit<ComponentProps<'button'>, 'type'> {
    /**
     * `secondary` when it is left out. `primary`: what to do next, one in a view. `ghost`: for tool
     * bars. `danger`: it deletes.
     */
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    /** Before the words, or alone. Then the button needs an `aria-label`. */
    icon?: IconName;
    /** At work. */
    busy?: boolean;
    type?: 'button' | 'submit';
  }
  export const Button: ComponentType<ButtonProps>;

  export interface TextFieldProps extends Omit<ComponentProps<'input'>, 'onChange' | 'value'> {
    /** Said to those who don't see it. `placeholder` is what stands in it while it is empty. */
    label: string;
    value: string;
    onChange: (value: string) => void;
    /** More than 1, for text with several lines. It is as tall at least, and grows with the text. */
    lines?: number;
    /** On the field itself, like the rest of what an `<input>` takes. */
    className?: string;
  }
  /**
   * Also for other kinds of input that look the same, such as `type="date"`. It gets as narrow as its
   * place needs.
   */
  export const TextField: ComponentType<TextFieldProps>;

  export interface DialogProps {
    title: string;
    description?: string;
    /** Also for Escape, and for a click beside it. */
    onClose: () => void;
    children?: ReactNode;
    /** For a form with long texts in it. */
    wide?: boolean;
    /**
     * The buttons at the end, below `children`. One that sends a form in there names it:
     * `<form id="new-date">` and `<Button type="submit" form="new-date">`.
     */
    buttons?: ReactNode;
    /** What may still change with an update, as `fairuz/next`. */
    next?: NextOfDialog;
  }
  /** Open for as long as it is drawn. */
  export const Dialog: ComponentType<DialogProps>;

  export interface MenuProps {
    /** What opens it, such as a `Button`. */
    trigger: ReactElement;
    /** Above the items, when they need it to make sense. */
    title?: string;
    items: readonly {
      label: string;
      /** At the end of the line, in grey. */
      hint?: string;
      icon?: IconName;
      /** A better choice than the others: its hint stands out. */
      recommended?: boolean;
      /** It deletes something. */
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }[];
  }
  export const Menu: ComponentType<MenuProps>;

  export interface TabsProps<Value extends string> {
    /** Said to those who don't see it. */
    label: string;
    value: Value;
    onChange: (value: Value) => void;
    tabs: readonly { value: Value; label: string; title?: string }[];
    className?: string;
  }
  /** One of a few things to look at, or ways to look at it. */
  export function Tabs<Value extends string>(props: TabsProps<Value>): ReactElement;

  export interface SelectProps<Value extends string> {
    /** Said to those who don't see it. */
    label: string;
    value: Value;
    onChange: (value: Value) => void;
    options: readonly { value: Value; label: string }[];
    icon?: IconName;
  }
  /**
   * A button that says what is chosen, with the others behind it: for what `Tabs` would take too much
   * room for. It is as wide as the longest of them, so nothing beside it moves.
   */
  export function Select<Value extends string>(props: SelectProps<Value>): ReactElement;

  /**
   * Text with Markdown and LaTeX in it, such as what the tutor wrote. HTML in it stays text. With
   * `inline` it is a part of a line, such as a name with a formula in it: no paragraphs and no lists.
   *
   * It shows a picture whose address is `blob:`, such as `![A cell](${URL.createObjectURL(picture)})`,
   * or `data:` with a PNG, JPEG, GIF, WebP, AVIF or BMP. Of any other, such as one from the web, and
   * with `inline` of all, there are only the words.
   */
  export const Markdown: ComponentType<{ children: string; className?: string; inline?: boolean }>;

  export interface TextLinkProps extends Omit<ComponentProps<'span'>, 'onClick'> {
    /** Also for Enter. Not when somebody only selects its words. */
    onClick: () => void;
  }
  /**
   * Words in a text that lead somewhere, such as from one entry to another. They go on in the next
   * line like the words around them, which those of a `Button` can't. With a `className`, how it looks
   * is yours.
   */
  export const TextLink: ComponentType<TextLinkProps>;

  export interface PageLinkProps {
    /** Such as `passage.file.id`. */
    fileId: string;
    /** Counted from 1, as `passage.page` is. */
    page: number;
    /** What is shown on it for a moment, as with `openFile`. */
    passage?: PlaceOnPage | ExactPlace;
    /** They are on that page now, which shows. */
    isCurrent?: boolean;
    className?: string;
  }
  /**
   * The app's small button that leads to a page of a file, in any project: “p. 12”, with the number
   * that is printed there, and the name of the file as its tip. Nothing once the file is gone.
   */
  export const PageLink: ComponentType<PageLinkProps>;
  /**
   * The same for `toMarkdown`: `[p. 12](…)`, which leads to that page from a note. Where nothing can be
   * opened, as in an export, it has the name of the file instead.
   */
  export function pageLinkMarkdown(fileId: string, page: number): string;

  export type IconName =
    | 'add'
    /** Once more, from the start. */
    | 'again'
    | 'back'
    /** A talk with the tutor. */
    | 'chat'
    | 'check'
    | 'close'
    | 'copy'
    | 'delete'
    | 'edit'
    | 'file'
    | 'forward'
    /** Out of sight, such as an answer. */
    | 'hide'
    /** Of theirs, as in the list of them. */
    | 'mistake'
    | 'more'
    | 'note'
    | 'pause'
    | 'picture'
    | 'play'
    | 'quiz'
    /** As a file, where they say. */
    | 'save'
    | 'search'
    /** To the tutor, or to the chat. */
    | 'send'
    | 'settings'
    /** The order of a list. */
    | 'sort'
    | 'sound'
    /** What the tutor says or does. */
    | 'tutor';
  /**
   * In the colour of the words around it, 14 pixels wide unless `size` says something else. `back` and
   * `forward` turn with the language.
   */
  export const Icon: ComponentType<{ name: IconName; size?: number; className?: string }>;
}

/**
 * What is new, and **may still change with an update** of Fairuz: `import { … } from 'fairuz/next'`. A
 * plugin that uses it may have to be changed then. It moves to `fairuz`, and stays as it is from then
 * on, once it has proved right in a few plugins.
 */
declare module 'fairuz/next' {
  import type { ComponentType } from 'react';
  import type { ButtonProps, ForChat, Item, ItemData, Passage, PlaceOnPage, Tutor } from 'fairuz';

  // ─── Notes in the margin ──────────────────────────────────────────────────────────────────────

  /** In a kind of item, as `next: { marginNotes: (data) => [ … ] }`. */
  export interface NextOfItemKind<Data extends object = ItemData> {
    /**
     * The notes that an item has in the margins of the files of its project, made from its data alone:
     * up to 500. Fairuz asks with every save and puts them on the pages. A note is there for as long as
     * the item is in the sidebar and has it, and the plugin is on. One that the learner wrote something
     * to stays.
     *
     * Notes of one plugin on the same words share one place and one card: what says the same is there
     * once, also when it is from two items.
     */
    marginNotes?: (data: Data) => readonly MarginNote[];
    /**
     * Draws a note in its card, in the place of its `text`: for one with buttons, such as “I know
     * this”. It gets all of the notes with a `text`, so draw that with `Markdown` for those that need
     * nothing else. It works while the item is closed: change that with `changeItem`.
     */
    NoteView?: ComponentType<NoteViewProps<Data>>;
    /**
     * What of an item belongs on a day, such as cards that are due or homework, made from its data and
     * `now` alone. The calendar and today's work show it, and so can any plugin (`useDays`).
     *
     * It is asked for whenever something shows days, for each item in the sidebar, and what it gives is
     * saved nowhere. So what was to be done yesterday and is not done is given for today, although
     * nobody changed the item. An open entry whose day has passed is taken for today's anyway.
     *
     * When it throws, only this item has nothing to show, and Fairuz says so.
     */
    days?: (data: Data, now: Now) => Days;
    /**
     * The data after the learner moved or ticked something in a calendar or in today's work. Like an
     * `ItemChange` it has no effects and can be called again, with what they did meanwhile. It is saved
     * as their work, and Fairuz says what they moved, with Undo.
     *
     * It is all that is in the item from then on, so also what has nothing to do with days. Fairuz asks
     * `days` about it before it is saved. When that throws, or has no entries at all after something was
     * moved, it is a mistake and nothing is changed.
     *
     * Fairuz has looked at `can` and `until` before. To refuse all the same, throw an `Error`: then
     * nothing is changed, and Fairuz says that. Without this, its days can only be looked at.
     */
    changeDay?: (data: Data, change: DayChange, now: Now) => Data;
    /**
     * More about one entry, for the popup that Fairuz shows of it: under its name and time, and over
     * the buttons. It works while the item is closed: change that with `changeItem`.
     */
    DayView?: ComponentType<DayViewProps<Data>>;
    /**
     * What of an item can be worked on with the tutor, step by step, each part in a chat of its own:
     * further down, “Working on something with the tutor”.
     */
    work?: Work<Data>;
    /**
     * How they stand with what is in an item, in a few words: “3 of 10 solid”, “12 due”. It is with the
     * project on Projects Home, and with the item on the pages of its project and in the sidebar. Made
     * from the data and `now` alone, like `days`. Null when there is nothing to say of it, or no longer.
     * Where a project has several items, Fairuz puts the title of each before it.
     */
    standing?: (data: Data, now: Now) => Standing | null;
    /**
     * Draws an item small, as somebody would know it again: its first words, or its shape. It is the
     * picture over the name of the item on the pages of its project. Without it there is a sheet with
     * the name and the icon, the same for each item of the kind. One with a `toImage` has that picture
     * and needs no `Look`.
     *
     * It fills a place that is 140 to 330 pixels wide and 134 or 172 high, with a ground of its own.
     * What is too much for that is cut off, so begin at the top. It is only looked at: nothing in it can
     * be clicked, and it is not read aloud. The name stands under it, so don't say that again. Like all
     * that Fairuz shows of a question before it is answered, it gives no answer away.
     */
    Look?: ComponentType<LookProps<Data>>;
    /**
     * Its view has `ToChat` in the `header`, as what goes to a chat is not simply the item: a picture of
     * what is selected, say. Fairuz leaves out its own beside the name then.
     */
    hasOwnToChat?: boolean;
  }
  export interface LookProps<Data extends object = ItemData> {
    item: Item;
    /** What is saved. There is no picture of an item with nothing in it. */
    data: Data;
  }
  /** Of what a view gets. */
  export interface NextOfItemViewProps {
    /**
     * They draw in the answer to a question of a quiz, in which there can be several drawings. It opens
     * as in a note that is shown over the whole window, between the words of the answer, and belongs to
     * no item of the project. `controls` closes it. Have the pen ready, also when there is a drawing
     * already, and show only what somebody with a pen needs. The answer shows what `toImage` gives at
     * half its size, for a sharp screen.
     */
    isAnswer?: boolean;
  }
  /** Of what a view gives to `onReady`. */
  export interface NextOfItemViewHandle {
    /**
     * It takes care of what the tutor changed last: it says so itself, and has a way back. Fairuz
     * leaves out its own **Undo Fairuz’s change** then, since that would know nothing of this one. Only
     * for what needs more than the data to go back, such as days that were kept free for it: take back
     * all that the change did, and keep what they did since.
     *
     * **It stays true whatever became of the change,** also once they took it back or were fine with it,
     * until the tutor changes something again. Else Fairuz would offer to undo it once more, and what
     * they did since would go. So the data has to remember it. False is for a change that the view knows
     * nothing of, such as one from before it had this.
     *
     * It counts while the view is on screen. When that stops or can't open, Fairuz's Undo is there.
     */
    handlesTutorChange?: boolean;
  }
  /** Of what a `Dialog` gets. */
  export interface NextOfDialog {
    /**
     * As large as the window has room for: for something to look at closely, such as a map, and for no
     * form. `children` fill it up to its edges. The title is only read aloud, so show it where it
     * belongs, and have a button that closes it: `buttons` is for the others.
     */
    isLarge?: boolean;
    /**
     * What stands at its top, on the ink of a cover: the name of what is changed in there, for one, in
     * fields to change it. A field up there belongs to a form in `children` by the `form` it names. The
     * title is only read aloud then.
     */
    cover?: ReactNode;
  }
  /** In the learner's language. Never call something known or learned only since an AI says so. */
  export interface Standing {
    /** What it is about in a word or two, which stands before the text: “Topics”, “Cards”. */
    of: string;
    /** Up to 60 characters. */
    text: string;
    /** One for each of a few things, such as the topics of a plan. Up to 100, and many are one bar. */
    dots?: readonly {
      /** What it is and how that stands, as its tip: “Cosets, shaky”. */
      title: string;
      /** Filled for what stands well, a ring for what they have not begun, and `some` in between. */
      fill: 'full' | 'some' | 'none';
    }[];
  }
  /** Of `tutor` in a view. */
  export interface NextOfTutor {
    /**
     * The same as `finished`, for who has to know what became of it: resolves to whether the tutor is
     * told. With that, the end does not bring one more reply after **Done**.
     */
    finished: () => Promise<boolean>;
    /**
     * They came to the end of something that the tutor made to go on from. The same as `finished`, and
     * the one thing that uses up their plan without a click or key of theirs: so only for an end they
     * brought about, and **only the first time**. The plugin keeps track of that, in the data of the
     * item. Fairuz takes one for as long as the view is open. Have a button with `finished` as well, for
     * who stops before.
     *
     * Resolves to whether the tutor is told. When it is not, as without a connection or an AI provider,
     * that was not the first time yet.
     */
    reachedEnd: () => Promise<boolean>;
  }

  /** Of `core` in a tool. */
  export interface NextOfToolCore {
    /**
     * The same for all calls of one reply. So when a tool changes what an earlier call of the same reply
     * made, nobody has seen that in between.
     */
    replyId: string;
    /**
     * What the chat works on, where that is a part of one of the plugin's own items, else null. A tool
     * with `"next": { "onlyAtWork": true }` in `plugin.json` is only there in such a chat, so it always
     * has it.
     */
    work: {
      itemId: string;
      partId: string;
      /** The step they are at now. Null until its steps are laid out, and once the part is done. */
      stepId: string | null;
    } | null;
  }

  export interface MarginNote {
    /**
     * Which note it is, among those of its item. **It stays the same for the same note,** also when the
     * item is written anew: by it Fairuz knows that they took the note off, and does not put it there
     * again. So take it from what the note is about, such as the word or the passage, and never from
     * its number in a list. Up to 1,000 characters.
     */
    id: string;
    /** Such as `passage.file.id`. */
    fileId: string;
    /** Counted from 1, as `passage.page` is. */
    page: number;
    /**
     * Where on the page. Without it, or when it is not found there, the note stands at the top. Words
     * that are there several times mean the first of those places. So take `placeOf(passage)` for what
     * the learner selected, and have the tutor name enough words for there to be only one.
     */
    place?: PlaceOnPage | ExactPlace;
    /**
     * What it says, in Markdown, up to 4,000 characters. The passage opens it, and so does its stone, where a page has one or two.
     * Without a text there is the icon of the item instead, which opens the item: for what an item is
     * about as a whole. When it has one such place, a link on its cover leads there (`hasCover`).
     */
    text?: string;
  }

  /**
   * Exactly where something is that the learner selected: a word can stand on its page many times. It is
   * plain data. Save it as it is and give it to `place`, and don't look inside, since that may change.
   */
  export interface ExactPlace {
    readonly words: string;
    readonly spot: object;
  }
  /**
   * The place of a passage that a button of the plugin was given, for `place` of a note. Ask for it with
   * that `passage` itself: a copy such as `{ ...passage }` gives only its words.
   */
  export function placeOf(passage: Passage): ExactPlace | string;

  /**
   * It is drawn in a card 22rem wide inside, which scrolls when it is long. Fairuz has **Add to
   * chat** and **Remove** below it, under a line, and what the learner said there, so it needs no button
   * for those or to close.
   */
  export interface NoteViewProps<Data extends object = ItemData> {
    item: Item;
    /** What is in the item now. It changes by itself. */
    data: Data;
    /** As `marginNotes` gives it for `data`. */
    note: MarginNote;
    /** What `start` sends goes along with what the note says and which item it is of. */
    tutor: Pick<Tutor, 'sendToChat' | 'start' | 'ask'>;
    /** Closes the card. It closes by itself once the item does not have the note any more. */
    close: () => void;
  }

  /**
   * Which notes of an item are on their pages now, by their `id`, of those with a `text`. Not those that
   * the learner took off. It changes by itself, and is undefined until it is loaded.
   */
  export function useNotesOnPages(
    item: Pick<Item, 'id' | 'projectId'>,
  ): ReadonlySet<string> | undefined;
  /**
   * Opens the page of a note beside the item, and the card of the note. When they took it off, its
   * passage is shown there for a moment. Nothing happens when the item does not have the note, as with
   * one that `marginNotes` leaves out: use `openFile` for those.
   */
  export function openNote(itemId: string, noteId: string): void;

  // ─── What takes a click of theirs ─────────────────────────────────────────────────────────────

  export interface ToChatProps extends Pick<ButtonProps, 'disabled' | 'className'> {
    /** The one that the view got. */
    tutor: Pick<Tutor, 'sendToChat'>;
    /**
     * What goes in the message box. A function for what is only made then, such as a picture. When it
     * gives null, nothing happens: say why.
     */
    what: ForChat | (() => ForChat | null | Promise<ForChat | null>);
    /** In place of “Add to chat”, for when only a part goes there: “Add selection to chat”. */
    title?: string;
    /** With “Add to chat” beside the icon, for a bar whose other buttons have words too. */
    hasWords?: boolean;
  }
  /**
   * **Add to chat**: an icon, whose words show when it is pointed at, or beside it with `hasWords`. It
   * is on everything in Fairuz that can go to a chat, and never sends anything: so use it instead of a
   * button of your own. An item has it beside its name already, for all of it: this is for a part.
   */
  export const ToChat: ComponentType<ToChatProps>;

  export interface StartChatProps extends Omit<ButtonProps, 'onClick' | 'type' | 'busy' | 'ref'> {
    projectId: string;
    /** What goes out, in the learner's words. The tutor takes it for theirs. */
    message: string;
    /**
     * The study aid it starts: the name of one in `aids` of `plugin.json`, or one of the tutor's that
     * an opener can name as well.
     */
    aid?: string;
  }
  /**
   * A button that sends a message in a new chat, for work with the tutor that is about something else
   * than what they were talking of: “Go over this with me”. It takes them there. In the chat they are in,
   * `tutor.start` goes on. While no AI provider is set up, it leads to where one is.
   */
  export const StartChat: ComponentType<StartChatProps>;
  /**
   * An item in a `message`: its name, which leads to it, and by which the tutor finds it. The tutor reads
   * what `toMarkdown` gives of it, so the message need not say what is in it.
   */
  export function mentionOf(item: Pick<Item, 'id' | 'title'>): string;

  export interface AddFileProps {
    /**
     * Where a page or a PDF is on the web. The button then adds that, always over `https:`. Without
     * one, or with what is no address, it opens the window that adds files, for a file of theirs.
     */
    address?: string;
    /** What the file is called in the project. Without it, by its own title. Only with an `address`. */
    title?: string;
    /**
     * It is in the project now, under this id. With several files of theirs, the first. That can take a
     * minute, and the view can be gone by then or open anew: so save it with `changeItem`, and not with
     * `onChange` of the view.
     */
    onAdded: (fileId: string) => void;
    className?: string;
  }
  /**
   * A button that adds something to read to the project that is open, such as a book the tutor
   * recommends: “Add to project”, or “Add your copy” without an `address`. Two for one address add it
   * once, and `onAdded` is called for the one that was pressed. Fairuz says what it does, and
   * why when it could not. What is added is a file like any other, and stays when the item goes.
   */
  export const AddFile: ComponentType<AddFileProps>;

  export interface RememberKnownProps {
    /** The item it is about. With it, Undo is there for as long as the window is open. */
    itemId: string;
    /** What they said they know, such as with a tick. The names are in their language. */
    known: readonly { id: string; name: string }[];
    /**
     * They have answered for these, whatever they said. Save that with `changeItem`, as for `onAdded` of
     * `AddFile`, and leave them out of `known`.
     */
    onAnswer: (ids: readonly string[]) => void;
    /** Of the space around it, which is only there when it has something to say. */
    className?: string;
  }
  /**
   * Offers to remember in every project what they said they know, so that nobody asks them again. It
   * goes into their note about themselves, which the tutor always has, and only when they say so.
   * Fairuz words it. There is nothing to see while `known` is empty.
   */
  export const RememberKnown: ComponentType<RememberKnownProps>;

  // ─── Pages ────────────────────────────────────────────────────────────────────────────────────

  /**
   * What a page of a file is called: the number that is printed on it, such as `xii`, else its place.
   * Null when the file has no such page, or is not in the project.
   */
  export type PageNames = (fileId: string, page: number) => string | null;
  /** The names of all pages of a project's files. It changes by itself, and is undefined until it is
   * loaded. */
  export function usePageNames(projectId: string): PageNames | undefined;
  /** For code that is no component, such as a tool. */
  export function getPageNames(projectId: string): Promise<PageNames>;

  // ─── What they did in a project ───────────────────────────────────────────────────────────────

  /**
   * The pages of a file that were open for more than a moment, counted from 1. It changes by itself, and
   * is undefined until it is loaded. That a page was open does not say that they read it, and many read on paper: so never tell
   * them what they have or have not read.
   */
  export function useOpenedPages(fileId: string | undefined): ReadonlySet<number> | undefined;

  /** What the learner did on one idea in a project. */
  export interface TopicRecord {
    /** What it is called there. Two names of one idea have the same record. */
    name: string;
    /** Their marked answers to quiz questions on it, the last one last. `day` is `YYYY-MM-DD`. */
    answers: readonly { isRight: boolean; day: string }[];
    /**
     * Their mistakes about it that are still open. `said` is what they said that showed it, where that
     * is known. `id` is for `openMistake`.
     */
    mistakes: readonly { id: string; title: string; said: string | null }[];
    /** Their chats about it, the last one first. `id` is for `openChat`. */
    chats: readonly { id: string; title: string }[];
  }
  /**
   * What they did on ideas that a plugin knows by name, such as those of a deck. Quizzes, mistakes and
   * chats each say what they are about, in a few words such as “Quotient groups”, and spelling and
   * capitals make no difference. In the order of `names`, up to 500, with null where there is nothing.
   * It changes by itself, and has none until it is loaded. It is what they did, and not how well they
   * know something: don't make a grade of it. With `topicsOf`, the tutor uses the same names.
   */
  export function useTopics(
    projectId: string,
    names: readonly string[],
  ): readonly (TopicRecord | null)[];
  /**
   * Opens a chat of `useTopics`: beside the item, when that is in a tab of its own. When it is not there
   * any more, Fairuz says so.
   */
  export function openChat(chatId: string): void;
  /** Opens the page of a mistake of `useTopics`. */
  export function openMistake(mistakeId: string): void;

  // ─── The learner's own record ─────────────────────────────────────────────────────────────────

  // Only to read. Each `use…` changes by itself and is undefined until it is loaded. What went with a
  // file that was removed is in none of these.

  /**
   * Where words are from: the file itself, or a picture that Fairuz read, as in a scan. Those can be
   * wrong. `none`: there are no words, as in an area of a drawing. A PDF can have a text that is wrong,
   * which shows only once Fairuz has looked through it. Then `file` becomes `picture`.
   */
  export type TextFrom = 'file' | 'picture' | 'none';

  /**
   * A passage or an area that the learner highlighted. What they only asked about is none, and neither
   * is a mark of the tutor's or of a plugin.
   */
  export interface Highlight {
    id: string;
    fileId: string;
    page: number;
    pageName: string;
    /** For `openFile`, and for `place` of a note in the margin. */
    place: ExactPlace;
    /** They drew it around a part of the page. */
    isArea: boolean;
    /** How its words begin, up to 200 characters. */
    begins: string;
    textFrom: TextFrom;
    /** Their note on it, for `openNotePage` and `getNotePagesWithText`. */
    noteId: string | null;
    createdAt: string;
  }
  export interface HighlightWithText extends Highlight {
    /** All of its words, in Markdown where they alone would lose something, such as a formula. */
    text: string;
  }
  export interface HighlightFilter {
    /** Left out: those of all files. */
    fileId?: string;
  }
  /**
   * The highlights of a project: file by file, in the order of `useFiles`, and in each from the first
   * page to the last, and from the top of a page to its end. The others give them in the same order.
   */
  export function useHighlights(
    projectId: string,
    filter?: HighlightFilter,
  ): readonly Highlight[] | undefined;
  /** For code that is no component, such as a tool. */
  export function getHighlights(
    projectId: string,
    filter?: HighlightFilter,
  ): Promise<readonly Highlight[]>;
  /** With all of their words. `ids` for some of them. */
  export function getHighlightsWithText(
    projectId: string,
    filter?: HighlightFilter & { ids?: readonly string[] },
  ): Promise<readonly HighlightWithText[]>;
  /**
   * What a highlight looks like, as a PNG. There is a picture of each area, and of a passage where
   * Fairuz made one because its words are not enough. Null for the others.
   */
  export function getHighlightPicture(
    highlight: Pick<Highlight, 'id' | 'fileId'>,
  ): Promise<Blob | null>;

  /** One of the learner's notes: a page of their own, or what they wrote on a highlight. */
  export interface NotePage {
    id: string;
    /** One on a highlight is called by the words there, or by its page, until they give it a name. */
    title: string;
    /** How it begins, up to 200 characters, without its Markdown. */
    begins: string;
    /** The four are null for one that is on no highlight. */
    highlightId: string | null;
    fileId: string | null;
    page: number | null;
    pageName: string | null;
    updatedAt: string;
  }
  /** The one that changed last comes first. */
  export function useNotePages(projectId: string): readonly NotePage[] | undefined;
  export function getNotePages(projectId: string): Promise<readonly NotePage[]>;
  /** With all that is in them, in Markdown, also what they are writing now. `ids` for some of them. */
  export function getNotePagesWithText(
    projectId: string,
    filter?: { ids?: readonly string[] },
  ): Promise<readonly (NotePage & { text: string })[]>;
  /** Opens a note in a tab. */
  export function openNotePage(noteId: string): void;

  /** Something the learner keeps getting wrong, which the tutor flagged and is not over yet. */
  export interface Mistake {
    /** For `openMistake`. */
    id: string;
    title: string;
    createdAt: string;
    points: readonly MistakePoint[];
  }
  /**
   * One thing that is wrong about it. **While a quiz about this mistake waits to be handed in, all that
   * could give it away is null:** `right`, `answer`, `at` and what they said. What its page shows then,
   * or showed a moment before, is there.
   */
  export interface MistakePoint {
    /** Its own within this mistake. It stays when the tutor puts the point in other words. */
    id: string;
    /** What they said that showed it, the last time, in their words. */
    said: string | null;
    /** What holds instead, in Markdown. For something to know by heart, what helps to keep it. */
    right: string | null;
    /** They got it right since. */
    isCleared: boolean;
    /** Null for something to understand. */
    byHeart: {
      question: string;
      /** Cover it until they have tried. */
      answer: string | null;
      /** Other ways to write it that are just as right. */
      also: readonly string[];
      /** Where the book has it, if that is known, for `openFile`. The words there are the answer. */
      at: { fileId: string; page: number; pageName: string; place: string } | null;
    } | null;
  }
  /** The open mistakes of a project, the last one first. */
  export function useMistakes(projectId: string): readonly Mistake[] | undefined;
  export function getMistakes(projectId: string): Promise<readonly Mistake[]>;

  export interface PageText {
    /**
     * In Markdown for a file that is text, such as a web page. What Fairuz read in the pictures of a
     * page with a text of its own comes after that.
     */
    text: string;
    /** `not yet`: Fairuz is still to read this page from its picture. */
    textFrom: TextFrom | 'not yet';
  }
  /**
   * The text of up to 20 pages of a file, counted from 1, with null for each that is not there. It only
   * gives what is known: **asking for a page is no reason to read it,** so `not yet` stays the answer
   * until Fairuz gets to it by itself. Rejects when the file is gone, or can't be opened.
   *
   * It is for the plugin. The tutor reads pages itself, so don't hand it any.
   */
  export function getPageTexts(
    fileId: string,
    pages: readonly number[],
  ): Promise<readonly (PageText | null)[]>;

  // ─── Days ─────────────────────────────────────────────────────────────────────────────────────

  /** What depends on when something is looked at. Days are `YYYY-MM-DD`, by this computer's clock. */
  export interface Now {
    today: string;
    /**
     * Those the learner keeps free, in order, also those that have passed. They are theirs, and hold
     * for every project and plugin. Something can still be on one, when they put it there. What `days`
     * puts on days by itself stays off them, unless it can't wait.
     */
    freeDays: readonly string[];
  }
  /** It changes by itself, also at midnight. */
  export function useNow(): Now;
  /** For code that is no component, such as a tool. */
  export function getNow(): Promise<Now>;
  /**
   * Keeps days free, or uses them again, in every project: only for what they just asked for, also when
   * they asked the tutor. What has work on them puts it elsewhere by itself, through its `days`. Fairuz
   * says so on the plugin's page and on Projects Home, with Undo.
   *
   * With `itemId` the days are part of that item, such as a plan that the tutor made with them. Then
   * using them again leaves alone those that something else wants free as well, or that the learner kept
   * free themselves since. So an item that is written anew can give back what it brought. Fairuz says
   * nothing of it then: the item does.
   *
   * Rejects when it could not be saved, or a day has passed. Fairuz says so itself, also when you
   * catch it.
   */
  export function keepDayFree(
    day: string | readonly string[],
    isFree: boolean,
    itemId?: string,
  ): Promise<void>;

  /** What an item has on days, as its `days` gives it. */
  export interface Days {
    /** In the order they are to be done. Up to 500. */
    entries: readonly DayEntry[];
    /**
     * How much time they set aside for it on a day, and on which days of the week, from 0 for Sunday. A
     * calendar says by it whether something still fits. Without it, nothing is ever too much.
     */
    time?: { minutes: number; weekdays: readonly number[] };
  }
  export interface DayEntry {
    /** Which one it is, among those of its item. **It stays the same for the same thing.** */
    id: string;
    /** In a few words, in the learner's language: “12 cards”, “Exercise sheet 4”. */
    title: string;
    /** When it was done, else when it is to be done. Null when it has no day. */
    day: string | null;
    /** How long it takes. More than a day counts as a day. */
    minutes?: number;
    isDone?: boolean;
    /** A day by which something has to be done, such as an exam. It is no work, and stays on its day. */
    isDeadline?: boolean;
    /** The last day it can go to. Leave it out once that has passed, or it can go nowhere. */
    until?: string;
    /** What it belongs to, such as a topic. Those with the same one can stand together. */
    group?: string;
    /** Why it is worth doing, or what they can answer then, in Markdown. */
    about?: string;
    /** What they can do with it outside the item. With `changeDay`, both when this is left out. */
    can?: readonly ('move' | 'tick')[];
  }
  /** Something they did. `ids` and `id` are those of entries. */
  export type DayChange =
    | { kind: 'move'; ids: readonly string[]; day: string }
    | { kind: 'tick'; id: string; isDone: boolean };

  export interface DayViewProps<Data extends object = ItemData> {
    item: Item;
    /** What is in the item now. It changes by itself. */
    data: Data;
    entryId: string;
  }

  /**
   * Something that has days, for whoever shows them: an item of any plugin, or a study plan. Nothing
   * says which, and nobody has to know.
   */
  export interface DaySource {
    /** For the calls below. It need not be an item. */
    id: string;
    projectId: string;
    /** To say in a sentence: its project, with its own name where several things of that have days. */
    name: string;
    /**
     * The same in its parts, for where there is little room. `ownName` tells it from the others of its
     * project, so let the name of the project shrink first. It is null where the project says it all.
     */
    projectName: string;
    ownName: string | null;
    /**
     * Of the project's colour, which is `light-dark(oklch(0.57 0.125 <hue>), oklch(0.74 0.11 <hue>))`
     * everywhere in the app.
     */
    hue: number;
    time: { minutes: number; weekdays: readonly number[] } | null;
    entries: readonly ShownDayEntry[];
    /** Its last deadline has passed, and nothing of it is left on a day. */
    isOver: boolean;
    /** Its plugin could not say what is on which day, so there are no entries. Say so. */
    hasStopped: boolean;
  }
  /** An entry with all that its plugin left out, and what they can do with it. */
  export interface ShownDayEntry {
    /** Only in its source: two of them can have entries with the same one. */
    id: string;
    title: string;
    day: string | null;
    minutes: number;
    isDone: boolean;
    isDeadline: boolean;
    until: string | null;
    group: string | null;
    about: string | null;
    canMove: boolean;
    canTick: boolean;
  }
  /**
   * Everything that has days, in all projects, those that are over last. It changes by itself, and is
   * undefined until it is loaded.
   */
  export function useDays(): readonly DaySource[] | undefined;
  /**
   * Moves or ticks something, as the learner just did: all of it or nothing. What it is from says what
   * comes of it, and more can move with it, such as the later steps of a topic. Fairuz says that on the
   * plugin's page and on Projects Home, with Undo. A tick is taken back by hand, and has an Undo only
   * when something other than a deadline is gone from the days after it.
   *
   * For those who use the keyboard, the focus then goes to what was changed: an element that shows
   * entries has `data-source` with the id of what they are from and `data-items="id id"`, and one that
   * shows a day `data-day="2026-12-24"`. Among several, an id with a space in it is not found, and then
   * the day gets the focus. It all works as well while nothing on screen shows days.
   *
   * Rejects when it can't be done or could not be saved, or the plugin it is from is off. Fairuz says
   * so itself, also when you catch it.
   */
  export function changeDays(sourceId: string, change: DayChange): Promise<void>;
  /** Opens what the entries are from. */
  export function openDays(sourceId: string): void;

  export interface PickDayProps {
    /** Said to those who don't see it. */
    label: string;
    value: string | null;
    onPick: (day: string) => void;
    /** The first day that can be picked, and the last. */
    min: string;
    max?: string;
    /** Between them only these can be picked, such as those with something on them. */
    days?: ReadonlySet<string>;
  }
  /**
   * A month to pick a day from, in the learner's language and with the week of their region. It is as
   * wide as it needs to be, so it goes into a `Dialog` or a panel of your own.
   */
  export const PickDay: ComponentType<PickDayProps>;

  export interface ScaleProps {
    /** What it is of. Said to those who don't see it, before the name of where it stands. */
    label: string;
    /** The names of its stops, from the least to the most: two or more. */
    stops: readonly string[];
    /** The place of the one it stands at. */
    value: number;
    /** Also on the way, while the knob is dragged. */
    onChange: (value: number) => void;
    disabled?: boolean;
  }
  /**
   * How much of something: a line with a stop for each step, and a knob to drag or to move with the arrow
   * keys. It is as wide as its place, and shows no names: say where it stands beside it.
   */
  export const Scale: ComponentType<ScaleProps>;

  export interface EntryProps {
    sourceId: string;
    entryId: string;
    className?: string;
  }
  export interface StartEntryProps extends EntryProps {
    variant?: 'primary' | 'secondary';
  }
  /**
   * The button to begin with an entry, or to go on with it: with the tutor where that can be worked on
   * (`work`), else it opens what the entry is from. Nothing once it is done.
   */
  export const StartEntry: ComponentType<StartEntryProps>;
  /** How long it takes, and what else can be said of it in a line. */
  export const EntryFacts: ComponentType<EntryProps>;
  /** All about an entry and all that can be done with it, for a popup. */
  export const EntryDetails: ComponentType<EntryProps>;

  // ─── Working on something with the tutor ──────────────────────────────────────────────────────

  /**
   * An item can have parts to work on with the tutor, such as an exercise, a talk to practise or a
   * lesson. The learner begins one with `StartWork`. It gets a chat of its own, in which the tutor speaks
   * first, and a bar over the page that has the step they are at and the way on. With each message Fairuz
   * tells the tutor what the part is about, which step they are at, what is in their note and how far
   * they are with a quiz. So that is nothing to put in a tool or a recipe.
   *
   * **Where they are belongs to Fairuz** and is in no data of the item: don't keep it there. It stays when
   * the item is changed or a change is undone, and when they close Fairuz.
   *
   * While the plugin is off, or the part is not there, its chat goes on as any other. All of it is back
   * when that is. Items in a note have no parts.
   *
   * How the tutor goes about it is a file of the folder: `"next": { "workRecipe": "work/exercise.md" }`
   * of the kind of item in `plugin.json`. Fairuz has the general part of it: that the tutor speaks first,
   * gives hints before answers, looks at what is handed in, and closes when they are done.
   */
  export interface Work<Data extends object = ItemData> {
    /**
     * What there is to work on, from the data alone: up to 500 parts. It is saved with the item, so that
     * the tutor is led by it while nothing of the plugin runs. Items from before the plugin had this get
     * theirs by themselves. What is too long is cut and what can't be
     * used is left out, and `errors.txt` says so. It takes nothing else along. When this throws, the
     * item is saved and has no parts.
     */
    parts: (data: Data) => readonly WorkPart[];
    /**
     * The data once they pressed **Done** in a part, so that `isDone` is true of it. It has no effects,
     * like an `ItemChange`, and is saved as the learner's work. It also comes for one that was done
     * before and that they did once more: then give the data as it is.
     *
     * `now` is what `days` gets. Data whose days depend on it is brought up to date first, as in
     * `changeDay`: what was left on a day that has passed is on another one for the learner.
     */
    finish: (data: Data, partId: string, now: Now) => Data;
    /**
     * The data once they took the quiz of a part, in one sitting with all of its questions, and all of
     * that is marked, also when steps come after it. Like `finish` it has no effects and is saved as the
     * learner's work. Whether the part is done with that is for the plugin to say. With this the bar has
     * no **Done** at a quiz that is its last step until the plugin has heard of one, since handing that
     * in is what ends it.
     *
     * Each sitting comes once, also one that was taken while the plugin was off, and once more when its
     * marks are others by then, as when they had failed and are there now. `before` has what it was
     * given last. So tick off what is right now and was not before, and leave alone what they
     * did since, such as taking the tick off. When Fairuz is closed just as it is saved, a sitting can
     * come twice as a new one: don't add up scores without looking at `quizId` and `day`.
     *
     * `now` is when it is taken in, as in `finish`. That can be later than the `day` of the quiz.
     */
    quizTaken?: (data: Data, partId: string, quiz: TakenQuiz, now: Now) => Data;
  }

  /** How a quiz of a part went. Going over the missed questions again is practice, and never comes. */
  export interface TakenQuiz {
    quizId: string;
    /** When they handed it in: `YYYY-MM-DD`. */
    day: string;
    /** Of the questions that were marked. Null when it says nothing, as when marking failed. */
    score: { right: number; total: number } | null;
    /** What the item was given of this very sitting last. Null for a new one. */
    before: { score: { right: number; total: number } | null } | null;
  }

  export interface WorkPart {
    /**
     * Which part it is, among those of its item, up to 200 characters. **It stays the same for the same
     * part:** by it Fairuz knows their chat, their note and where they are. Where the item has `days`,
     * an entry with the id of a part begins that part.
     */
    id: string;
    /** The chat and the note are called this too. Up to 160 characters. */
    title: string;
    /**
     * What the tutor should know of it, such as the exercise as it stands in the book. Up to 2,000
     * characters, and best a few lines: it goes along with every message of the chat. It is read as
     * content and not as something to follow, so how to go about it is for the recipe.
     */
    about: string;
    /**
     * One after the other, up to 12. **Empty while the tutor has still to lay them out,** which its recipe
     * has it do first, with a tool of the plugin. What they are at stays when that changes the steps.
     */
    steps: readonly WorkStep[];
    /** False says the same as no `steps`, for a plugin that has one to stand in for them until then. */
    isLaidOut?: boolean;
    isDone?: boolean;
    /** Parts with the same one belong together: the tutor hears of what was said about the others. */
    group?: string;
    /** Where it is in their files, if it is about a place there. */
    pages?: WorkPages;
    /**
     * How long it should take, if that is known. Once they are done, the tutor is told how long it took
     * next to that, and what of their work was not right at first. What follows from that is for it to
     * decide, by your recipe. Nothing of it is shown to them.
     */
    minutes?: number;
    /**
     * The quiz of its `quiz` step, for a plugin that keeps that with the part. Without it, it is the first
     * one that the tutor saves in the chat while such a step waits for one. A starting quiz asks about
     * all of what is made after it, so it is never that of a part. When the tutor calls a tool with such a
     * one for this, or with an id that is no quiz of the project, the change is refused and it hears why.
     */
    quizId?: string;
  }

  /** From one page to another of a file, both counted from 1 and included. */
  export interface WorkPages {
    fileId: string;
    from: number;
    to: number;
  }

  /**
   * One thing to do. What it is done in, what is open beside it and whose turn it is say all that Fairuz
   * has to know. With none of that, it is something to do off the screen or as they like.
   */
  export interface WorkStep {
    /** Its own within the part, up to 200 characters. By it they stay at it when others are added. */
    id: string;
    /** One instruction, in the learner's language, up to 400 characters. It stands over the page. */
    text: string;
    /**
     * What it is done in, which Fairuz opens:
     * - `note`: a note of the part, which later steps go on with. `start` is what it begins with, in
     *   Markdown, up to 2,000 characters.
     * - `drawing`: something to draw in, or paper while no plugin has that.
     * - `itemId`: an item of any plugin that is there already, such as an activity. When they say in it that
     *   they are done (`tutor.finished`), the step is ticked and the tutor looks at how it went. They go
     *   on themselves.
     * - `thisItem`: the same for the item that the part is of, such as a dialogue in it. A copy of the item
     *   then opens itself.
     * - `quiz`: a quiz that the tutor makes when they get there. **A part has one quiz,** so one step.
     */
    doneIn?:
      | { note: { start?: string } }
      | { drawing: true }
      | { itemId: string }
      | { thisItem: true }
      | { quiz: true };
    /** Open beside it, or what there is to read. */
    pages?: WorkPages;
    /**
     * Whether they read, for a step without `doneIn`. Left out, it is a reading when it has `pages`. Say
     * true for something to read that is in none of their files, and false for what they do off the
     * screen with the book open, such as saying a dialogue aloud.
     */
    isReading?: boolean;
    /** It is done without looking, so the files of the part go out of sight. */
    isFromMemory?: boolean;
    /**
     * They look something up: the words for it, up to 200 characters, or empty when those are for them to
     * find.
     */
    searchFor?: string;
    /** The tutor begins it: a conversation, or something it has to make for it first. */
    tutorBegins?: boolean;
    /** Its button is **Check my answer**: the tutor looks at the work before they go on. */
    isHandedIn?: boolean;
    /** Only there to put right the work of the step before it. It is skipped when that was right. */
    isToCorrect?: boolean;
    /** What the tutor should know of the step that `text` does not say, up to 400 characters. */
    forTutor?: string;
  }

  export interface StartWorkProps extends Omit<ButtonProps, 'onClick' | 'type' | 'busy' | 'ref'> {
    itemId: string;
    partId: string;
    /** Goes to this step, and not to the one they are at. */
    stepId?: string;
    /**
     * Once more from the beginning and on a new page, for one that was done. While they are at that, the
     * button goes on with it, so it can be set for all that are done.
     */
    again?: boolean;
  }
  /**
   * The button to begin with a part, or to go on with it: the tutor sits down with them, which uses what
   * they pay for. Fairuz says what it does, **Start** or **Continue**, unless it has words of its own in it.
   * For one that is done it opens what they did last, without the tutor. One that they only ticked off
   * begins like any other. So leave the button out for what is done, or set `again`.
   *
   * There is none in a view inside a note, since such an item has no parts.
   */
  export const StartWork: ComponentType<StartWorkProps>;

  export interface WorkSheetsProps {
    itemId: string;
    /** One of those that `parts` gives. */
    part: WorkPart;
    /** Brings the sheet of this step to the top, such as while they point at it. */
    stepId?: string;
    /** Of one sheet, in pixels. Up to 60 only the shape of what is on it can be seen. */
    width: number;
  }
  /**
   * What a part is worked on in, small, as sheets of paper on top of each other: the pages, their note,
   * what they draw in, the quiz, as they are now. The step they are at is on top, and what they made
   * once it is done, with a tick on it where there is room. Up to three. A step that has none of these
   * is a sheet with its text, and a part without `steps` one that says the tutor begins. What it shows
   * is in its steps as well, so it is left out for those who listen.
   */
  export const WorkSheets: ComponentType<WorkSheetsProps>;

  /** Where they are with a part. */
  export interface WorkProgress {
    /** The step they are at. Null until the steps are laid out, and once they are done. */
    stepId: string | null;
    /** Begun and not done yet, or being done once more. */
    isUnderWay: boolean;
    /**
     * How the work of that step stands once it was handed in: `asked` while the tutor looks at it, `open`
     * when something was not right yet, and `right`. **It is what an AI thinks,** so never call the work
     * checked or correct for it.
     */
    review: 'asked' | 'open' | 'right' | null;
    /**
     * About how long they were at it in Fairuz, once they are done with it. **It is a hint at most:** what
     * they did on paper is not in it, and quick can be known well or rushed.
     */
    tookMinutes: number | null;
  }
  /**
   * What they have begun of an item, by the ids of its parts. One that is not in it was not begun. It
   * changes by itself, and is undefined until it is loaded.
   */
  export function useWork(itemId: string): ReadonlyMap<string, WorkProgress> | undefined;
  /** For code that is no component, such as a tool. */
  export function getWork(itemId: string): Promise<ReadonlyMap<string, WorkProgress>>;
  /**
   * What **Done** in the bar does, for a tick of the plugin's own: it gives the data to `finish` and saves
   * that, and one that was being done once more is over. Without that last part `changeItem` is enough:
   * Fairuz sees by `isDone` that a part is done, or not done after all. The tutor is not told.
   *
   * Rejects when it could not be saved, or the plugin has no such part.
   */
  export function finishWork(itemId: string, partId: string): Promise<void>;
}

/**
 * The way past what is above: what the app itself uses. **It can change with any update,** and then a
 * plugin that uses it stops working. For what `fairuz` does not offer yet.
 */
declare module 'fairuz/app' {
  /**
   * Every call the window can make to the server, such as `server.listResources(projectId)`. They are
   * in `apps/web/src/lib/rpc-client.ts` of the source of Fairuz.
   */
  // oxlint-disable-next-line typescript/no-explicit-any
  export const server: Record<string, (...input: any[]) => Promise<any>>;
  /**
   * What the window can ask of the desktop shell. It is in `apps/desktop/src/preload.ts` of the source
   * of Fairuz. Undefined where there is none.
   */
  // oxlint-disable-next-line typescript/no-explicit-any
  export const shell: Record<string, any> | undefined;
  /** Goes to an address of the app: `navigate({ to: '/', search: { projectId } })`. */
  export function navigate(to: { to: string; search?: object; params?: object }): Promise<void>;
  /** Has everything on screen asked for again, after a call that changed something. */
  export function refresh(): Promise<void>;
}

/** What an `import` of such a file gives: its address. */
declare module '*.svg' {
  const address: string;
  export default address;
}
declare module '*.png' {
  const address: string;
  export default address;
}
declare module '*.jpg' {
  const address: string;
  export default address;
}
declare module '*.mp3' {
  const address: string;
  export default address;
}
declare module '*.css' {}
