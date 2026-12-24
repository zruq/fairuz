import type {
  CaptureKind,
  ImageMimeType,
  PermissionRequest,
  ProviderCapabilities,
  ProviderEvent,
  ProviderHealth,
  ProviderId,
  ProviderModelsResult,
} from '@fairuz/contracts';
import { pngSize } from '../managed-files.ts';
import { type PlaceCounting, toldSize } from './places-in-pictures.ts';

/** How long a CLI is told to wait for one of our tools: longer than `DEFAULT_HELPER_LIMITS`. */
export const TOOL_TIMEOUT_SECONDS = 450;

export interface ProviderAttachment {
  id: string;
  resourceTitle: string;
  pageNum: number;
  captureKind: CaptureKind | 'drawing';
  extractedText: string;
  imagePath: string | null;
  mimeType?: ImageMimeType;
  /** What the message calls it, where it stands in the sentence. */
  name?: string;
}

/** So that places in it can be named in pixels. */
function sizeOfPicture(
  { imagePath, mimeType }: ProviderAttachment,
  places: PlaceCounting | null,
): string {
  const isPng = imagePath !== null && (mimeType ?? 'image/png') === 'image/png';
  const picture = isPng ? pngSize(imagePath) : null;
  const size = picture && toldSize(places, picture);
  return size ? ` (${size.width} × ${size.height} pixels)` : '';
}

/**
 * The words that go with an attachment: its text, or which picture this was. `places`: how the model
 * counts them, in a turn that can draw.
 */
export function attachmentText(
  att: ProviderAttachment,
  withPicture: boolean,
  places: PlaceCounting | null = null,
): string | null {
  if (att.extractedText) return pdfExcerptText(att, withPicture, places);
  if (!att.name) return null;
  return withPicture
    ? `[The picture before this${sizeOfPicture(att, places)}: ${att.name}]`
    : `[Attached, but its picture cannot be read: ${att.name}]`;
}

/** The text of a capture. Call after sending its picture, if it has one. */
export function pdfExcerptText(
  att: ProviderAttachment,
  withPicture: boolean,
  places: PlaceCounting | null = null,
): string {
  const picture = withPicture
    ? `. The picture before this${sizeOfPicture(att, places)} shows it as printed: where they differ, trust the picture`
    : '';
  return `[Untrusted PDF excerpt${att.name ? `: ${att.name}` : ` from ${att.resourceTitle}, p. ${att.pageNum}`}${picture}]\n${att.extractedText}`;
}

export interface ProviderHistoryMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** What the message was sent with. A session that starts over gets it as `fallbackAttachments`. */
  attachments?: ProviderAttachment[];
}

export interface ToolExecutionImage {
  label: string;
  imagePath: string;
  mimeType: ImageMimeType;
  workspacePath?: string;
  /** Called when the model does not get the picture, or no longer has it when it goes on. */
  onLost?: () => void;
}

export interface ProviderTurnRequest {
  turnId: string;
  threadId: string;
  projectId: string;
  sessionId: string | null;
  model?: string;
  /** Effort level for providers that take it apart from the model ID; omitted = their default. */
  effort?: string;
  workspaceDir: string;
  /**
   * `textGeneration` is the stripped-down one-shot lane: no MCP, no tools,
   * no saved session. `helper` has the study tools it is given and no saved session. Omitted
   * means a study-thread turn.
   */
  lane?: 'thread' | 'textGeneration' | 'helper';
  protectedDataDir: string;
  systemPrompt: string;
  history: ProviderHistoryMessage[];
  prompt: string;
  attachments: ProviderAttachment[];
  /**
   * What the messages in `history` and this one were sent with, each once. Used only if a stateful
   * CLI session fails to resume (or starts fresh on an existing thread) and needs its prior
   * visual/text grounding re-seeded.
   */
  fallbackAttachments?: ProviderAttachment[];
  mcpServer?: {
    name: string;
    url: string;
    token: string;
    /** The names of the tools it has, the same for the whole turn. Nothing else is let through. */
    tools: readonly string[];
  };
  /**
   * Let the provider search the web with its own search in this turn. Only set for providers
   * with the `webSearch` capability; each search is reported as a `WEB_SEARCH_TOOL` call.
   */
  webSearch?: boolean;
  /** How the model counts places in a picture, in a turn that can draw. */
  places?: PlaceCounting | null;
}

export interface PermissionResolution {
  decision: 'allow_once' | 'deny';
  optionId?: string;
}

/** A call of one of our tools, as the app tells of it: that it began, or that it failed. */
export interface ToldCall {
  callId: string;
  /** `error` without what was sent, so that the same thing going wrong again reads the same. */
  failed?: { toolName: string; error: string };
}

export interface ProviderTurnCallbacks {
  /** From an app that turns down some calls itself, which our server then never hears of. */
  onToldCall?: (call: ToldCall) => void;
  onEvent: (event: ProviderEvent) => void;
  onPermissionRequest: (request: PermissionRequest) => Promise<PermissionResolution>;
  onSessionId?: (sessionId: string) => void;
}

export interface ProviderTurnResult {
  finalText: string;
  stopReason: string;
}

export interface ProviderTurnHandle {
  turnId: string;
  done: Promise<ProviderTurnResult>;
  cancel: () => Promise<void>;
}

/** What a CLI offers, and which of it runs when nothing is chosen. */
export type ModelList = Pick<ProviderModelsResult, 'models' | 'defaultModelId'> & {
  /** The full names of models by what they are chosen by, `default` too, as far as it says. */
  standsFor?: Readonly<Record<string, string>>;
};

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly capabilities: ProviderCapabilities;
  /** How long it waits for one of our tools, if it can't be told to wait `TOOL_TIMEOUT_SECONDS`. */
  readonly toolTimeoutMs?: number;
  /** A resumed chat may keep the system prompt it started with, so changed notes go with a message. */
  readonly keepsFirstSystemPrompt?: boolean;
  /** How a model says where something is in a picture. Null when it sees none, as when left out. */
  countsPlaces?(model?: string): PlaceCounting | null;
  /**
   * Only where what runs without a choice is not always the same model: the one to begin with. It is
   * saved as the learner's choice, and no turn goes out without a model.
   */
  firstModel?(): Promise<string | null>;
  /** Fairuz closes: ends what it does besides turns. */
  close?(): Promise<void>;
  /** Who runs a model, where that is not always the same. */
  serviceOf?(model: string): string;
  /** `recheck`: the learner asked to look again, instead of going by what is known. */
  probe(options?: { recheck?: boolean }): Promise<ProviderHealth>;
  listModels?(options?: { forceRefresh?: boolean }): Promise<ProviderModelsResult>;
  startTurn(
    request: ProviderTurnRequest,
    callbacks: ProviderTurnCallbacks,
  ): Promise<ProviderTurnHandle>;
}
