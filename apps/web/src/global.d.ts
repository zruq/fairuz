import type {
  InterfaceSize,
  KeyShell,
  OpenedFilesShell,
  ReportShell,
  RuntimeBootstrap,
  Spelling,
  SpellingLanguages,
  StartupState,
  TextCommand,
  TextMenu,
  UpdateState,
} from '@fairuz/contracts';

declare module '*.wasm?url' {
  const url: string;
  export default url;
}

export interface FairuzUpdatesBridge {
  getState: () => Promise<UpdateState>;
  /** Calls back on every change; returns a function that stops it. */
  onState: (listener: (state: UpdateState) => void) => () => void;
  /** These resolve when they are done. How they went is in the state. */
  check: () => Promise<void>;
  download: () => Promise<void>;
  /** Restarts Fairuz, unless installing fails before that or the learner refuses the password. */
  install: () => Promise<void>;
  /** The learner went back instead of restarting: quitting must not install it either. */
  postpone: () => Promise<void>;
  /** The page of the version in the state, in the browser. */
  openReleasePage: () => Promise<void>;
}

export interface FairuzTextMenuBridge {
  /** Calls back on a right click in a text field, on selected words, a link or a picture. */
  onOpen: (listener: (menu: TextMenu) => void) => void;
  /** On what is selected, or where the cursor is. */
  run: (command: TextCommand) => Promise<void>;
  /** Puts `text` in place of the misspelled word the selection is on. */
  replaceMisspelling: (text: string) => Promise<void>;
  /** For good: the word is never underlined again. */
  addToDictionary: (word: string) => Promise<void>;
}

export interface FairuzInterfaceSizeBridge {
  get: () => Promise<InterfaceSize>;
  set: (size: InterfaceSize) => Promise<void>;
  /** Calls back on every change, also one with the keys; returns a function that stops it. */
  onChange: (listener: (size: InterfaceSize) => void) => () => void;
}

export interface FairuzSpellingBridge {
  languages: () => Promise<SpellingLanguages>;
  /** From now on. A dictionary that is not there yet is downloaded. */
  check: (spelling: Spelling) => Promise<void>;
}

export interface FairuzLookBridge {
  /** Keeps a picture of the window. */
  keep: () => Promise<void>;
  /** Has the page that is loaded next show it. */
  pass: () => void;
  /** Takes the picture of the last page off this one. Null when there is none. */
  uncover: (() => void) | null;
}

export interface FairuzDesktopBridge {
  /** Where the local server is; rejects unless the startup state is `ready`. */
  getBootstrap: () => Promise<RuntimeBootstrap>;
  getStartupState: () => Promise<StartupState>;
  /** Calls back on every change; returns a function that stops it. */
  onStartupState: (listener: (state: StartupState) => void) => () => void;
  /** Starts the local server again after a failure. */
  retryStartup: () => Promise<void>;
  updates?: FairuzUpdatesBridge;
  /** Who gets the keys while a page of the tutor's is open. */
  interactive?: KeyShell;
  textMenu?: FairuzTextMenuBridge;
  look?: FairuzLookBridge;
  interfaceSize?: FairuzInterfaceSizeBridge;
  /** Not on a Mac, which decides that itself. */
  spelling?: FairuzSpellingBridge;
  /** For reporting a problem. */
  reports?: ReportShell;
  /** What Fairuz is made of, and its terms, in the app that opens text. */
  openLicenses?: () => Promise<void>;
  /** What to finish before the window closes; the shell waits a few seconds for it at most. */
  onBeforeClose: (listener: () => Promise<void>) => void;
  /** OS preferred languages, most preferred first (Electron `app.getPreferredSystemLanguages()`). */
  systemLanguages?: readonly string[];
  /**
   * Tells the server where a file is that they dropped or picked, for one use; null when it is not on
   * the disk.
   */
  giveFile?: (file: File) => Promise<string | null>;
  /** Files that the system asked Fairuz to open. */
  openedFiles?: OpenedFilesShell;
  /** Asks where to save a backup, and gives an id for that place. Null when they cancel. */
  chooseBackupPlace?: () => Promise<string | null>;
  /** Not there when the data folder may have other things in it. */
  deletion?: {
    /** First, and before anything else goes. Fails when the disk is full. */
    prepare: () => Promise<void>;
    /** Ends Fairuz, and deletes all there is in its folder. */
    deleteEverything: () => Promise<void>;
  };
  openFolder?: (subpath?: string) => Promise<{ ok: boolean; path: string; error: string | null }>;
  /** Recolours the OS window buttons drawn over the header (Windows/Linux). */
  /** The language of the menu, which is the shell's own. */
  setLanguage?: (language: string) => Promise<void>;
  setTitleBarColors?: (colors: { color: string; symbolColor: string }) => Promise<boolean>;
}

declare global {
  interface Window {
    fairuz?: FairuzDesktopBridge;
  }
}
