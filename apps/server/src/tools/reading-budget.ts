import type { ReadingLimit, Resource } from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';

/**
 * How much of the learner's PDFs one model may hold at once, since its answers get worse as it
 * fills up. How much of a book is read has no limit: helpers read the rest, each with a count of its
 * own. Counted in tokens, since a page costs two to three times more on one model than on
 * another. Every way a page can go out counts: its text, its picture, a crop of it and the excerpts
 * a search returns.
 */
export interface ReadingLimits {
  tokensPerReply: number;
  tokensPerChat: number;
}

export const DEFAULT_READING_LIMITS: ReadingLimits = {
  tokensPerReply: 50_000,
  tokensPerChat: 100_000,
};

/** Whose tokenizer counts. `claude` has the most tokens per page, so it also stands for unknown. */
export type TokenFamily = 'claude' | 'openai' | 'gemini';

/** Characters per token, on the low side: maths, French and Arabic take more than English prose. */
const CHARS_PER_TOKEN: Record<TokenFamily, number> = { claude: 2, openai: 3, gemini: 3 };

export function textTokens(family: TokenFamily, chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN[family]);
}

const textChars = (family: TokenFamily, tokens: number): number =>
  Math.max(0, Math.floor(tokens * CHARS_PER_TOKEN[family]));

/** What a picture costs, by each vendor's own formula (as of 2026-12-22). */
export function imageTokens(family: TokenFamily, width: number, height: number): number {
  switch (family) {
    case 'openai':
      return Math.ceil(1.2 * Math.ceil(width / 32) * Math.ceil(height / 32));
    case 'gemini':
      return 1120;
    case 'claude':
      return Math.min(4784, Math.ceil(width / 28) * Math.ceil(height / 28));
  }
}

/** The family a turn's tokens are counted in, from the model's name or else its provider. */
export function tokenFamilyOf(provider: string, model?: string): TokenFamily {
  if (/claude/i.test(model ?? '')) return 'claude';
  if (/gemini/i.test(model ?? '')) return 'gemini';
  if (/\bgpt|\bopenai/i.test(model ?? '')) return 'openai';
  return provider === 'codex_cli' ? 'openai' : 'claude';
}

export interface ReadingScope {
  projectId: string;
  threadId?: string | null;
  turnId?: string | null;
  tokenFamily?: TokenFamily;
  /** The turns still in the chat. A reply that is being redone does not count towards the chat. */
  earlierTurnIds?: readonly string[];
}

const LIMIT_NOTES: Record<ReadingLimit, string> = {
  reply:
    'You have read as much yourself as one reply may; the learner can ask you to read on in their next message.',
  chat: 'You have read as much yourself as one chat may; in a new chat you can read more.',
};

/** Said to the tutor when a limit stops it, so that it tells the learner instead of guessing. */
export function limitNote(limit: ReadingLimit): string {
  return `${LIMIT_NOTES[limit]} Do not try more pages now. If the work needs them and you have read_with_helpers, let helpers read them. Otherwise go on with what you have read, say in a few words which part you did not read, and never write as if you had read it. search_pages still finds passages.`;
}

/** The same for what is in an item of a plugin: helpers can't read that. */
export const ITEM_LIMIT_NOTE =
  'You have taken in as much as one reply may. If you need more of it, tell the learner: you can look again in your next reply.';

/** Thrown when nothing at all could be read. */
export class ReadingLimitError extends Error {
  readonly limit: ReadingLimit;

  constructor(limit: ReadingLimit) {
    super(limitNote(limit));
    this.name = 'ReadingLimitError';
    this.limit = limit;
  }
}

/** What an ordinary textbook page holds, for reading that is not about one PDF yet. */
const ORDINARY_PAGE_CHARS = 2300;
/** An A4 page at the resolution several pages are rendered at. */
const PAGE_PICTURE = { width: 910, height: 1287 };

export class ReadingBudget {
  private readonly db: FairuzDatabase;
  /** What is in items of plugins: it counts for the reply that is being written, not for its chat. */
  private readonly inReplyOnly = new Map<string, number>();
  readonly limits: ReadingLimits;

  constructor(db: FairuzDatabase, limits: Partial<ReadingLimits> = {}) {
    this.db = db;
    this.limits = { ...DEFAULT_READING_LIMITS, ...limits };
  }

  /** Calls outside a chat (tests, a turn without a thread) are counted together. */
  private chatOf(scope: ReadingScope): string {
    return scope.threadId ?? scope.turnId ?? scope.projectId;
  }

  private tokensLeft(scope: ReadingScope): { reply: number; chat: number } {
    const inChat = scope.earlierTurnIds && new Set([...scope.earlierTurnIds, scope.turnId]);
    let reply = this.inReplyOnly.get(scope.turnId ?? '') ?? 0;
    let chat = 0;
    for (const { turnId, tokens } of this.db.listReadTokensByTurn(this.chatOf(scope))) {
      if (turnId === (scope.turnId ?? null)) reply += tokens;
      if (!inChat || inChat.has(turnId)) chat += tokens;
    }
    return {
      reply: scope.turnId ? this.limits.tokensPerReply - reply : this.limits.tokensPerReply,
      chat: this.limits.tokensPerChat - chat,
    };
  }

  /** The limit that keeps a page from being sent, or null. Of both, the one that lasts longer. */
  limitFor(scope: ReadingScope, tokens: number): ReadingLimit | null {
    const left = this.tokensLeft(scope);
    if (tokens > left.chat || left.chat <= 0) return 'chat';
    return tokens > left.reply || left.reply <= 0 ? 'reply' : null;
  }

  /**
   * Whether something of an item of a plugin still fits. The learner can work on one item over a
   * whole chat, and the tutor has to see it again in each reply. So pages of files count for the chat
   * and what is in items counts for the reply only: a chat that is used up does not keep it away.
   */
  fitsInReply(scope: ReadingScope, tokens: number): boolean {
    const { reply } = this.tokensLeft(scope);
    return tokens <= reply && reply > 0;
  }

  /** How much more text of items fits. */
  charsLeftInReply(scope: ReadingScope): number {
    return textChars(scope.tokenFamily ?? 'claude', this.tokensLeft(scope).reply);
  }

  /** How much text may still go out, and the limit that comes first. */
  charsLeft(scope: ReadingScope): { chars: number; limit: ReadingLimit } {
    const { reply, chat } = this.tokensLeft(scope);
    return {
      chars: textChars(scope.tokenFamily ?? 'claude', Math.min(reply, chat)),
      limit: chat <= reply ? 'chat' : 'reply',
    };
  }

  recordInReply({ turnId }: ReadingScope, tokens: number): void {
    if (turnId) this.inReplyOnly.set(turnId, (this.inReplyOnly.get(turnId) ?? 0) + tokens);
  }

  endReply(turnId: string): void {
    this.inReplyOnly.delete(turnId);
  }

  /** Counts a page that is about to be sent, unless a limit forbids it. Nothing awaits in between. */
  take(
    scope: ReadingScope,
    pdf: Resource,
    pageNum: number,
    tokens: number,
  ): { limit: ReadingLimit } | { limit: null; onLost: () => void } {
    const limit = this.limitFor(scope, tokens);
    if (limit) return { limit };
    return { limit, onLost: this.record(scope, { sha256: pdf.sha256, pageNum, tokens }) };
  }

  /**
   * Returns what to call when the page did not reach the model after all: it was not read then. Its
   * tokens stay counted, so that a picture that does not get through is not tried without end.
   */
  record(
    scope: ReadingScope,
    read: { sha256: string | null; pageNum: number | null; tokens: number },
  ): () => void {
    if (read.tokens <= 0) return () => {};
    const readId = this.db.addPageRead({
      ...read,
      threadId: this.chatOf(scope),
      turnId: scope.turnId ?? null,
    });
    return () => this.db.forgetReadPage(readId);
  }

  /** About how many more pages fit, the way the tutor plans its reading: in pages. */
  left(scope: ReadingScope, pdf?: Resource) {
    const family = scope.tokenFamily ?? 'claude';
    const { reply, chat } = this.tokensLeft(scope);
    const pageChars = (pdf && this.db.averagePageChars(pdf.id)) || ORDINARY_PAGE_CHARS;
    const perText = textTokens(family, Math.max(500, pageChars));
    const perPicture = imageTokens(family, PAGE_PICTURE.width, PAGE_PICTURE.height);
    const pages = (tokens: number, each: number) => Math.max(0, Math.floor(tokens / each));
    const inReply = Math.min(reply, chat);
    return {
      thisReply: { asText: pages(inReply, perText), asPictures: pages(inReply, perPicture) },
      thisChat: { asText: pages(chat, perText), asPictures: pages(chat, perPicture) },
    };
  }

  /** Sent with every chat turn, so the tutor picks its pages instead of trying them all. */
  pointer(scope: ReadingScope): string {
    const { thisReply, thisChat } = this.left(scope);
    return `[You can still read about ${thisReply.asText} PDF pages as text or ${thisReply.asPictures} as pictures yourself in this reply, ${thisChat.asText} or ${thisChat.asPictures} in this chat. Choose the pages that matter before you read. Helpers can read the rest, up to every page of every PDF (read_with_helpers).]`;
  }
}
