/**
 * A file that the system asked Fairuz to open, as the window knows it. Where it is stays with the
 * shell, which reads and gives only the files it was handed itself.
 */
export interface OpenedFile {
  id: string;
  /** With its ending. */
  name: string;
  /** `application/pdf` for a PDF whatever its name ends in, since systems know it by its beginning too. */
  type: string;
  /** In milliseconds, as a dropped file has it. */
  lastModified: number;
  /** Why there is nothing to read: it is a folder, or it is not there. */
  problem: 'folder' | 'unreadable' | null;
}

/** What the shell does for the window with the files that it was handed. */
export interface OpenedFilesShell {
  /** Those that nothing was done with yet, the first one first. A page that is loaded again gets them too. */
  list: () => Promise<OpenedFile[]>;
  /** Calls back when there are more; returns a function that stops it. */
  onMore: (listener: () => void) => () => void;
  /** What is in one. Null when it cannot be read. */
  read: (id: string) => Promise<Blob | null>;
  /** Tells the server where one is, for one use, as `giveFile` does for a dropped file. */
  give: (id: string) => Promise<string | null>;
  /** They were opened or added, or the learner thought better of it. */
  settle: (ids: string[]) => Promise<void>;
}
