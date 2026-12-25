import {
  type Crop,
  type NotePage,
  type NotePlace,
  type PluginItem,
  type PluginToolCall,
  type RpcRequest,
  type Resource,
  RpcRequestSchema,
  type RpcServerEvent,
  type RuntimeBootstrap,
  serverMessage,
} from '@fairuz/contracts';
import { FairuzDatabase } from '../../../server/src/db.ts';

type Work = () => void;

/** What the learner writes in: a note, the note of a passage in a file, or an item of a plugin. */
export type Kind = 'note' | 'highlight' | 'item';

export interface Written {
  projectId: string;
  notePageId: string | null;
  highlight: { crop: Crop; resource: Resource } | null;
  item: PluginItem | null;
}

/** The words of a stored note, with a space after each paragraph. */
function textOfNote(content: string): string {
  const found: string[] = [];
  const look = (node: { type: string; text?: string; content?: unknown[] }) => {
    if (node.text) found.push(node.text);
    for (const child of node.content ?? []) look(child as typeof node);
    if (node.type === 'paragraph') found.push(' ');
  };
  look(JSON.parse(content));
  return found.join('').trim();
}

/**
 * The server's own database, for tests of the window that are about what gets saved, at the other
 * end of a WebSocket that can be slow, refuse things and break off. By the clock of the test.
 */
export class SlowServer {
  readonly db = new FairuzDatabase(':memory:');
  /** For how long it does something else before it gets to a request. */
  busyMs: () => number = () => 1;
  /** How long a message is on its way. */
  onTheWayMs: () => number = () => 2;
  refuses: (method: string) => boolean = () => false;
  /** Called with what it was asked, once that is done or refused, and how long that took. */
  onAnswer: (request: RpcRequest, isDone: boolean, tookMs: number) => void = () => undefined;
  /** What it was asked and can't answer: something is missing here then. */
  readonly unknown = new Set<string>();
  /** How many have run. One that ended is replaced by the next. */
  number = 1;
  isRunning = true;
  readonly #calls = new Map<string, string>();
  #called = 0;
  #connection: Connection | null = null;
  #page: object | null = null;
  #waiting: Work[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Something to write in, with nothing in it yet, in a project of its own. */
  makeNew(kind: Kind): Written {
    const { db } = this;
    const projectId = db.createProject({ name: 'Trials' } as never).id;
    const written: Written = { projectId, notePageId: null, highlight: null, item: null };
    if (kind === 'note') return { ...written, notePageId: db.createNotePage({ projectId }).id };
    if (kind === 'item') {
      const deck = { pluginId: 'flashcards', kind: 'deck', projectId, title: 'Verbs' };
      return { ...written, item: db.items.create(deck) };
    }
    const resource = db.insertResource({
      projectId,
      title: 'Book',
      role: 'primary',
      sha256: 'a'.repeat(64),
      filePath: '/book.pdf',
      captureProfile: 'text_first',
      pageCount: 3,
      toc: [],
    } as never);
    const crop = db.insertCrop({
      id: 'crop_1',
      projectId,
      resourceId: resource.id,
      threadId: null,
      pageNum: 1,
      spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, boxes: [] },
      dpi: 144,
      captureKind: 'text_highlight',
      imagePath: null,
      extractedText: 'A passage',
    } as never);
    return { ...written, highlight: { resource, crop } };
  }

  /** The only one, once there is one. */
  noteIn(projectId: string): NotePage | null {
    return this.db.listNotePages(projectId)[0] ?? null;
  }

  /** What is saved of it. */
  textOf({ projectId, item }: Written): string {
    if (item) {
      const saved = JSON.parse(this.db.items.saved(item.id).data ?? '{}') as { cards?: string[] };
      return (saved.cards ?? []).join(' ');
    }
    const note = this.noteIn(projectId);
    const detail = note && this.db.getNotePageDetail(note.id);
    if (!detail) return '';
    return detail.content === null ? detail.markdown : textOfNote(detail.content);
  }

  get bootstrap(): RuntimeBootstrap {
    return {
      wsUrl: `ws://127.0.0.1:${1_000 + this.number}/ws`,
      httpUrl: `http://127.0.0.1:${1_000 + this.number}`,
      sessionToken: 'a'.repeat(64),
      serverVersion: '0.1.0',
    };
  }

  /** Ends at once, with all it had not done yet. */
  kill(): void {
    this.isRunning = false;
    // Nobody waits for them any more.
    this.#calls.clear();
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#waiting = [];
    this.#connection?.breakOff();
    this.#connection = null;
  }

  startAgain(): void {
    this.number++;
    this.isRunning = true;
  }

  /** The page is gone, and with it what it had only just sent. What got here is still done. */
  leavePage(): void {
    this.#connection?.forget();
    this.#connection = null;
    this.#page = null;
  }

  get isIdle(): boolean {
    return this.#waiting.length === 0;
  }

  /** The `WebSocket` of a new page, for `vi.stubGlobal`. */
  openPage(): new (url: string) => Connection {
    const page = {};
    this.#page = page;
    const connect = (connection: Connection) => {
      if (!this.isRunning || this.#page !== page) return false;
      this.#connection = connection;
      this.#tell({ kind: 'server.ready', serverVersion: '0.1.0', fts5Available: true });
      return true;
    };
    const receive = (text: string) => this.#receive(text);
    const onTheWayMs = () => this.onTheWayMs();
    return class extends Connection {
      constructor() {
        super(connect, receive, onTheWayMs);
      }
    };
  }

  tellTutorAdded(notePageId: string, markdown: string, place?: NotePlace, turnId?: string): void {
    const input = { notePageId, threadId: null, turnId, caption: null, markdown, place };
    const addition = this.db.createNoteAddition(input);
    const notePage = this.db.getNotePage(notePageId)!;
    const { projectId } = notePage;
    this.#tell({ kind: 'notePage.addition_added', projectId, notePage, addition });
  }

  /** The tutor writes in the note of a passage that has none yet. */
  tellTutorMade(cropId: string, markdown: string): void {
    const { notePage } = this.db.ensureNotePageForCrop({ cropId, markdown, by: 'tutor' });
    if (markdown) {
      const written = { notePageId: notePage.id, threadId: null, caption: null, markdown };
      this.db.createNoteAddition({ ...written, madeNote: true });
    }
    this.#tell({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
  }

  /** The tutor uses a tool of a plugin, which runs in the window. */
  tellToolCalled(item: PluginItem, toolName: string, input: unknown): void {
    const callId = `ptc_${++this.#called}`;
    this.#calls.set(callId, item.id);
    const call: PluginToolCall = {
      callId,
      projectId: item.projectId!,
      toolName,
      replyId: 'reply',
      input,
      work: null,
    };
    this.#tell({ kind: 'pluginTool.called', call });
  }

  #tell(event: RpcServerEvent): void {
    this.#connection?.deliver(JSON.stringify({ type: 'event', event }));
  }

  #receive(text: string): void {
    const connection = this.#connection;
    const request = RpcRequestSchema.parse(JSON.parse(text));
    const at = performance.now();
    this.#waiting.push(() => {
      const { id, method } = request;
      let answer: object;
      try {
        if (this.refuses(method)) throw new Error('The disk is full.');
        answer = { type: 'response', id, ok: true, result: this.#do(request) };
      } catch (err) {
        const error = serverMessage('internal_error', {}, String(err));
        answer = { type: 'response', id, ok: false, error };
      }
      connection?.deliver(JSON.stringify(answer));
      this.onAnswer(request, 'result' in answer, performance.now() - at);
    });
    this.#next();
  }

  /** One after the other, in the order they came. */
  #next(): void {
    if (this.#timer !== undefined || this.#waiting.length === 0) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#waiting.shift()?.();
      this.#next();
    }, this.busyMs());
  }

  /** As in `server.ts`. */
  #do(request: RpcRequest): object {
    const { db } = this;
    const { method, params } = request;
    switch (method) {
      case 'health.ping':
        return {
          status: 'ok',
          serverVersion: '0.1.0',
          sqliteVersion: db.sqliteVersion,
          fts5Available: db.fts5Available,
          timestamp: new Date().toISOString(),
        };
      case 'notePages.list':
        return { notePages: db.listNotePages(params.projectId) };
      case 'notePages.get':
        return db.getNotePageDetail(params.notePageId)!;
      case 'notePages.create': {
        const notePage = db.createNotePage(params);
        this.#tell({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
        return { notePage };
      }
      case 'notePages.additions':
        return { additions: db.listNoteAdditionsToShow(params.notePageId) };
      case 'notePages.before':
        return { versions: db.listNotesBefore(params.notePageId) };
      case 'notePages.beforeText':
        return db.getNoteBefore(params.notePageId, params.id)!;
      case 'notePages.settleChanges':
        db.settleNoteChanges(params);
        return { notePageId: params.notePageId };
      case 'notePages.applyAdditions':
        return db.applyNoteAdditions(params)!;
      case 'notePages.update': {
        const { notePageId, ...patch } = params;
        const notePage = db.updateNotePage(notePageId, patch)!;
        const { projectId } = notePage;
        if (patch.title !== undefined) {
          this.#tell({ kind: 'notePage.saved', projectId, notePage });
        }
        return { notePage };
      }
      case 'notePages.ensureForCrop': {
        const outcome = db.ensureNotePageForCrop(params);
        const { notePage, created, waits: addition } = outcome;
        const { projectId } = notePage;
        if (created) this.#tell({ kind: 'notePage.saved', projectId, notePage });
        if (addition) {
          this.#tell({ kind: 'notePage.addition_added', projectId, notePage, addition });
        }
        return outcome;
      }
      case 'notePages.detach': {
        const notePage = db.detachNotePage(params.notePageId)!;
        this.#tell({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
        return { notePage };
      }
      case 'notePages.delete': {
        const { id: notePageId, projectId, anchor } = db.getNotePage(params.notePageId)!;
        db.deleteNotePage(notePageId);
        const cropId = anchor?.cropId ?? null;
        this.#tell({ kind: 'notePage.deleted', projectId, notePageId, cropId });
        return { notePageId };
      }
      case 'crops.delete': {
        const { id: cropId, projectId } = db.getCrop(params.cropId)!;
        const outcome = db.removeHighlight(cropId, { keepNote: params.keepNote });
        const { left, deletedNotePageId, detachedNotePageId } = outcome;
        if (deletedNotePageId) {
          const notePageId = deletedNotePageId;
          this.#tell({ kind: 'notePage.deleted', projectId, notePageId, cropId });
        } else if (detachedNotePageId) {
          const notePage = db.getNotePage(detachedNotePageId)!;
          this.#tell({ kind: 'notePage.saved', projectId, notePage });
        }
        return { cropId, left, deletedNotePageId, detachedNotePageId };
      }
      case 'marginNotes.list':
        return { notes: [] };
      case 'pluginItems.list':
        return { items: db.items.list(params.projectId) };
      case 'pluginItems.get':
        return { item: db.items.get(params.itemId), data: db.items.saved(params.itemId).data };
      case 'pluginItems.update': {
        const { itemId, ...patch } = params;
        return { item: db.items.update(itemId, patch)!.item };
      }
      case 'pluginTools.save': {
        const { target, content } = params;
        const itemId = this.#calls.get(params.callId);
        if (!itemId) throw new Error('Nobody waits for this any more, so it was not saved.');
        const { learner, before } = target.to === 'item' ? target : {};
        const reply = { turnId: `turn_${params.callId}` };
        const done = db.items.changeByTutor(itemId, { learner, content, reply, before });
        return 'later' in done ? done : { later: null, ...done };
      }
      case 'pluginTools.serve':
      case 'pluginTools.finish':
        return {};
      case 'resources.list':
        return { resources: db.listResources(params.projectId) };
      case 'crops.list':
        return { crops: db.listCrops({ ...params, kind: 'all' }) };
      case 'work.list':
        return { places: db.work.list() };
      case 'days.listFree':
        return { freeDays: [] };
      case 'providers.list':
        return { providers: [] };
      case 'settings.get':
        return { settings: db.getAppSettings() };
      default:
        this.unknown.add(method);
        throw new Error(`There is no ${method} here.`);
    }
  }
}

/** The page's end of it. */
class Connection extends EventTarget {
  static readonly OPEN = 1;
  readyState = 0;
  readonly #receive: (text: string) => void;
  readonly #onTheWayMs: () => number;
  /** What is on its way, in either direction. */
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  /** When the last one of those gets there: none overtakes another. */
  readonly #lastAt = { in: 0, out: 0 };

  constructor(
    connect: (connection: Connection) => boolean,
    receive: (text: string) => void,
    onTheWayMs: () => number,
  ) {
    super();
    this.#receive = receive;
    this.#onTheWayMs = onTheWayMs;
    this.#later('out', () => {
      if (!connect(this)) {
        this.dispatchEvent(new Event('error'));
        return;
      }
      this.readyState = Connection.OPEN;
      this.dispatchEvent(new Event('open'));
    });
  }

  send(text: string): void {
    if (this.readyState === Connection.OPEN) this.#later('out', () => this.#receive(text));
  }

  deliver(text: string): void {
    this.#later('in', () => this.dispatchEvent(new MessageEvent('message', { data: text })));
  }

  close(): void {
    this.forget();
  }

  breakOff(): void {
    this.forget();
    this.dispatchEvent(new Event('close'));
  }

  forget(): void {
    this.readyState = 3;
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
  }

  #later(way: 'in' | 'out', work: Work): void {
    const now = performance.now();
    this.#lastAt[way] = Math.max(this.#lastAt[way], now + this.#onTheWayMs());
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      work();
    }, this.#lastAt[way] - now);
    this.#timers.add(timer);
  }
}
