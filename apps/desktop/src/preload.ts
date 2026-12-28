import { contextBridge, ipcRenderer, type IpcRendererEvent, webUtils } from 'electron';
import type {
  InterfaceSize,
  KeyShell,
  MousePress,
  OpenedFilesShell,
  PassedShortcut,
  Report,
  ReportShell,
  Spelling,
  SpellingLanguages,
  StartupState,
  TextCommand,
  TextMenu,
  UpdateState,
} from '@fairuz/contracts';
import { CAN_DELETE_ARGUMENT } from './can-delete.ts';
import { coverWith, passLook } from './cover.ts';
import type { Look } from './last-look.ts';
import { parseSystemLanguagesArgument } from './system-languages.ts';

function listenTo<Told extends unknown[]>(
  channel: string,
  listener: (...told: Told) => void,
): () => void {
  const onMessage = (_event: IpcRendererEvent, ...told: unknown[]) => listener(...(told as Told));
  ipcRenderer.on(channel, onMessage);
  return () => {
    ipcRenderer.off(channel, onMessage);
  };
}

contextBridge.exposeInMainWorld('fairuz', {
  /** OS preferred languages, most preferred first (empty if unavailable). */
  systemLanguages: parseSystemLanguagesArgument(process.argv),
  getBootstrap: () => ipcRenderer.invoke('fairuz:get-bootstrap'),
  getStartupState: () => ipcRenderer.invoke('fairuz:get-startup-state'),
  onStartupState: (listener: (state: StartupState) => void) => {
    const onState = (_event: IpcRendererEvent, state: StartupState) => listener(state);
    ipcRenderer.on('fairuz:startup-state', onState);
    return () => {
      ipcRenderer.off('fairuz:startup-state', onState);
    };
  },
  retryStartup: () => ipcRenderer.invoke('fairuz:retry-startup'),
  updates: {
    getState: () => ipcRenderer.invoke('fairuz:get-update-state'),
    onState: (listener: (state: UpdateState) => void) => {
      const onState = (_event: IpcRendererEvent, state: UpdateState) => listener(state);
      ipcRenderer.on('fairuz:update-state', onState);
      return () => {
        ipcRenderer.off('fairuz:update-state', onState);
      };
    },
    check: () => ipcRenderer.invoke('fairuz:check-for-update'),
    download: () => ipcRenderer.invoke('fairuz:download-update'),
    install: () => ipcRenderer.invoke('fairuz:install-update'),
    postpone: () => ipcRenderer.invoke('fairuz:postpone-update'),
    openReleasePage: () => ipcRenderer.invoke('fairuz:open-release-page'),
  },
  /** Who gets the keys while an interactive page is open. */
  interactive: {
    setIn: (pageId: string | null) => ipcRenderer.send('fairuz:in-page', pageId),
    onRefused: (listener: (pageId: string) => void) => listenTo('fairuz:page-refused', listener),
    onLeft: (listener: () => void) => listenTo('fairuz:page-left', listener),
    onPressed: (listener: (press: MousePress) => void) =>
      listenTo('fairuz:mouse-pressed', listener),
    onShortcut: (listener: (pageId: string, shortcut: PassedShortcut) => void) =>
      listenTo('fairuz:page-shortcut', listener),
  } satisfies KeyShell,
  textMenu: {
    onOpen: (listener: (menu: TextMenu) => void) => {
      ipcRenderer.on('fairuz:text-menu', (_event, menu: TextMenu) => listener(menu));
    },
    run: (command: TextCommand) => ipcRenderer.invoke('fairuz:edit-text', command),
    replaceMisspelling: (text: string) => ipcRenderer.invoke('fairuz:replace-misspelling', text),
    addToDictionary: (word: string) => ipcRenderer.invoke('fairuz:add-to-dictionary', word),
  },
  interfaceSize: {
    get: (): Promise<InterfaceSize> => ipcRenderer.invoke('fairuz:get-interface-size'),
    set: (size: InterfaceSize) => ipcRenderer.invoke('fairuz:set-interface-size', size),
    onChange: (listener: (size: InterfaceSize) => void) =>
      listenTo('fairuz:interface-size', listener),
  },
  // A Mac checks with its own, in the languages of its own settings, and can't be told others.
  spelling:
    process.platform === 'darwin'
      ? undefined
      : {
          languages: (): Promise<SpellingLanguages> =>
            ipcRenderer.invoke('fairuz:get-spelling-languages'),
          check: (spelling: Spelling) => ipcRenderer.invoke('fairuz:check-spelling', spelling),
        },
  reports: {
    log: (said: string) => ipcRenderer.send('fairuz:log', said),
    facts: (said?: string) => ipcRenderer.invoke('fairuz:report-facts', said),
    takePicture: () => ipcRenderer.invoke('fairuz:report-picture'),
    send: (report: Report) => ipcRenderer.invoke('fairuz:send-report', report),
    getCrash: () => ipcRenderer.invoke('fairuz:get-crash'),
    dismissCrash: () => ipcRenderer.invoke('fairuz:dismiss-crash'),
  } satisfies ReportShell,
  openLicenses: () => ipcRenderer.invoke('fairuz:open-licenses'),
  onBeforeClose: (listener: () => Promise<void>) => {
    ipcRenderer.on('fairuz:before-close', () => {
      void listener()
        .catch((err: unknown) => console.error('[fairuz] saving before closing failed:', err))
        .then(() => ipcRenderer.invoke('fairuz:close-window'));
    });
  },
  /**
   * Tells the server where a file is that they dropped or picked from the disk. The window only gets an
   * id: it never names a path.
   */
  giveFile: async (file: File): Promise<string | null> => {
    const path = webUtils.getPathForFile(file);
    return path ? ipcRenderer.invoke('fairuz:give-file', path) : null;
  },
  /** Files that the system asked Fairuz to open, by an id for each. */
  openedFiles: {
    list: () => ipcRenderer.invoke('fairuz:opened-files'),
    onMore: (listener: () => void) => listenTo('fairuz:more-opened-files', listener),
    read: async (id: string) => {
      const address: string | null = await ipcRenderer.invoke('fairuz:address-of-opened-file', id);
      const response = address === null ? null : await fetch(address);
      return response?.ok ? response.blob() : null;
    },
    give: (id: string) => ipcRenderer.invoke('fairuz:give-opened-file', id),
    settle: (ids: string[]) => ipcRenderer.invoke('fairuz:settle-opened-files', ids),
  } satisfies OpenedFilesShell,
  /** Asks where to save a backup. Null when they thought better of it. */
  chooseBackupPlace: (): Promise<string | null> => ipcRenderer.invoke('fairuz:choose-backup-place'),
  /** A picture of this page, which the next one can show until it is there itself. */
  look: {
    keep: () => ipcRenderer.invoke('fairuz:keep-look'),
    pass: passLook,
    /** This page is there: the picture of the last one can go. Null when it has none. */
    // Asked for at once: the page would have drawn something before a later answer.
    uncover: coverWith(() => ipcRenderer.sendSync('fairuz:take-look') as Look | null),
  },
  /** Not there when the data folder may have other things in it. */
  deletion: process.argv.includes(CAN_DELETE_ARGUMENT)
    ? {
        prepare: (): Promise<void> => ipcRenderer.invoke('fairuz:prepare-deletion'),
        deleteEverything: (): Promise<void> => ipcRenderer.invoke('fairuz:delete-everything'),
      }
    : undefined,
  openFolder: (subpath?: string) => ipcRenderer.invoke('fairuz:open-folder', subpath),
  setLanguage: (language: string) => ipcRenderer.invoke('fairuz:set-language', language),
  setTitleBarColors: (colors: { color: string; symbolColor: string }) =>
    ipcRenderer.invoke('fairuz:set-title-bar-colors', colors),
});
