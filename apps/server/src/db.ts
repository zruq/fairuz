import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  aboutWithout,
  purposeWithout,
  startsWithout,
  type AcceptedSetup,
  type ActiveViewContext,
  dayOf,
  type SetupProposal,
  setupProposed,
  standingProposal,
  AnswerConfidenceSchema,
  type AppSettings,
  type AiChoice,
  AiChoiceSchema,
  AppSettingsSchema,
  type Artifact,
  ArtifactPayloadSchema,
  ArtifactSchema,
  answerTo,
  isAnswered,
  type AskedItem,
  type AssessmentItem,
  type AssessmentPayload,
  AssessmentPayloadSchema,
  type AssessmentRun,
  type AssessmentRunStatus,
  type Attempt,
  type AttemptGrading,
  AttemptGradingSchema,
  type CaptureKind,
  type CaptureProfile,
  chatTitleFromMessage,
  type CreateAttemptInput,
  type CreateProjectInput,
  type CreateThreadInput,
  type Crop,
  DEFAULT_NOTE_TITLE,
  type Drawing,
  type DrawingKind,
  type GuidedReading,
  GuidedReadingSchema,
  type MarginNote,
  MarginNoteSchema,
  type ErrorType,
  excerptAt,
  findSearchMatches,
  highlightNoteTitle,
  type ImageMimeType,
  isStandaloneNotePage,
  type MessageRole,
  type MessageStep,
  MessageStepSchema,
  type Mistake,
  type MistakePayload,
  MistakePayloadSchema,
  nextDefaultTitle,
  type NonThreadPrimitive,
  pageOfPlace,
  NOTE_PAGE_EXCERPT_MAX_CHARS,
  type NoteAddition,
  NoteAdditionMarkdownSchema,
  type NoteAdditionStatus,
  type NotePage,
  type NotePlace,
  type NoteSwap,
  NoteSwapSchema,
  type NoteBefore,
  type NoteBeforeText,
  serializeProseMirrorToMarkdown,
  type SettleNoteChangesInput,
  type PageSearchHit,
  parseSearchQuery,
  printedPageOf,
  type Project,
  type ProjectStart,
  ProjectStartSchema,
  type ProjectContents,
  type ProjectActivitySummary,
  type ProviderId,
  FavoriteModelSchema,
  PreferredEffortsSchema,
  ProviderIdSchema,
  type AnswerRef,
  AnswerRefSchema,
  type WorkRef,
  WorkRefSchema,
  type QuizRef,
  QuizRefSchema,
  type ReadLines,
  type PageText,
  type ReadPage,
  type ReadPagesState,
  type Resource,
  type ResourceContents,
  type ResourceKind,
  type RunAnswer,
  RunAnswerSchema,
  type SaveArtifactInput,
  SaveArtifactInputSchema,
  type ScriptDirection,
  searchWords,
  serializeNoteContentJsonToMarkdown,
  SpellingSchema,
  ThemePreferenceSchema,
  type Thread,
  type ThreadMessage,
  type ThreadScope,
  type TocEntry,
  TocEntrySchema,
  OnboardingSchema,
  type UnsearchablePages,
  UiLocalePreferenceSchema,
  type UpdateAppSettingsInput,
  type UpdateArtifactInput,
  type UpdateMistakeInput,
  type Spot,
  SpotSchema,
  type TextStart,
  TextStartSchema,
  isPluginOn,
  type PluginReport,
  PluginReportSchema,
  type PluginSwitches,
  PluginSwitchesSchema,
} from '@fairuz/contracts';
import { z } from 'zod';
import { DatabaseStartupError, inspectDatabaseFile } from './database-file.ts';
import { AskedQuestions, type AskedRef, readsTheSame } from './learning/asked-questions.ts';
import { Topics } from './learning/topics.ts';
import { packLines, unpackLines } from './page-reader/packed-lines.ts';
import { resolveStoredPath, toStoredPath } from './paths.ts';
import { PluginItemStore } from './plugin-items/item-store.ts';
import { PluginRows } from './plugins/plugin-rows.ts';
import { FreeDays } from './days/free-days.ts';
import { InkStore } from './ink-store.ts';
import { TutorDrawingStore } from './tutor-drawings/store.ts';
import { WorkPlaces } from './work/work-places.ts';
import { AnswerSketches } from './workflows/answer-sketches.ts';
import { APPLICATION_ID, FIRST_VERSION } from './schema/first-version.ts';
import { type Step, STEPS, versionWith } from './schema/steps.ts';
import { compareFit, type SearchFit, SearchIndex } from './search/search-index.ts';
import { PAGE_START_CHARS } from './page-reader/page-kinds.ts';
import { textOf } from './page-reader/seen-page.ts';
import { userError } from './user-error.ts';

const PAGES_INDEXED_AT_START = 300;
/** Enough for the tutor to tell whether a page is worth reading. */
const TOOL_EXCERPT_CHARS = 240;
/** Pages of a scan with less text than this may hold only the scanner's stamp. */
const STAMP_MAX_CHARS = 200;

function escapeLikePattern(raw: string): string {
  return raw.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface ProjectRow {
  id: string;
  name: string;
  purpose: string;
  tutor_note: string;
  starts_json: string;
  setup_reply_id: string | null;
  created_at: string;
  updated_at: string;
  last_opened_at: string | null;
}

interface ResourceRow {
  id: string;
  project_id: string;
  title: string;
  title_is_own: number;
  kind: ResourceKind;
  came_from: string | null;
  sha256: string;
  file_path: string;
  web_address: string | null;
  capture_profile: CaptureProfile;
  script_direction: ScriptDirection;
  is_scanned: number;
  page_count: number;
  toc_json: string;
  about_own: string | null;
  about_noted: string;
  last_page: number | null;
  last_viewed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface LastPdfRow extends Pick<
  ResourceRow,
  'id' | 'project_id' | 'title' | 'page_count' | 'last_page' | 'toc_json'
> {
  page_labels_json: string;
}

/**
 * Who made a crop, and what for. `learner`: a highlight of theirs. `asked`: a passage they only asked
 * about, which is no highlight; `taken_out`: the same, out of its message before it was sent,
 * until undo or a paste puts it back, or a highlight that was removed while a note shows a copy
 * of it. `tutor_look`: a part of a page the tutor looked at by
 * itself. It belongs to the chat but never waits in its composer, and is not on the page.
 * `tutor_mark`: what it marked when asked to; `removed_mark`: the same, taken off but still to
 * be put back. If the learner asked about it, that is what is left of it on the page.
 */
type CropSource = 'learner' | 'asked' | 'taken_out' | 'tutor_look' | 'tutor_mark' | 'removed_mark';

/** A passage the learner asked about that is neither highlighted nor marked. */
const IS_ONLY_ASKED =
  "(crops.source = 'asked' OR (crops.source = 'removed_mark' AND crops.thread_id IS NOT NULL))";
/** A note shows a copy of it, or does once what waits for it is put in or taken back. */
const IS_IN_A_NOTE = `(
  EXISTS (
    SELECT 1 FROM note_pages WHERE instr(content_json, crops.id) > 0 OR instr(markdown, crops.id) > 0
  ) OR EXISTS (
    SELECT 1 FROM note_additions
    WHERE instr(markdown, crops.id) > 0 OR instr(swap_json, crops.id) > 0
      OR instr(before_json, crops.id) > 0
  ))`;
const isOnlyAsked = ({ source, thread_id }: CropRow) =>
  source === 'asked' || (source === 'removed_mark' && thread_id !== null);

/** The questions of quizzes, and as they were asked: an answer outlives its quiz. Both can have pictures. */
const TEXTS_OF_QUESTIONS = `
  SELECT payload_json AS texts FROM artifacts WHERE primitive = 'assessment'
  UNION ALL SELECT item_json FROM asked_questions`;

/** The chat that a passage leads to: the first where it was asked about, else the first that has it. */
const CHAT_OF_CROP = `(
  SELECT tc.thread_id FROM thread_captures tc WHERE tc.crop_id = crops.id
  ORDER BY tc.queued = 1 OR EXISTS (
      SELECT 1 FROM messages m, json_each(m.capture_ids_json) j
      WHERE m.thread_id = tc.thread_id AND j.value = crops.id) DESC,
    tc.added_at, tc.rowid
  LIMIT 1)`;

interface CropRow {
  id: string;
  project_id: string;
  resource_id: string;
  thread_id: string | null;
  page_num: number;
  spot_json: string;
  dpi: number;
  capture_kind: CaptureKind;
  image_path: string | null;
  extracted_text: string;
  written: string | null;
  source: CropSource;
  margin_note_json: string | null;
  plugin_id: string | null;
  /** The turns of the replies that marked it, as JSON. Null for one that no reply takes back. */
  made_in: string | null;
  created_at: string;
}

/** What `margin_note_json` has. */
interface SavedNote {
  text: string;
  said?: string;
  /** The turn of the reply that says this. Without one, no reply takes it back. */
  by?: string;
  /** What was there before that. */
  before?: SavedNote;
}
const savedNote = (json: string) => JSON.parse(json) as SavedNote;

/** What is left of a note without what these turns said, however many replies have changed it since. */
function noteWithout(
  { before, ...note }: SavedNote,
  turnIds: ReadonlySet<string>,
): SavedNote | null {
  const under = before ? noteWithout(before, turnIds) : null;
  if (note.by && turnIds.has(note.by)) return under;
  return { ...note, ...(under ? { before: under } : {}) };
}

interface NotePageRow {
  id: string;
  project_id: string;
  title: string;
  crop_id: string | null;
  anchor_resource_id: string | null;
  anchor_page_num: number | null;
  excerpt: string | null;
  created_at: string;
  updated_at: string;
}

/** How long a change of the tutor in a note can be undone. */
const NOTE_CHANGES_KEPT_DAYS = 7;

interface NoteAdditionRow {
  id: string;
  note_page_id: string;
  project_id: string;
  thread_id: string | null;
  turn_id: string | null;
  message_id: string | null;
  caption: string | null;
  markdown: string;
  replaces: string | null;
  or_at_end: number;
  swap_json: string | null;
  before_json: string | null;
  status: NoteAdditionStatus;
  error: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface ThreadRow {
  id: string;
  project_id: string;
  scope: ThreadScope;
  title: string;
  resource_id: string | null;
  page_num: number | null;
  pinned: number;
  provider_session_id: string | null;
  provider_id: ProviderId | null;
  ai_json: string | null;
  capture_count: number;
  message_count: number;
  parent_thread_id: string | null;
  parent_message_id: string | null;
  quote: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  thread_id: string;
  role: MessageRole;
  content: string;
  capture_ids_json: string;
  pictures_json: string;
  drawing_ids_json: string;
  artifact_ids_json: string;
  steps_json: string;
  quiz_ref_json: string | null;
  answer_ref_json: string | null;
  work_ref_json: string | null;
  reports_json: string;
  skill_id: string | null;
  cited_resource_id: string | null;
  turn_id: string | null;
  stop_reason: string | null;
  created_at: string;
}

interface ArtifactRow {
  id: string;
  project_id: string;
  primitive: NonThreadPrimitive;
  title: string;
  pinned: number;
  skill_id: string | null;
  payload_json: string;
  created_at: string;
  updated_at: string;
}

interface AttemptRow {
  id: string;
  project_id: string;
  artifact_id: string;
  item_id: string;
  question_id: string;
  response_text: string;
  is_correct: number | null;
  error_type: ErrorType | null;
  score: number | null;
  feedback: string;
  created_at: string;
  run_id: string;
  confidence: string | null;
  hints_used: number | null;
  asked_tutor: number | null;
  said_unknown: number;
  seconds: number | null;
  grading_json: string | null;
}

interface AssessmentRunRow {
  id: string;
  project_id: string;
  artifact_id: string;
  status: AssessmentRunStatus;
  item_ids_json: string | null;
  answers_json: string;
  asked_json: string;
  elapsed_seconds: number;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
}

const askedAs = ({ id, questionId }: AskedItem): AskedRef => ({ itemId: id, questionId });

/** Answers go by the id of their question, so a second question with the same one gets its own. */
function withOwnItemIds(quiz: AssessmentPayload): AssessmentPayload {
  const taken = new Set(quiz.items.map((item) => item.id));
  const seen = new Set<string>();
  const items = quiz.items.map((item) => {
    let { id } = item;
    for (let n = 2; seen.has(id) || (id !== item.id && taken.has(id)); n++) id = `${item.id}-${n}`;
    seen.add(id);
    return id === item.id ? item : { ...item, id };
  });
  return { ...quiz, items };
}

function parseJsonOrNull(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** Keeps the answers that still parse, so one bad entry never loses the rest of a sitting. */
function parseRunAnswers(raw: string): Record<string, RunAnswer> {
  const parsed = parseJsonOrNull(raw);
  const out: Record<string, RunAnswer> = {};
  if (!parsed || typeof parsed !== 'object') return out;
  for (const [itemId, value] of Object.entries(parsed as Record<string, unknown>)) {
    const answer = RunAnswerSchema.safeParse(value);
    if (answer.success) out[itemId] = answer.data;
  }
  return out;
}

function mapAssessmentRunRow(row: AssessmentRunRow, items: AskedItem[]): AssessmentRun {
  const itemIds = parseJsonOrNull(row.item_ids_json);
  return {
    id: row.id,
    projectId: row.project_id,
    artifactId: row.artifact_id,
    status: row.status === 'submitted' ? 'submitted' : 'in_progress',
    itemIds:
      Array.isArray(itemIds) && itemIds.every((v) => typeof v === 'string') && itemIds.length > 0
        ? itemIds
        : null,
    items,
    answers: parseRunAnswers(row.answers_json),
    elapsedSeconds: Math.max(0, Math.floor(Number(row.elapsed_seconds) || 0)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    submittedAt: row.submitted_at ?? null,
  };
}

export interface CreateMistakeInput {
  projectId: string;
  threadId?: string | null;
  errorType: Mistake['errorType'];
  topic: string;
  contents: Pick<MistakePayload, 'points' | 'toDo'>;
}

interface MistakeRow {
  id: string;
  project_id: string;
  artifact_id: string;
  thread_id: string | null;
  error_type: Mistake['errorType'];
  topic: string;
  topic_id: string | null;
  resolved: number;
  resolved_at: string | null;
  resolved_by: Mistake['resolvedBy'];
  times_reopened: number;
  created_at: string;
  updated_at: string;
}

interface DrawingRow {
  id: string;
  project_id: string;
  kind: DrawingKind;
  mime_type: ImageMimeType;
  image_path: string;
  width: number | null;
  height: number | null;
  created_at: string;
}

const StringArraySchema = z.array(z.string());
const ReportsSchema = z.array(PluginReportSchema);
const TocArraySchema = z.array(TocEntrySchema);

function parsePayloadForPrimitive(primitive: NonThreadPrimitive, raw: unknown): unknown {
  switch (primitive) {
    case 'assessment':
      return AssessmentPayloadSchema.parse(raw);
    case 'mistake':
      return MistakePayloadSchema.parse(raw);
  }
}

function mapArtifactRow(row: ArtifactRow): Artifact {
  const rawPayload: unknown = JSON.parse(row.payload_json);
  const validatedPayload = parsePayloadForPrimitive(row.primitive, rawPayload);
  return ArtifactSchema.parse({
    id: row.id,
    projectId: row.project_id,
    primitive: row.primitive,
    title: row.title,
    pinned: Number(row.pinned) === 1,
    skillId: row.skill_id ?? null,
    payload: validatedPayload,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function mapAttemptRow(row: AttemptRow): Attempt {
  return {
    id: row.id,
    projectId: row.project_id,
    artifactId: row.artifact_id,
    itemId: row.item_id,
    questionId: row.question_id,
    responseText: row.response_text ?? '',
    isCorrect: row.is_correct === null ? null : Number(row.is_correct) === 1,
    errorType: row.error_type ?? null,
    score: row.score === null ? null : Number(row.score),
    feedback: row.feedback ?? '',
    createdAt: row.created_at,
    runId: row.run_id,
    confidence: AnswerConfidenceSchema.safeParse(row.confidence).data ?? null,
    hintsUsed: Math.max(0, Math.floor(Number(row.hints_used) || 0)),
    askedTutor: Number(row.asked_tutor) === 1,
    saidUnknown: Number(row.said_unknown) === 1,
    seconds: row.seconds === null ? null : Number(row.seconds),
    grading: AttemptGradingSchema.safeParse(parseJsonOrNull(row.grading_json)).data ?? null,
  };
}

function mapMistakeRow(row: MistakeRow): Mistake {
  return {
    id: row.id,
    projectId: row.project_id,
    artifactId: row.artifact_id,
    threadId: row.thread_id,
    errorType: row.error_type,
    topic: row.topic,
    resolved: Number(row.resolved) === 1,
    resolvedAt: row.resolved_at,
    resolvedBy: row.resolved_by,
    timesReopened: Number(row.times_reopened),
    lastQuiz: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDrawingRow(row: DrawingRow, dataDir: string): Drawing {
  return {
    id: row.id,
    projectId: row.project_id,
    kind: row.kind,
    mimeType: row.mime_type,
    imagePath: resolveStoredPath(dataDir, row.image_path),
    width: row.width === null ? null : Number(row.width),
    height: row.height === null ? null : Number(row.height),
    createdAt: row.created_at,
  };
}

function parseToc(json: string): TocEntry[] {
  try {
    const parsed = TocArraySchema.safeParse(JSON.parse(json || '[]'));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** The entry a page is under: the closest one before it, as not every PDF lists them in order. */
export function tocEntryAt(toc: readonly TocEntry[], page: number): TocEntry | null {
  return toc.reduce<TocEntry | null>(
    (closest, entry) =>
      entry.pageNum <= page && entry.pageNum >= (closest?.pageNum ?? 0) ? entry : closest,
    null,
  );
}

/** How long one page was open on one day. */
export interface PageOnDay {
  resourceId: string;
  day: string;
  pageNum: number;
  seconds: number;
}

/** How long a page was open, over all days. */
interface PageTime {
  pageNum: number;
  seconds: number;
  days: number;
  lastOpened: string;
}

const PROJECT_COLUMNS =
  'id, name, purpose, tutor_note, starts_json, setup_reply_id, created_at, updated_at, last_opened_at';

const ProjectStartsSchema = z.array(ProjectStartSchema);

function parseStarts(json: string): ProjectStart[] {
  try {
    return ProjectStartsSchema.safeParse(JSON.parse(json)).data ?? [];
  } catch {
    return [];
  }
}

function parsePageLabels(json: string): string[] {
  return StringArraySchema.safeParse(parseJsonOrNull(json)).data ?? [];
}

function mapResourceRow(row: ResourceRow, dataDir: string): Resource {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    titleIsOwn: row.title_is_own === 1,
    kind: row.kind,
    cameFrom: row.came_from,
    sha256: row.sha256,
    filePath: resolveStoredPath(dataDir, row.file_path),
    webAddress: row.web_address ?? null,
    captureProfile: row.capture_profile,
    scriptDirection: row.script_direction ?? 'unknown',
    isScanned: Number(row.is_scanned ?? 0) === 1,
    pageCount: Number(row.page_count),
    toc: parseToc(row.toc_json),
    aboutOwn: row.about_own,
    aboutNoted: row.about_noted,
    lastPage: row.last_page ? Number(row.last_page) : null,
    lastViewedAt: row.last_viewed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toLastPdf(row: LastPdfRow): ProjectActivitySummary['lastPdf'] {
  const page = row.last_page ? Number(row.last_page) : null;
  return {
    id: row.id,
    title: row.title,
    pageCount: Number(row.page_count),
    page,
    printedPage: page ? printedPageOf(parsePageLabels(row.page_labels_json), page) : null,
    section: page ? (tocEntryAt(parseToc(row.toc_json), page)?.title ?? null) : null,
  };
}

function mapCropRow(row: CropRow, dataDir: string): Crop {
  const onlyAsked = isOnlyAsked(row);
  const byTutor = row.source === 'tutor_mark' || (row.source === 'removed_mark' && !onlyAsked);
  return {
    id: row.id,
    projectId: row.project_id,
    resourceId: row.resource_id,
    threadId: row.thread_id ?? null,
    pageNum: Number(row.page_num),
    spot: SpotSchema.parse(JSON.parse(row.spot_json)),
    dpi: Number(row.dpi),
    captureKind: row.capture_kind ?? 'crop',
    imagePath: row.image_path ? resolveStoredPath(dataDir, row.image_path) : null,
    extractedText: row.extracted_text ?? '',
    written: row.written,
    byTutor,
    onlyAsked,
    // The tutor's note goes with its mark: one that became the learner's has theirs.
    marginNote:
      row.margin_note_json && byTutor
        ? MarginNoteSchema.parse({
            ...(JSON.parse(row.margin_note_json) as object),
            pluginId: row.plugin_id,
          })
        : null,
    createdAt: row.created_at,
  };
}

/** Null for one that cannot be read, which must not keep the project's others from being shown. */
const readGuided = (row: { reading_json: string }): GuidedReading | null =>
  GuidedReadingSchema.safeParse(JSON.parse(row.reading_json)).data ?? null;

function mapNotePageRow(row: NotePageRow): NotePage {
  const anchor =
    row.crop_id && row.anchor_resource_id && row.anchor_page_num !== null
      ? {
          cropId: row.crop_id,
          resourceId: row.anchor_resource_id,
          pageNum: Number(row.anchor_page_num),
        }
      : null;
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    anchor,
    excerpt: row.excerpt ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapNoteAdditionRow(row: NoteAdditionRow): NoteAddition {
  return {
    id: row.id,
    notePageId: row.note_page_id,
    projectId: row.project_id,
    threadId: row.thread_id,
    caption: row.caption,
    markdown: row.markdown,
    place: row.replaces === null ? null : { replaces: row.replaces, orAtEnd: row.or_at_end === 1 },
    // Without the whole note from before, which is asked for when it is needed (`getNoteBefore`).
    swap: row.swap_json === null ? null : NoteSwapSchema.parse(JSON.parse(row.swap_json)),
    turnId: row.turn_id,
    messageId: row.message_id,
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

function parseStoredProviderId(value: string | null | undefined): ProviderId | null {
  if (!value) return null;
  const parsed = ProviderIdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function mapThreadRow(row: ThreadRow): Thread {
  return {
    id: row.id,
    projectId: row.project_id,
    scope: row.scope,
    title: row.title,
    resourceId: row.resource_id ?? null,
    pageNum: row.page_num === null ? null : Number(row.page_num),
    pinned: Number(row.pinned) === 1,
    providerSessionId: row.provider_session_id ?? null,
    providerId: parseStoredProviderId(row.provider_id),
    // One of a provider that is gone is as good as none.
    ai: AiChoiceSchema.safeParse(parseJsonOrNull(row.ai_json ?? '')).data ?? null,
    captureCount: Number(row.capture_count ?? 0),
    messageCount: Number(row.message_count ?? 0),
    parentThreadId: row.parent_thread_id ?? null,
    parentMessageId: row.parent_message_id ?? null,
    quote: row.quote ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Which picture it was is told by its name alone: where it is on disk is nobody else's business. */
function picturesOf(json: string): ThreadMessage['pictures'] {
  const paths = JSON.parse(json) as Record<string, string | null>;
  return Object.fromEntries(
    Object.entries(paths).map(([cropId, path]) => [cropId, path && basename(path)]),
  );
}

function mapMessageRow(row: MessageRow): ThreadMessage {
  let captureIds: string[] = [];
  try {
    const parsed = StringArraySchema.safeParse(JSON.parse(row.capture_ids_json || '[]'));
    if (parsed.success) captureIds = parsed.data;
  } catch {
    captureIds = [];
  }
  let drawingIds: string[] = [];
  try {
    const parsed = StringArraySchema.safeParse(JSON.parse(row.drawing_ids_json || '[]'));
    if (parsed.success) drawingIds = parsed.data;
  } catch {
    drawingIds = [];
  }
  let artifactIds: string[] = [];
  try {
    const parsed = StringArraySchema.safeParse(JSON.parse(row.artifact_ids_json || '[]'));
    if (parsed.success) artifactIds = parsed.data;
  } catch {
    artifactIds = [];
  }
  let steps: MessageStep[] = [];
  try {
    const parsed = z.array(MessageStepSchema).safeParse(JSON.parse(row.steps_json || '[]'));
    if (parsed.success) steps = parsed.data;
  } catch {
    steps = [];
  }
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    captureIds,
    pictures: picturesOf(row.pictures_json),
    drawingIds,
    artifactIds,
    steps,
    turnId: row.turn_id ?? null,
    stopReason: row.stop_reason ?? null,
    createdAt: row.created_at,
    quizRef: QuizRefSchema.safeParse(parseJsonOrNull(row.quiz_ref_json)).data ?? null,
    answerRef: AnswerRefSchema.safeParse(parseJsonOrNull(row.answer_ref_json)).data ?? null,
    workRef: WorkRefSchema.safeParse(parseJsonOrNull(row.work_ref_json)).data ?? null,
    reports: ReportsSchema.safeParse(parseJsonOrNull(row.reports_json)).data ?? [],
    skillId: row.skill_id || null,
    citedResourceId: row.cited_resource_id ?? null,
  };
}

/** Merges a saved answer with what only the server sets on it (see `saveAssessmentRunAnswers`). */
function keepServerOwned(current: RunAnswer | undefined, incoming: RunAnswer): RunAnswer {
  if (!current) return { ...incoming, writtenCheck: null };
  const askedTutor = current.askedTutor || incoming.askedTutor;
  const check = current.writtenCheck;
  if (check && check.status !== 'failed') {
    // Locked while checking and once checked: the answer stays the one the tutor saw.
    return {
      ...incoming,
      response: current.response,
      checked: true,
      writtenCheck: check,
      askedTutor,
    };
  }
  return { ...incoming, writtenCheck: check, askedTutor };
}

/** What was open, without the text that was selected in it. */
function viewJson(view: ActiveViewContext | undefined): string | null {
  return view ? JSON.stringify({ ...view, selection: undefined }) : null;
}

/**
 * Where the database names files of the library, each path relative to the data folder. All of them
 * are in a backup, and one is only erased once none of these names it.
 */
export const MANAGED_FILES = [
  ['resources', 'file_path'],
  ['resources', 'original_path'],
  ['resources', 'text_path'],
  ['crops', 'image_path'],
  ['sent_pictures', 'image_path'],
  ['drawings', 'image_path'],
] as const;

export type ProjectSetup = Pick<Project, 'purpose' | 'tutorNote' | 'starts' | 'setupReplyId'>;

/** Files that are pages to begin with; the others have a text of their own. */
const IS_READ_FROM_PICTURES = "kind IN ('pdf', 'images', 'slides', 'word')";
/** What the learner reads next is read from its picture before anything else. */
const PAGES_AHEAD = 4;
/** A page can fail because the computer was busy, or because it is made to. */
const TRIES_FOR_A_PAGE = 2;

/** What is left on disk of something deleted. */
export interface UnusedFiles {
  paths: string[];
  /** PDFs no project has anymore, by what is in them: pictures of their pages go too. */
  pdfs: string[];
}

/** For saved work that has to be known by its id before it is saved. */
export const newArtifactId = () => `art_${randomUUID().replaceAll('-', '').slice(0, 12)}`;

export class FairuzDatabase {
  static readonly SCHEMA_VERSION = versionWith(STEPS);

  readonly db: DatabaseSync;
  /** What it brings a database to: `SCHEMA_VERSION`, unless a test has steps of its own. */
  readonly schemaVersion: number;
  private readonly steps: readonly Step[];
  private readonly dataDir: string;
  readonly sqliteVersion: string;
  readonly fts5Available: boolean;
  /** PDFs whose remaining pages could not be read when last tried. */
  readonly unreadablePdfs = new Set<string>();
  readonly search: SearchIndex;
  readonly ink: InkStore;
  readonly tutorDrawings: TutorDrawingStore;
  readonly freeDays: FreeDays;
  readonly sketches: AnswerSketches;
  readonly work: WorkPlaces;
  /** Where the pages of texts begin, for those asked about: they never change. */
  private readonly pageStarts = new Map<string, TextStart[]>();
  /** What plugins save. */
  readonly items = new PluginItemStore(this);
  /** What is known of the plugins from outside. */
  readonly plugins = new PluginRows(this);
  /** Which of those run now. `AddedPlugins` says so. */
  addedSwitches: () => PluginSwitches = () => ({});
  readonly topics: Topics;
  readonly questions: AskedQuestions;

  /**
   * The app opens its database with `openDatabase`, which defers the upgrade so that it can make a
   * backup first. Only tests give `steps`.
   */
  constructor(
    dbPath: string,
    options: { dataDir?: string; deferUpgrade?: boolean; steps?: readonly Step[] } = {},
  ) {
    this.steps = options.steps ?? STEPS;
    this.schemaVersion = versionWith(this.steps);
    this.dataDir = resolve(options.dataDir ?? dirname(dbPath));
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
      // Before anything below writes: a database that is refused must stay exactly as it was.
      inspectDatabaseFile(dbPath, this.dataDir, this.schemaVersion);
    }
    // The default in Electron's Node. Older ones allow more, so tests would miss what fails there.
    this.db = new DatabaseSync(dbPath, { defensive: true });
    this.topics = new Topics(this.db);
    this.questions = new AskedQuestions(this.db, this.topics);
    this.freeDays = new FreeDays(this.db);
    this.sketches = new AnswerSketches(this.db);
    this.work = new WorkPlaces(this.db);
    try {
      this.applyPragmas(dbPath);
      this.sqliteVersion = this.readSqliteVersion();
      this.fts5Available = this.detectFts5();
      this.search = new SearchIndex(this.db, this.fts5Available);
      this.ink = new InkStore(this.db, (write) => this.transaction(write));
      this.tutorDrawings = new TutorDrawingStore(this.db);
      if (!options.deferUpgrade) {
        if (this.beginUpgrade()) this.finishUpgrade();
        this.startSearch();
      }
    } catch (err) {
      this.db.close();
      throw err;
    }
  }

  private applyPragmas(dbPath: string): void {
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    // What is deleted is gone, and not only out of sight: a copy of this file can go anywhere.
    this.db.exec('PRAGMA secure_delete = ON;');
    // Only has an effect before the first table, and writes to the file every time.
    const pages = this.db.prepare('PRAGMA page_count').get() as { page_count: number };
    if (pages.page_count === 0) this.db.exec('PRAGMA auto_vacuum = INCREMENTAL;');
    this.db.exec('PRAGMA journal_size_limit = 134217728;');
    // No `ANALYZE` or `PRAGMA optimize`: with what SQLite then knows of the tables, lookups through
    // the view `topic_names` are far slower. Where a join has to begin somewhere, `CROSS JOIN` says so.
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
  }

  private readSqliteVersion(): string {
    const row = this.db.prepare('SELECT sqlite_version() AS version').get() as
      | { version?: string }
      | undefined;
    return row?.version ?? 'unknown';
  }

  private detectFts5(): boolean {
    try {
      const rows = this.db.prepare('PRAGMA compile_options').all() as Array<
        Record<string, unknown>
      >;
      const hasFlag = rows.some((row) => Object.values(row).includes('ENABLE_FTS5'));
      if (!hasFlag) {
        return false;
      }
      // In the temporary schema, so checking never writes to the learner's file.
      this.db.exec(
        "CREATE VIRTUAL TABLE temp._fts5_probe USING fts5(content, tokenize='unicode61');",
      );
      this.db.exec('DROP TABLE temp._fts5_probe;');
      return true;
    } catch {
      return false;
    }
  }

  /** Runs `write` all or nothing. Inside another transaction it is part of that one. */
  transaction<T>(write: () => T): T {
    if (this.db.isTransaction) return write();
    this.db.exec('BEGIN');
    try {
      const result = write();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private readUserVersion(): number {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version?: number };
    return Number(row.user_version ?? 0);
  }

  /**
   * Takes the write lock an upgrade holds from before its backup to its end, so that the backup has
   * everything and a second launch waits. False when the database is already at `schemaVersion`.
   */
  beginUpgrade(): boolean {
    if (this.readUserVersion() >= this.schemaVersion) return false;
    // SQLite ignores this pragma inside a transaction, so it has to come first. With foreign keys
    // on, rebuilding a table would delete the rows of other tables that point to it.
    this.db.exec('PRAGMA foreign_keys = OFF;');
    try {
      this.db.exec('BEGIN IMMEDIATE;');
      // Read again: another launch may have finished the upgrade while this one waited.
      const version = this.readUserVersion();
      if (version > this.schemaVersion) throw new DatabaseStartupError('too_new');
      if (version < this.schemaVersion) return true;
    } catch (err) {
      this.cancelUpgrade();
      throw err;
    }
    this.cancelUpgrade();
    return false;
  }

  cancelUpgrade(): void {
    // SQLite has already rolled back after some errors, such as a full disk.
    if (this.db.isTransaction) this.db.exec('ROLLBACK;');
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  /** Brings the database to `schemaVersion`: all of it happens, or nothing. */
  finishUpgrade(): void {
    try {
      const alreadyMissing = this.findMissingRows();
      const version = this.readUserVersion();
      if (version === 0) {
        this.db.exec(FIRST_VERSION);
        this.db.exec(`PRAGMA application_id = ${APPLICATION_ID};`);
      }
      for (const step of this.steps.slice(Math.max(0, version - 1))) step(this.db);

      // A row that was missing before the upgrade is no reason to keep the learner out of the rest.
      const lost = [...this.findMissingRows()].filter(([row]) => !alreadyMissing.has(row));
      if (lost.length > 0) {
        const links = new Set(lost.map(([, link]) => link));
        throw new Error(`Broken references after the upgrade: ${[...links].join(', ')}`);
      }
      this.search.createTables();
      this.db.exec(`PRAGMA user_version = ${this.schemaVersion};`);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.cancelUpgrade();
      throw err;
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  /** Rows that others point to but that are not there, each with one link that shows it. */
  private findMissingRows(): Map<string, string> {
    const broken = this.db.prepare('PRAGMA foreign_key_check').all() as Array<{
      table: string;
      rowid: number;
      parent: string;
      fkid: number;
    }>;
    const missing = new Map<string, string>();
    for (const { table, rowid, parent, fkid } of broken) {
      const key = this.db
        .prepare('SELECT "from" AS name FROM pragma_foreign_key_list(?) WHERE id = ?')
        .get(table, fkid) as { name: string };
      const child = this.db
        .prepare(`SELECT "${key.name}" AS value FROM "${table}" WHERE rowid = ?`)
        .get(rowid) as { value: string };
      missing.set(`${parent} ${child.value}`, `${table} -> ${parent}`);
    }
    return missing;
  }

  /**
   * Makes the texts searchable. It writes, so it comes after the upgrade; and it calls for a
   * sound index, which `openDatabase` sees to.
   */
  startSearch(): void {
    this.search.start();
    // Enough for most projects; `LibraryService` does the rest while the app runs.
    this.search.indexPages(PAGES_INDEXED_AT_START);
  }

  // --- Projects ---

  private toProjects(rows: readonly ProjectRow[]): Project[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(', ');

    const mistakes = this.db
      .prepare(
        `SELECT project_id, COUNT(*) AS cnt FROM mistakes WHERE project_id IN (${placeholders}) AND resolved = 0 GROUP BY project_id`,
      )
      .all(...ids) as Array<{ project_id: string; cnt: number }>;
    const openMistakes = new Map(mistakes.map((r) => [r.project_id, Number(r.cnt)]));

    // Picked by id first: sorting whole rows would carry every table of contents along.
    const pdfs = this.db
      .prepare(
        `SELECT id, project_id, title, page_count, last_page, toc_json, page_labels_json
         FROM resources WHERE id IN (
           SELECT id FROM (
             SELECT id, ROW_NUMBER() OVER (
               PARTITION BY project_id
               ORDER BY last_viewed_at IS NULL, last_viewed_at DESC, created_at, rowid
             ) AS place
             FROM resources WHERE project_id IN (${placeholders})
           ) WHERE place = 1
         )`,
      )
      .all(...ids) as unknown as LastPdfRow[];
    const lastPdfs = new Map(pdfs.map((r) => [r.project_id, toLastPdf(r)]));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      purpose: row.purpose,
      tutorNote: row.tutor_note,
      starts: this.startsLeft(row.id, parseStarts(row.starts_json)),
      setupReplyId: row.setup_reply_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      activity: {
        openMistakeCount: openMistakes.get(row.id) ?? 0,
        lastPdf: lastPdfs.get(row.id) ?? null,
        lastOpenedAt: row.last_opened_at,
      },
    }));
  }

  /** What the tutor suggested to do next that the learner has not asked for in a chat yet. */
  startsLeft(projectId: string, starts: ProjectStart[]): ProjectStart[] {
    if (starts.length === 0) return starts;
    const said = this.db.prepare(
      `SELECT 1 FROM messages m JOIN threads t ON t.id = m.thread_id
       WHERE t.project_id = ? AND m.role = 'user' AND m.content = ? LIMIT 1`,
    );
    return starts.filter(({ message }) => !said.get(projectId, message));
  }

  /** Every project by name only, without what `listProjects` reads for each. */
  listProjectNames(): Array<Pick<Project, 'id' | 'name' | 'createdAt'>> {
    return this.db
      .prepare('SELECT id, name, created_at AS createdAt FROM projects')
      .all() as unknown as Array<Pick<Project, 'id' | 'name' | 'createdAt'>>;
  }

  listProjects(): Project[] {
    const rows = this.db
      .prepare(
        `SELECT ${PROJECT_COLUMNS}
         FROM projects
         ORDER BY COALESCE(last_opened_at, updated_at) DESC, created_at DESC`,
      )
      .all() as unknown as ProjectRow[];
    return this.toProjects(rows);
  }

  createProject(input: CreateProjectInput): Project {
    const now = new Date().toISOString();
    const row: ProjectRow = {
      id: `proj_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      name: input.name,
      purpose: input.purpose ?? '',
      tutor_note: '',
      starts_json: '[]',
      setup_reply_id: null,
      created_at: now,
      updated_at: now,
      last_opened_at: null,
    };
    this.db
      .prepare(
        'INSERT INTO projects (id, name, purpose, created_at, updated_at, last_opened_at) VALUES (?, ?, ?, ?, ?, NULL)',
      )
      .run(row.id, row.name, row.purpose, row.created_at, row.updated_at);
    return this.toProjects([row])[0]!;
  }

  getProject(projectId: string): Project | null {
    const row = this.db
      .prepare(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE id = ?`)
      .get(projectId) as unknown as ProjectRow | undefined;
    return row ? this.toProjects([row])[0]! : null;
  }

  markProjectOpened(projectId: string): Project | null {
    const existing = this.db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId) as
      | { id: string }
      | undefined;
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE projects SET last_opened_at = ? WHERE id = ?').run(now, projectId);
    return this.getProject(projectId);
  }

  /** Cheaper than `getProject` for asking whether it is still there. */
  hasProject(projectId: string): boolean {
    return this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) !== undefined;
  }

  /** Its place in the list stays: that follows when it was opened. */
  updateProject(
    projectId: string,
    { name, purpose, tutorNote }: { name?: string; purpose?: string; tutorNote?: string },
  ): Project | null {
    this.db
      .prepare(
        `UPDATE projects SET name = COALESCE(?, name), purpose = COALESCE(?, purpose),
           tutor_note = COALESCE(?, tutor_note) WHERE id = ?`,
      )
      .run(name ?? null, purpose ?? null, tutorNote ?? null, projectId);
    return this.getProject(projectId);
  }

  /**
   * What the tutor goes by in every chat of a project: what it is for and how to work in it, each
   * empty when that is not known, what it suggested to do next, and the reply that set it up.
   */
  projectSetup(projectId: string): ProjectSetup {
    const row = this.db
      .prepare('SELECT purpose, tutor_note, starts_json, setup_reply_id FROM projects WHERE id = ?')
      .get(projectId) as
      | Pick<ProjectRow, 'purpose' | 'tutor_note' | 'starts_json' | 'setup_reply_id'>
      | undefined;
    return {
      purpose: row?.purpose ?? '',
      tutorNote: row?.tutor_note ?? '',
      starts: row ? parseStarts(row.starts_json) : [],
      setupReplyId: row?.setup_reply_id ?? null,
    };
  }

  /**
   * New things to do next, in place of those that nobody asked for yet. The others stay, though not on
   * offer: the chat that began with one still goes by what was promised.
   */
  replaceStarts(projectId: string, starts: readonly ProjectStart[]): void {
    const { starts: before } = this.projectSetup(projectId);
    const left = this.startsLeft(projectId, before);
    const isNew = ({ message }: ProjectStart) => starts.some((s) => s.message === message);
    const said = before.filter((start) => !left.includes(start) && !isNew(start));
    this.setStarts(projectId, [...starts, ...said]);
  }

  /** All of them, also those that were asked for. */
  setStarts(projectId: string, starts: readonly ProjectStart[]): void {
    this.db
      .prepare('UPDATE projects SET starts_json = ? WHERE id = ?')
      .run(JSON.stringify(starts), projectId);
  }

  /**
   * Saves the setup the learner accepted, as they changed it. Gives the files whose title changed
   * too. Only the proposal that still waits in a chat of this project can be accepted, and only once:
   * a second time would undo what the learner wrote since.
   */
  acceptSetup(setup: AcceptedSetup): { project: Project; renamed: Resource[]; threadId: string } {
    const { projectId, replyId, name, purpose, tutorNote, fileTitles, starts } = setup;
    return this.transaction(() => {
      const project = this.getProject(projectId);
      if (!project) throw userError('project_not_found', {}, `Project not found: ${projectId}`);
      const { threadId } = (this.db
        .prepare(
          `SELECT m.thread_id AS threadId FROM messages m JOIN threads t ON t.id = m.thread_id
           WHERE m.id = ? AND t.project_id = ?`,
        )
        .get(replyId, projectId) ?? {}) as { threadId?: string };
      const messages = threadId ? this.listMessages(threadId) : [];
      const reply = messages.find((m) => m.id === replyId);
      const proposal = reply?.role === 'assistant' ? setupProposed(reply.steps) : null;
      if (!threadId || !proposal) {
        throw userError('message_not_found', {}, `No setup proposed in this project: ${replyId}`);
      }
      const isStanding = standingProposal(messages, project.setupReplyId)?.reply.id === replyId;
      if (!isStanding || project.setupReplyId === replyId) {
        throw userError('setup_outdated', {}, `Setup can no longer be accepted: ${replyId}`);
      }
      this.updateProject(projectId, { name, purpose, tutorNote });
      this.db
        .prepare('UPDATE projects SET starts_json = ?, setup_reply_id = ? WHERE id = ?')
        .run(JSON.stringify(starts), replyId, projectId);
      const titlesIn = (some: SetupProposal['fileTitles']) =>
        new Map(some.map((each) => [each.resourceId, each.title]));
      const [proposed, accepted] = [titlesIn(proposal.fileTitles), titlesIn(fileTitles)];
      const renamed = [...new Set([...proposed.keys(), ...accepted.keys()])].flatMap((id) => {
        const file = this.getResource(id);
        // It can have been removed since it was proposed, or named by the learner.
        if (file?.projectId !== projectId || file.titleIsOwn) return [];
        const title = accepted.get(id) ?? file.title;
        // Theirs as well when they put back the one it had in place of what was proposed.
        const isChosen = title !== file.title || (proposed.get(id) ?? title) !== title;
        return isChosen ? (this.renameResource(id, title) ?? []) : [];
      });
      return { project: this.getProject(projectId)!, renamed, threadId };
    });
  }

  projectContents(projectId: string): ProjectContents | null {
    if (!this.hasProject(projectId)) return null;
    // As the sidebar counts them: neither sketches inside notes nor side chats never written in.
    const row = this.db
      .prepare(
        `SELECT
           (SELECT count(*) FROM resources WHERE project_id = p.id) AS files,
           (SELECT count(*) FROM threads t WHERE t.project_id = p.id AND (
              t.parent_message_id IS NULL
              OR EXISTS (SELECT 1 FROM messages WHERE thread_id = t.id))) AS chats,
           (SELECT count(*) FROM note_pages WHERE project_id = p.id AND crop_id IS NULL) AS notes,
           (SELECT count(*) FROM note_pages
              WHERE project_id = p.id AND crop_id IS NOT NULL) AS comments,
           (SELECT count(*) FROM crops
              WHERE project_id = p.id AND source = 'learner') AS highlights,
           (SELECT count(DISTINCT i.resource_id || ':' || i.page_num) FROM ink_strokes i
              JOIN resources r ON r.id = i.resource_id WHERE r.project_id = p.id) AS drawnPages,
           (SELECT count(*) FROM artifacts WHERE project_id = p.id) AS savedItems
         FROM projects p WHERE p.id = ?`,
      )
      .get(projectId) as unknown as Omit<ProjectContents, 'pluginItems'>;
    return { ...row, pluginItems: this.items.counts(projectId) };
  }

  /** Deletes a project with everything in it. Null when it is not there. */
  deleteProject(projectId: string): UnusedFiles | null {
    return this.deleteWithFiles('project_id', projectId, () => {
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
    });
  }

  /**
   * Runs a deletion and says which files nothing uses anymore. Files are named after what is in
   * them, so another project, or another file of this one, can have the same.
   */
  private deleteWithFiles(
    column: 'project_id' | 'resource_id',
    id: string,
    remove: () => void,
  ): UnusedFiles | null {
    return this.transaction(() => {
      const resources = this.db
        .prepare(
          `SELECT sha256, file_path, original_path, text_path FROM resources
           WHERE ${column === 'project_id' ? 'project_id' : 'id'} = ?`,
        )
        .all(id) as Array<{
        sha256: string;
        file_path: string;
        original_path: string | null;
        text_path: string | null;
      }>;
      const pictures = this.picturesOfPassages(column, id);
      const drawings =
        column === 'project_id'
          ? (this.db
              .prepare('SELECT image_path FROM drawings WHERE project_id = ?')
              .all(id) as Array<{ image_path: string }>)
          : [];
      if (column === 'project_id' ? !this.hasProject(id) : resources.length === 0) return null;

      remove();

      const paths = new Set([
        ...resources.map((r) => r.file_path),
        ...resources.flatMap((r) => [r.original_path ?? [], r.text_path ?? []].flat()),
        ...pictures,
        ...drawings.map((r) => r.image_path),
      ]);
      const hasPdf = this.db.prepare('SELECT 1 FROM resources WHERE sha256 = ?');
      return {
        paths: [...paths]
          .map((path) => resolveStoredPath(this.dataDir, path))
          .filter((path) => !this.isFileUsed(path)),
        pdfs: [...new Set(resources.map((r) => r.sha256))].filter((sha256) => !hasPdf.get(sha256)),
      };
    });
  }

  /** As they are stored: those that passages have now, and those that messages were sent with. */
  private picturesOfPassages(column: 'project_id' | 'resource_id' | 'id', id: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT image_path FROM crops WHERE ${column} = ?1 AND image_path IS NOT NULL
         UNION SELECT s.image_path FROM sent_pictures s JOIN crops c ON c.id = s.crop_id
           WHERE c.${column} = ?1 AND s.image_path IS NOT NULL`,
      )
      .all(id) as Array<{ image_path: string }>;
    return rows.map((row) => row.image_path);
  }

  /** Every file that something names. */
  usedFiles(): Set<string> {
    const used = new Set<string>();
    for (const [table, column] of MANAGED_FILES) {
      const rows = this.db
        .prepare(`SELECT DISTINCT ${column} AS path FROM ${table} WHERE ${column} IS NOT NULL`)
        .all() as Array<{ path: string }>;
      for (const { path } of rows) used.add(resolveStoredPath(this.dataDir, path));
    }
    return used;
  }

  /** What is in the files of all projects, by its SHA-256. */
  fileHashes(): string[] {
    const rows = this.db.prepare('SELECT DISTINCT sha256 FROM resources').all();
    return (rows as Array<{ sha256: string }>).map(({ sha256 }) => sha256);
  }

  /** All that a file has, whoever made them and whatever became of them. */
  cropIdsOf(resourceId: string): string[] {
    const rows = this.db.prepare('SELECT id FROM crops WHERE resource_id = ?').all(resourceId);
    return (rows as Array<{ id: string }>).map(({ id }) => id);
  }

  /** Whether anything still names this file. */
  isFileUsed(filePath: string): boolean {
    const path = toStoredPath(this.dataDir, filePath);
    return MANAGED_FILES.some(([table, column]) =>
      this.db.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`).get(path),
    );
  }

  // --- Resources ---

  /** By the learner, or accepted by them. Its place in the list stays. */
  renameResource(resourceId: string, title: string): Resource | null {
    this.db
      .prepare('UPDATE resources SET title = ?, title_is_own = 1 WHERE id = ?')
      .run(title, resourceId);
    return this.getResource(resourceId);
  }

  /**
   * The files that the tutor has not heard of in any chat, the first one that came in first. `gone`
   * are messages about to be asked again or dropped: what they told of counts as not told.
   */
  filesToTell(projectId: string, gone: readonly string[] = []): Resource[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM resources WHERE project_id = ?
           AND (told_in IS NULL OR told_in IN (SELECT value FROM json_each(?)))
         ORDER BY created_at, rowid`,
      )
      .all(projectId, JSON.stringify(gone)) as unknown as ResourceRow[];
    return rows.map((row) => mapResourceRow(row, this.dataDir));
  }

  /** The tutor heard of these with this message. */
  toldOfFiles(resourceIds: Iterable<string>, messageId: string): void {
    const tell = this.db.prepare(
      'UPDATE resources SET told_in = ? WHERE id = ? AND told_in IS NULL',
    );
    for (const id of resourceIds) tell.run(messageId, id);
  }

  /** What the learner leaves about a file is all there is then, and theirs from now on. */
  setAboutFile(resourceId: string, about: string): Resource | null {
    this.db
      .prepare("UPDATE resources SET about_own = ?, about_noted = '' WHERE id = ?")
      .run(about, resourceId);
    return this.getResource(resourceId);
  }

  /** What the tutor notes about a file. What the learner left there stays beside it. */
  noteAboutFile(resourceId: string, noted: string): void {
    this.db.prepare('UPDATE resources SET about_noted = ? WHERE id = ?').run(noted, resourceId);
  }

  resourceContents(resourceId: string): ResourceContents | null {
    if (!this.getResource(resourceId)) return null;
    const row = this.db
      .prepare(
        `SELECT count(*) AS highlights, count(n.id) AS comments,
           (SELECT count(DISTINCT page_num) FROM ink_strokes WHERE resource_id = ?) AS drawnPages
         FROM crops c LEFT JOIN note_pages n ON n.crop_id = c.id
         WHERE c.resource_id = ? AND c.source = 'learner'`,
      )
      .get(resourceId, resourceId) as unknown as ResourceContents;
    return { ...row };
  }

  /** Deletes a file with its highlights and their notes. Chats about it stay. */
  deleteResource(resourceId: string): UnusedFiles | null {
    return this.deleteWithFiles('resource_id', resourceId, () =>
      this.deleteResourceRow(resourceId),
    );
  }

  private deleteResourceRow(resourceId: string): void {
    const notes = this.db
      .prepare(
        `SELECT n.id FROM note_pages n JOIN crops c ON c.id = n.crop_id WHERE c.resource_id = ?`,
      )
      .all(resourceId) as Array<{ id: string }>;
    for (const { id } of notes) this.deleteNotePageRow(id);
    // Without their file, a page number would be taken for one of whatever file is open.
    this.db
      .prepare("UPDATE threads SET scope = 'project', page_num = NULL WHERE resource_id = ?")
      .run(resourceId);
    this.db
      .prepare('UPDATE asked_questions SET page_num = NULL WHERE resource_id = ?')
      .run(resourceId);
    this.db.prepare('DELETE FROM resources WHERE id = ?').run(resourceId);
  }

  insertResource(input: {
    projectId: string;
    title: string;
    titleIsOwn?: boolean;
    kind?: ResourceKind;
    cameFrom?: string | null;
    sha256: string;
    filePath: string;
    /** The file the PDF was made from, for one that was not a PDF. */
    originalPath?: string | null;
    /** The text of a file that has its own, as it was read, and where its pages begin. */
    text?: { path: string; pageStarts: readonly TextStart[] };
    /** Where it was on the web. */
    webAddress?: string | null;
    captureProfile: CaptureProfile;
    scriptDirection?: ScriptDirection;
    isScanned?: boolean;
    pageCount: number;
    toc: TocEntry[];
  }): Resource {
    const now = new Date().toISOString();
    const id = `res_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO resources (
          id, project_id, title, title_is_own, kind, came_from, sha256, file_path, original_path,
          text_path, page_starts_json, web_address, capture_profile, script_direction, is_scanned,
          page_count, toc_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.title,
        input.titleIsOwn ? 1 : 0,
        input.kind ?? 'pdf',
        input.cameFrom ?? null,
        input.sha256,
        toStoredPath(this.dataDir, input.filePath),
        input.originalPath ? toStoredPath(this.dataDir, input.originalPath) : null,
        input.text ? toStoredPath(this.dataDir, input.text.path) : null,
        input.text ? JSON.stringify(input.text.pageStarts) : null,
        input.webAddress ?? null,
        input.captureProfile,
        input.scriptDirection ?? 'unknown',
        input.isScanned ? 1 : 0,
        input.pageCount,
        JSON.stringify(input.toc),
        now,
        now,
      );
    const created = this.getResource(id);
    if (!created) throw new Error('Failed to load inserted resource');
    return created;
  }

  /** The page a capture ends on. In a text, one can run on over several. */
  lastPageOf({ resourceId, pageNum, spot }: Pick<Crop, 'resourceId' | 'pageNum' | 'spot'>): number {
    if (spot.in === 'page' || spot.picture !== undefined) return pageNum;
    let starts = this.pageStarts.get(resourceId);
    if (!starts) {
      starts = this.getSavedText(resourceId)?.pageStarts ?? [];
      this.pageStarts.set(resourceId, starts);
    }
    const last = { part: spot.part, at: Math.max(spot.start, spot.end - 1) };
    return Math.max(pageNum, pageOfPlace(starts, last));
  }

  /** Null for a file without a text of its own. */
  getSavedText(
    resourceId: string,
  ): { textPath: string; pageStarts: Array<Required<TextStart>> } | null {
    const row = this.db
      .prepare('SELECT text_path AS path, page_starts_json AS starts FROM resources WHERE id = ?')
      .get(resourceId) as { path: string | null; starts: string | null } | undefined;
    if (!row?.path || !row.starts) return null;
    return {
      textPath: resolveStoredPath(this.dataDir, row.path),
      pageStarts: z.array(TextStartSchema.required()).parse(JSON.parse(row.starts)),
    };
  }

  getResource(resourceId: string): Resource | null {
    const row = this.db.prepare('SELECT * FROM resources WHERE id = ?').get(resourceId) as
      | ResourceRow
      | undefined;
    return row ? mapResourceRow(row, this.dataDir) : null;
  }

  listResources(projectId: string): Resource[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM resources WHERE project_id = ? ORDER BY updated_at DESC, created_at DESC',
      )
      .all(projectId) as unknown as ResourceRow[];
    return rows.map((row) => mapResourceRow(row, this.dataDir));
  }

  /** By the SHA-256 of the file. A PDF made of another kind of file is known by that one, too. */
  resourcesMadeFrom(sha256: string): Resource[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM resources WHERE sha256 = ?1 OR original_path LIKE '%' || ?1 || '.%' ORDER BY created_at DESC",
      )
      .all(sha256) as unknown as ResourceRow[];
    return rows.map((row) => mapResourceRow(row, this.dataDir));
  }

  /** The tutor found that the text of a file is not enough. Its place in the list stays. */
  giveAsPictures(resourceId: string): Resource | null {
    this.db
      .prepare("UPDATE resources SET capture_profile = 'vision_first' WHERE id = ?")
      .run(resourceId);
    return this.getResource(resourceId);
  }

  /** Printed page numbers (see `page-labels.ts`): none where the pages are only counted. */
  getPageLabels(resourceId: string): string[] {
    const row = this.db
      .prepare('SELECT page_labels_json FROM resources WHERE id = ?')
      .get(resourceId) as { page_labels_json: string } | undefined;
    return row ? parsePageLabels(row.page_labels_json) : [];
  }

  savePageLabels(resourceId: string, labels: readonly string[]): void {
    this.db
      .prepare('UPDATE resources SET page_labels_json = ? WHERE id = ?')
      .run(JSON.stringify(labels), resourceId);
  }

  /**
   * Keeps the page the reader shows. `updated_at` stays as it is: it orders the PDF list, which
   * must not move while the learner turns pages.
   */
  recordResourceView(resourceId: string, pageNum: number): boolean {
    const result = this.db
      .prepare('UPDATE resources SET last_page = ?, last_viewed_at = ? WHERE id = ?')
      .run(pageNum, new Date().toISOString(), resourceId);
    return Number(result.changes) > 0;
  }

  /** Adds to the time the learner spent with a page today, on this computer's calendar. */
  recordReading(resourceId: string, pageNum: number, seconds: number): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO reading_time (resource_id, page_num, day, seconds)
         SELECT id, ?, ?, ? FROM resources WHERE id = ?
         ON CONFLICT DO UPDATE SET seconds = seconds + excluded.seconds`,
      )
      .run(pageNum, dayOf(new Date()), seconds, resourceId);
    return Number(result.changes) > 0;
  }

  /** The pages of a file that were open, in its order. */
  readingTime(resourceId: string): PageTime[] {
    return this.db
      .prepare(
        `SELECT page_num AS pageNum, SUM(seconds) AS seconds, COUNT(*) AS days, MAX(day) AS lastOpened
         FROM reading_time WHERE resource_id = ? GROUP BY page_num ORDER BY page_num`,
      )
      .all(resourceId) as unknown as PageTime[];
  }

  /** Every page of a project's files that was open, by file, day and page. */
  readingDays(projectId: string): PageOnDay[] {
    return this.db
      .prepare(
        `SELECT t.resource_id AS resourceId, t.day, t.page_num AS pageNum, t.seconds
         FROM reading_time t INNER JOIN resources r ON r.id = t.resource_id
         WHERE r.project_id = ? ORDER BY t.resource_id, t.day, t.page_num`,
      )
      .all(projectId) as unknown as PageOnDay[];
  }

  // --- Crops & Visual Anchors ---

  insertCrop(input: {
    id: string;
    projectId: string;
    resourceId: string;
    threadId: string | null;
    pageNum: number;
    spot: Spot;
    dpi: number;
    captureKind: CaptureKind;
    imagePath: string | null;
    extractedText: string;
    written?: string | null;
    /** By default a highlight of the learner's, or for a chat, what they ask about in it. */
    source?: CropSource;
    /** The plugin whose items have a note there. */
    pluginId?: string;
    /** The turn of the reply that marks it, which others can have done as well. */
    madeIn?: string | null;
    /** Whether its picture goes along in that chat; by default, if it has one. */
    picture?: boolean;
  }): Crop {
    const now = new Date().toISOString();
    const source = input.source ?? (input.threadId ? 'asked' : 'learner');
    this.db
      .prepare(
        `INSERT INTO crops (
          id, project_id, resource_id, thread_id, page_num, spot_json, dpi,
          capture_kind, image_path, extracted_text, written, source, plugin_id, made_in, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          made_in = CASE
            WHEN crops.source != 'tutor_mark' THEN excluded.made_in
            WHEN excluded.made_in IS NULL THEN NULL
            ELSE json_insert(crops.made_in, '$[#]', json_extract(excluded.made_in, '$[0]')) END,
          source = CASE
            WHEN excluded.source = 'learner' THEN 'learner'
            WHEN crops.source IN ('removed_mark', 'taken_out') THEN excluded.source
            WHEN crops.source = 'tutor_look' AND excluded.source = 'asked' THEN 'asked'
            WHEN crops.source = 'asked' AND excluded.source = 'tutor_mark' THEN 'tutor_mark'
            ELSE crops.source END,
          created_at = CASE
            WHEN crops.source IN ('removed_mark', 'taken_out') THEN excluded.created_at
            ELSE crops.created_at END,
          image_path = COALESCE(excluded.image_path, crops.image_path),
          extracted_text = CASE WHEN length(excluded.extracted_text) > 0 THEN excluded.extracted_text ELSE crops.extracted_text END,
          thread_id = COALESCE(crops.thread_id, excluded.thread_id)`,
      )
      .run(
        input.id,
        input.projectId,
        input.resourceId,
        input.threadId,
        input.pageNum,
        JSON.stringify(input.spot),
        input.dpi,
        input.captureKind,
        input.imagePath && toStoredPath(this.dataDir, input.imagePath),
        input.extractedText,
        input.written ?? null,
        source,
        input.pluginId ?? null,
        input.madeIn ? JSON.stringify([input.madeIn]) : null,
        now,
      );

    if (input.threadId) {
      this.attachCropToThread(input.id, input.threadId, {
        queued: source === 'asked',
        picture: input.picture,
      });
    }

    const saved = this.getCrop(input.id);
    if (!saved) throw new Error('Failed to load saved crop');
    return saved;
  }

  getCrop(cropId: string): Crop | null {
    const row = this.db.prepare('SELECT * FROM crops WHERE id = ?').get(cropId) as
      | CropRow
      | undefined;
    return row ? mapCropRow(row, this.dataDir) : null;
  }

  /**
   * All captures of a chat, or what a project's files have on their pages: the learner's highlights,
   * the tutor's marks, or all of it, with what was only asked about.
   */
  listCrops(filter: {
    projectId: string;
    resourceId?: string;
    threadId?: string;
    pageNum?: number;
    kind?: 'highlights' | 'marks' | 'all';
  }): Crop[] {
    if (filter.threadId) {
      const rows = this.db
        .prepare(
          `SELECT c.*, tc.picture
           FROM crops c
           INNER JOIN thread_captures tc ON tc.crop_id = c.id
           WHERE tc.thread_id = ?
           ORDER BY tc.added_at ASC, c.created_at ASC`,
        )
        .all(filter.threadId) as unknown as Array<CropRow & { picture: number }>;
      return rows.map((row) =>
        row.picture === 1
          ? mapCropRow(row, this.dataDir)
          : { ...mapCropRow(row, this.dataDir), imagePath: null },
      );
    }

    const sources = {
      highlights: "source = 'learner'",
      marks: "source = 'tutor_mark'",
      all: `(source IN ('learner', 'tutor_mark') OR ${IS_ONLY_ASKED})`,
    };
    const clauses = ['project_id = ?', sources[filter.kind ?? 'highlights']];
    const params: Array<string | number> = [filter.projectId];
    if (filter.resourceId) {
      clauses.push('resource_id = ?');
      params.push(filter.resourceId);
    }
    if (filter.pageNum !== undefined) {
      clauses.push('page_num = ?');
      params.push(filter.pageNum);
    }

    const rows = this.db
      .prepare(`SELECT * FROM crops WHERE ${clauses.join(' AND ')} ORDER BY created_at ASC`)
      .all(...params) as unknown as CropRow[];
    return rows.map((row) => mapCropRow(row, this.dataDir));
  }

  /**
   * Takes marks of the tutor off, puts them back, or makes them the learner's highlights, as it
   * does with what was only asked about. Highlights among them stay as they are. Returns those
   * that changed.
   */
  changeMarks(cropIds: readonly string[], to: 'removed' | 'mark' | 'highlight'): Crop[] {
    const source = {
      removed: 'removed_mark',
      mark: 'tutor_mark',
      highlight: 'learner',
    } satisfies Record<typeof to, CropSource>;
    const from =
      to === 'highlight'
        ? "'tutor_mark', 'removed_mark', 'asked', 'taken_out'"
        : "'tutor_mark', 'removed_mark'";
    const change = this.db.prepare(
      `UPDATE crops SET source = ? WHERE id = ? AND source IN (${from}) AND source != ?`,
    );
    return this.transaction(() =>
      cropIds.flatMap((id) => {
        const { changes } = change.run(source[to], id, source[to]);
        return Number(changes) > 0 ? (this.getCrop(id) ?? []) : [];
      }),
    );
  }

  /** What the tutor says about a mark of its own. One that became the learner's keeps to itself. */
  setMarginNote(
    cropId: string,
    { text, said }: Omit<MarginNote, 'pluginId'>,
    /** `by`: the turn of the reply that says it. `isNew`: nothing was there, or it was taken off. */
    { by = null, isNew = false }: { by?: string | null; isNew?: boolean } = {},
  ): Crop | null {
    const row = this.db
      .prepare("SELECT margin_note_json FROM crops WHERE id = ? AND source = 'tutor_mark'")
      .get(cropId) as Pick<CropRow, 'margin_note_json'> | undefined;
    const was = !isNew && row?.margin_note_json ? savedNote(row.margin_note_json) : null;
    const note: SavedNote =
      by && was?.by !== by
        ? { text, said, by, ...(was ? { before: was } : {}) }
        : { ...was, text, said };
    this.db
      .prepare("UPDATE crops SET margin_note_json = ? WHERE id = ? AND source = 'tutor_mark'")
      .run(JSON.stringify(note), cropId);
    return this.getCrop(cropId);
  }

  // --- Reading together ---

  getGuidedReading(threadId: string): GuidedReading | null {
    const row = this.db
      .prepare('SELECT reading_json FROM guided_readings WHERE thread_id = ?')
      .get(threadId) as { reading_json: string } | undefined;
    return row ? readGuided(row) : null;
  }

  listGuidedReadings(projectId: string): GuidedReading[] {
    const rows = this.db
      .prepare('SELECT reading_json FROM guided_readings WHERE project_id = ?')
      .all(projectId) as Array<{ reading_json: string }>;
    return rows.flatMap((row) => readGuided(row) ?? []);
  }

  saveGuidedReading(reading: GuidedReading): void {
    const { threadId, projectId, resourceId } = reading;
    this.db
      .prepare(
        `INSERT INTO guided_readings (thread_id, project_id, resource_id, reading_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(thread_id) DO UPDATE SET
           resource_id = excluded.resource_id, reading_json = excluded.reading_json`,
      )
      .run(threadId, projectId, resourceId, JSON.stringify(reading));
  }

  /** Those of `cropIds` that a file has on its pages. */
  listShownCrops(cropIds: readonly string[]): Crop[] {
    const rows = this.db
      .prepare(
        `SELECT crops.* FROM json_each(?) wanted INNER JOIN crops ON crops.id = wanted.value
         WHERE crops.source IN ('learner', 'tutor_mark') OR ${IS_ONLY_ASKED}`,
      )
      .all(JSON.stringify(cropIds)) as unknown as CropRow[];
    return rows.map((row) => mapCropRow(row, this.dataDir));
  }

  /**
   * Marks taken off, passages taken out of a message and those whose chats are gone, for good, also
   * what the tutor looked at in such a chat. Only when the app starts: until then they can be put
   * back. One that a chat is about stays: what was asked about it would lose its passage. So does one
   * that a note shows a copy of.
   */
  forgetRemovedCrops(): void {
    this.db.exec(`
      DELETE FROM crops
      WHERE source IN ('removed_mark', 'taken_out', 'tutor_look')
        AND id NOT IN (SELECT crop_id FROM thread_captures)
        AND id NOT IN (SELECT crop_id FROM note_pages WHERE crop_id IS NOT NULL)
        AND id NOT IN (SELECT value FROM messages, json_each(capture_ids_json))
        AND NOT ${IS_IN_A_NOTE}
    `);
  }

  /** How many the learner made in each file that has any, and how many passages they asked about. */
  countHighlights(projectId: string): Map<string, { highlights: number; askedAbout: number }> {
    const rows = this.db
      .prepare(
        `SELECT resource_id AS id, sum(source = 'learner') AS highlights,
                sum(${IS_ONLY_ASKED}) AS askedAbout
         FROM crops WHERE project_id = ? AND (source = 'learner' OR ${IS_ONLY_ASKED})
         GROUP BY resource_id`,
      )
      .all(projectId) as Array<{ id: string; highlights: number; askedAbout: number }>;
    return new Map(rows.map(({ id, ...counts }) => [id, counts]));
  }

  /**
   * Links a crop to a chat. `queued` (the default) puts it in the chat's composer to go out with
   * the next message; the next sent message clears it (`unqueueCaptures`). `picture`: whether its
   * picture goes along (by default, if it has one). A crop already in the chat keeps what it had
   * when that is not said, or when the learner chose.
   * A highlight stays one, and a mark of the tutor's stays the tutor's.
   */
  attachCropToThread(
    cropId: string,
    threadId: string,
    options?: { queued?: boolean; picture?: boolean },
  ): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO thread_captures (thread_id, crop_id, added_at, queued, picture)
         VALUES (?, ?, ?, ?, ? AND (SELECT image_path IS NOT NULL FROM crops WHERE id = ?))
         ON CONFLICT(thread_id, crop_id) DO UPDATE SET
           queued = MAX(queued, excluded.queued),
           picture = CASE WHEN ? AND NOT picture_chosen THEN excluded.picture ELSE picture END`,
      )
      .run(
        threadId,
        cropId,
        now,
        options?.queued === false ? 0 : 1,
        options?.picture === false ? 0 : 1,
        cropId,
        options?.picture === undefined ? 0 : 1,
      );
    this.db.prepare(`UPDATE crops SET thread_id = ${CHAT_OF_CROP} WHERE id = ?`).run(cropId);
    // Back in a message, or in one for the first time.
    if (options?.queued !== false) {
      this.db
        .prepare(
          "UPDATE crops SET source = 'asked' WHERE id = ? AND source IN ('taken_out', 'tutor_look')",
        )
        .run(cropId);
    }
    this.db.prepare('UPDATE threads SET updated_at = ? WHERE id = ?').run(now, threadId);
  }

  setCropImage(cropId: string, imagePath: string): void {
    this.db
      .prepare('UPDATE crops SET image_path = ? WHERE id = ?')
      .run(toStoredPath(this.dataDir, imagePath), cropId);
  }

  /** The learner says whether a chat sends a crop's picture along with its text. */
  setThreadCapturePicture(threadId: string, cropId: string, picture: boolean): void {
    this.db
      .prepare(
        'UPDATE thread_captures SET picture = ?, picture_chosen = 1 WHERE thread_id = ? AND crop_id = ?',
      )
      .run(picture ? 1 : 0, threadId, cropId);
  }

  /** Captures waiting in a chat's composer, oldest first: they go out with its next message. */
  listQueuedCaptureIds(threadId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT crop_id FROM thread_captures WHERE thread_id = ? AND queued = 1
         ORDER BY added_at ASC, rowid ASC`,
      )
      .all(threadId) as Array<{ crop_id: string }>;
    return rows.map((r) => r.crop_id);
  }

  /** Captures no longer waiting in a chat's composer: sent, or called off. */
  unqueueCaptures(threadId: string, cropIds: readonly string[]): void {
    const stmt = this.db.prepare(
      'UPDATE thread_captures SET queued = 0 WHERE thread_id = ? AND crop_id = ?',
    );
    for (const id of cropIds) stmt.run(threadId, id);
  }

  /**
   * Takes a capture off a chat before it is sent, or once its message lost it. A passage that was
   * only asked about, and is in no other chat or message, leaves the page until it is attached again;
   * a highlight only loses the link. Returns whether it left the page.
   */
  detachCropFromThread(cropId: string, threadId: string): { leftPage: boolean } {
    const crop = this.getCrop(cropId);
    if (!crop) return { leftPage: false };
    this.db
      .prepare('DELETE FROM thread_captures WHERE thread_id = ? AND crop_id = ?')
      .run(threadId, cropId);
    if (crop.threadId === threadId) {
      this.db.prepare(`UPDATE crops SET thread_id = ${CHAT_OF_CROP} WHERE id = ?`).run(cropId);
    }
    this.db
      .prepare('UPDATE threads SET updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), threadId);

    if (crop.onlyAsked && !this.isAskedAbout(cropId)) {
      this.db
        .prepare("UPDATE crops SET source = 'taken_out' WHERE id = ? AND source = 'asked'")
        .run(cropId);
      return { leftPage: true };
    }
    return { leftPage: false };
  }

  /** Whether it waits in a chat's message box, or is in a message that was sent. */
  isAskedAbout(cropId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM thread_captures WHERE crop_id = ? AND queued = 1
         UNION ALL
         SELECT 1 FROM messages m, json_each(m.capture_ids_json) j WHERE j.value = ?
         LIMIT 1`,
      )
      .get(cropId, cropId);
    return row !== undefined;
  }

  /**
   * Removes a highlight. If it has an attached note page, either detaches that page so it survives
   * as a standalone note (`keepNote: true`) or deletes it via `deleteNotePage` (single delete
   * hook for note pages). One that was asked about stays as that, and is
   * returned as `left`. `unusedFiles` are its pictures, once nothing needs them any more.
   */
  removeHighlight(
    cropId: string,
    options: { keepNote?: boolean } = {},
  ): {
    left: Crop | null;
    deletedNotePageId: string | null;
    detachedNotePageId: string | null;
    unusedFiles: string[];
  } {
    const pictures = this.picturesOfPassages('id', cropId);
    const attached = this.getNotePageByCropId(cropId);
    const isAsked = this.isAskedAbout(cropId);
    let deletedNotePageId: string | null = null;
    let detachedNotePageId: string | null = null;
    this.db.exec('BEGIN');
    try {
      if (attached) {
        if (options.keepNote) {
          this.detachNotePage(attached.id);
          detachedNotePageId = attached.id;
        } else {
          this.deleteNotePageRow(attached.id);
          deletedNotePageId = attached.id;
        }
      }
      if (isAsked) this.db.prepare("UPDATE crops SET source = 'asked' WHERE id = ?").run(cropId);
      else {
        // What the tutor had looked at before is still in its chat.
        this.db
          .prepare(
            `UPDATE crops SET source = 'tutor_look'
             WHERE id = ? AND id IN (SELECT crop_id FROM thread_captures)`,
          )
          .run(cropId);
        // A note goes on showing its copy. `forgetRemovedCrops` has it once none does.
        this.db
          .prepare(
            `UPDATE crops SET source = 'taken_out'
             WHERE id = ? AND source != 'tutor_look' AND ${IS_IN_A_NOTE}`,
          )
          .run(cropId);
        this.db
          .prepare("DELETE FROM crops WHERE id = ? AND source NOT IN ('tutor_look', 'taken_out')")
          .run(cropId);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return {
      left: isAsked ? this.getCrop(cropId) : null,
      deletedNotePageId,
      detachedNotePageId,
      unusedFiles: pictures
        .map((path) => resolveStoredPath(this.dataDir, path))
        .filter((path) => !this.isFileUsed(path)),
    };
  }

  // --- Drawings nothing uses anymore ---

  /**
   * Returns true if any row across the database still references `drawingId` (the picture of an
   * item or a sketch, an assessment attempt or run answer, a chat message attachment, a note page's
   * JSON/Markdown, a queued note addition, or a question, in its quiz or as it was asked).
   */
  private isDrawingReferenced(drawingId: string): boolean {
    const onItem = this.db
      .prepare('SELECT 1 FROM plugin_items WHERE image_drawing_id = ? LIMIT 1')
      .get(drawingId);
    if (onItem) return true;

    const onSketch = this.db
      .prepare('SELECT 1 FROM answer_sketches WHERE drawing_id = ? LIMIT 1')
      .get(drawingId);
    if (onSketch) return true;

    const likePattern = `%${escapeLikePattern(drawingId)}%`;
    const escaped = escapeRegExp(drawingId);
    const jsonIdRe = new RegExp(`"${escaped}"`);
    const drawingUriRe = new RegExp(`fairuz-drawing:${escaped}(?![A-Za-z0-9_-])`);

    const answerRows = this.db
      .prepare(
        `SELECT answers_json AS answer FROM assessment_runs WHERE answers_json LIKE ? ESCAPE '\\'
         UNION ALL SELECT response_text FROM attempts WHERE response_text LIKE ? ESCAPE '\\'`,
      )
      .all(likePattern, likePattern) as Array<{ answer: string }>;
    if (answerRows.some(({ answer }) => drawingUriRe.test(answer))) return true;

    const msgRows = this.db
      .prepare("SELECT drawing_ids_json FROM messages WHERE drawing_ids_json LIKE ? ESCAPE '\\'")
      .all(likePattern) as Array<{ drawing_ids_json: string }>;
    for (const row of msgRows) {
      try {
        const parsed: unknown = JSON.parse(row.drawing_ids_json || '[]');
        if (Array.isArray(parsed) && parsed.includes(drawingId)) return true;
      } catch {
        // Ignore malformed rows.
      }
    }

    const noteRows = this.db
      .prepare(
        `SELECT content_json, markdown FROM note_pages
         WHERE content_json LIKE ? ESCAPE '\\' OR markdown LIKE ? ESCAPE '\\'`,
      )
      .all(likePattern, likePattern) as Array<{
      content_json: string | null;
      markdown: string | null;
    }>;
    for (const row of noteRows) {
      if (
        row.content_json &&
        (jsonIdRe.test(row.content_json) || drawingUriRe.test(row.content_json))
      ) {
        return true;
      }
      if (row.markdown && drawingUriRe.test(row.markdown)) return true;
    }

    const noteAdditionRows = this.db
      .prepare(
        `SELECT markdown, coalesce(swap_json, '') || coalesce(before_json, '') AS kept
         FROM note_additions
         WHERE markdown LIKE ? ESCAPE '\\' OR swap_json LIKE ? ESCAPE '\\'
           OR before_json LIKE ? ESCAPE '\\'`,
      )
      .all(likePattern, likePattern, likePattern) as Array<{ markdown: string; kept: string }>;
    for (const row of noteAdditionRows) {
      if (drawingUriRe.test(row.markdown) || jsonIdRe.test(row.kept)) return true;
    }

    const questions = this.db
      .prepare(`SELECT texts FROM (${TEXTS_OF_QUESTIONS}) WHERE texts LIKE ? ESCAPE '\\'`)
      .all(likePattern) as Array<{ texts: string }>;
    return questions.some(({ texts }) => drawingUriRe.test(texts));
  }

  /**
   * Deletes `drawingId` when nothing in the database still references it. Must run after any
   * caller update that detached the drawing (and inside the same transaction). Returns the
   * drawing's `imagePath` only when no remaining `drawings` row shares that content-addressed file.
   */
  private deleteDrawingIfUnreferencedWithStatus(
    drawingId: string,
    options: { referencesAlreadyChecked?: boolean } = {},
  ): {
    deleted: boolean;
    unreferencedImagePath: string | null;
  } {
    const row = this.db.prepare('SELECT image_path FROM drawings WHERE id = ?').get(drawingId) as
      | { image_path: string }
      | undefined;
    if (!row) return { deleted: false, unreferencedImagePath: null };
    if (!options.referencesAlreadyChecked && this.isDrawingReferenced(drawingId)) {
      return { deleted: false, unreferencedImagePath: null };
    }
    this.db.prepare('DELETE FROM drawings WHERE id = ?').run(drawingId);
    const stillShared = this.db
      .prepare('SELECT 1 FROM drawings WHERE image_path = ? LIMIT 1')
      .get(row.image_path);
    return {
      deleted: true,
      unreferencedImagePath: stillShared ? null : resolveStoredPath(this.dataDir, row.image_path),
    };
  }

  /** The file to delete when nothing needs the drawing anymore, nor its file. */
  deleteDrawingIfUnreferenced(drawingId: string): string | null {
    return this.deleteDrawingIfUnreferencedWithStatus(drawingId).unreferencedImagePath;
  }

  /**
   * Deletes up to `limit` (default 200) `drawings` rows older than `graceHours` (default 24 h)
   * that are not referenced by any table or JSON payload. Narrows candidates in SQL first
   * (excluding pictures of items and sketches), then scans each JSON/Markdown
   * reference table once so older referenced drawings never starve later unreferenced rows.
   * Returns content-addressed `imagePath` values that are no longer shared by any remaining row.
   * `waiting` are those in messages that are not sent yet, which only the window knows of.
   */
  sweepUnreferencedDrawings(
    options: { graceHours?: number; now?: Date; limit?: number; waiting?: readonly string[] } = {},
  ): string[] {
    const graceHours = options.graceHours ?? 24;
    const now = options.now ?? new Date();
    const limit = Math.max(0, Math.floor(options.limit ?? 200));
    if (limit === 0) return [];
    const cutoff = new Date(now.getTime() - graceHours * 60 * 60 * 1000).toISOString();
    const unreferencedImagePaths: string[] = [];

    // Candidates: old drawings not held by a direct foreign-key reference, oldest first.
    const candidateRows = this.db
      .prepare(
        `SELECT d.id FROM drawings d
         WHERE d.created_at < ?
           AND NOT EXISTS (SELECT 1 FROM plugin_items i WHERE i.image_drawing_id = d.id)
           AND d.id NOT IN (SELECT drawing_id FROM answer_sketches WHERE drawing_id IS NOT NULL)
         ORDER BY d.created_at ASC, d.id ASC`,
      )
      .all(cutoff) as Array<{ id: string }>;
    if (candidateRows.length === 0) return unreferencedImagePaths;

    // Scan each JSON/Markdown reference site once (instead of LIKE scans per candidate), dropping
    // every candidate it mentions. Matching mirrors `isDrawingReferenced`.
    const candidates = new Set(candidateRows.map((row) => row.id));
    const release = (id: unknown) => {
      if (typeof id === 'string') candidates.delete(id);
    };
    options.waiting?.forEach(release);
    const releaseDrawingUris = (text: string | null) => {
      if (!text || !text.includes('fairuz-drawing:')) return;
      for (const match of text.matchAll(/fairuz-drawing:([A-Za-z0-9_-]+)/g)) release(match[1]);
    };
    const parseJson = (raw: string | null): unknown => {
      try {
        return raw ? (JSON.parse(raw) as unknown) : null;
      } catch {
        return null; // Ignore malformed rows.
      }
    };

    for (const { answer } of this.db
      .prepare(
        `SELECT answers_json AS answer FROM assessment_runs
         UNION ALL SELECT response_text FROM attempts`,
      )
      .iterate() as Iterable<{ answer: string | null }>) {
      releaseDrawingUris(answer);
    }
    for (const row of this.db
      .prepare('SELECT drawing_ids_json FROM messages WHERE drawing_ids_json IS NOT NULL')
      .iterate() as Iterable<{ drawing_ids_json: string | null }>) {
      const parsed = parseJson(row.drawing_ids_json);
      if (Array.isArray(parsed)) parsed.forEach(release);
    }
    for (const row of this.db
      .prepare('SELECT content_json, markdown FROM note_pages')
      .iterate() as Iterable<{ content_json: string | null; markdown: string | null }>) {
      if (row.content_json) {
        // Any quoted JSON string equal to a candidate id counts, like `isDrawingReferenced`.
        for (const match of row.content_json.matchAll(/"((?:[^"\\]|\\.)*)"/g)) release(match[1]);
        releaseDrawingUris(row.content_json);
      }
      releaseDrawingUris(row.markdown);
    }
    for (const row of this.db
      .prepare(
        `SELECT markdown, coalesce(swap_json, '') || coalesce(before_json, '') AS kept
         FROM note_additions`,
      )
      .iterate() as Iterable<{ markdown: string; kept: string }>) {
      releaseDrawingUris(row.markdown);
      // A picture that was taken out comes back when that is undone.
      for (const match of row.kept.matchAll(/"((?:[^"\\]|\\.)*)"/g)) release(match[1]);
    }
    for (const { texts } of this.db.prepare(TEXTS_OF_QUESTIONS).iterate() as Iterable<{
      texts: string;
    }>) {
      releaseDrawingUris(texts);
    }

    this.db.exec('BEGIN');
    try {
      let deleted = 0;
      for (const { id } of candidateRows) {
        if (deleted >= limit) break;
        if (!candidates.has(id)) continue;
        // The scans above already proved `id` unreferenced (same synchronous tick, no writes since).
        const result = this.deleteDrawingIfUnreferencedWithStatus(id, {
          referencesAlreadyChecked: true,
        });
        if (!result.deleted) continue;
        deleted += 1;
        if (result.unreferencedImagePath) {
          unreferencedImagePaths.push(result.unreferencedImagePath);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return unreferencedImagePaths;
  }

  // --- Rich project note pages and anchored highlight notes ---

  private static readonly NOTE_PAGE_COLUMNS = `
    np.id,
    np.project_id,
    np.title,
    np.crop_id,
    c.resource_id AS anchor_resource_id,
    c.page_num AS anchor_page_num,
    substr(np.markdown, 1, ${NOTE_PAGE_EXCERPT_MAX_CHARS}) AS excerpt,
    np.created_at,
    np.updated_at
  `;

  private static readonly NOTE_PAGE_FROM = 'note_pages np LEFT JOIN crops c ON c.id = np.crop_id';

  listNotePages(projectId: string): NotePage[] {
    const rows = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_PAGE_COLUMNS} FROM ${FairuzDatabase.NOTE_PAGE_FROM}
         WHERE np.project_id = ? ORDER BY np.updated_at DESC, np.created_at DESC`,
      )
      .all(projectId) as unknown as NotePageRow[];
    return rows.map(mapNotePageRow);
  }

  /**
   * The notes the learner wrote in, or drew in, latest first. What the tutor added is not their
   * work.
   */
  listNotePagesWorkedOn(projectId: string): NotePage[] {
    const rows = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_PAGE_COLUMNS}, max(
           coalesce(np.learner_updated_at, ''),
           coalesce((SELECT max(i.learner_updated_at) FROM plugin_items i
                       WHERE i.note_page_id = np.id AND i.orphaned_at IS NULL), '')
         ) AS worked_on_at
         FROM ${FairuzDatabase.NOTE_PAGE_FROM}
         WHERE np.project_id = ? AND worked_on_at != ''
         ORDER BY worked_on_at DESC, np.created_at DESC`,
      )
      .all(projectId) as unknown as Array<NotePageRow & { worked_on_at: string }>;
    return rows.map((row) => ({ ...mapNotePageRow(row), updatedAt: row.worked_on_at }));
  }

  getNotePage(notePageId: string): NotePage | null {
    const row = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_PAGE_COLUMNS} FROM ${FairuzDatabase.NOTE_PAGE_FROM}
         WHERE np.id = ?`,
      )
      .get(notePageId) as NotePageRow | undefined;
    return row ? mapNotePageRow(row) : null;
  }

  getNotePageByCropId(cropId: string): NotePage | null {
    const row = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_PAGE_COLUMNS} FROM ${FairuzDatabase.NOTE_PAGE_FROM}
         WHERE np.crop_id = ?`,
      )
      .get(cropId) as NotePageRow | undefined;
    return row ? mapNotePageRow(row) : null;
  }

  getNotePageDetail(notePageId: string): {
    notePage: NotePage;
    content: string | null;
    markdown: string;
  } | null {
    const row = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_PAGE_COLUMNS}, np.content_json, np.markdown
         FROM ${FairuzDatabase.NOTE_PAGE_FROM} WHERE np.id = ?`,
      )
      .get(notePageId) as
      | (NotePageRow & { content_json: string | null; markdown: string })
      | undefined;
    if (!row) return null;
    return {
      notePage: mapNotePageRow(row),
      content: row.content_json,
      markdown: row.markdown,
    };
  }

  /** Matches standalone note pages only (never highlight-attached notes). */
  findNotePageByTitle(projectId: string, title: string): NotePage | null {
    const wanted = title.trim().toLocaleLowerCase();
    return (
      this.listNotePages(projectId).find(
        (n) => isStandaloneNotePage(n) && n.title.trim().toLocaleLowerCase() === wanted,
      ) ?? null
    );
  }

  /** New standalone note pages are named "Notes", "Notes 2", … unless a title is given. */
  createNotePage(input: {
    projectId: string;
    title?: string;
    content?: string;
    markdown?: string;
    by?: 'tutor';
    /** What was open when the learner made it. */
    view?: ActiveViewContext;
  }): NotePage {
    if (!this.getProject(input.projectId))
      throw userError('project_not_found', {}, `Project not found: ${input.projectId}`);
    let title = input.title;
    if (!title) {
      const taken = new Set(
        this.listNotePages(input.projectId)
          .filter(isStandaloneNotePage)
          .map((n) => n.title),
      );
      title = nextDefaultTitle(DEFAULT_NOTE_TITLE, taken);
    }
    const content = input.content ?? null;
    const markdown =
      input.markdown !== undefined
        ? input.markdown
        : content
          ? serializeNoteContentJsonToMarkdown(content)
          : '';
    const now = new Date().toISOString();
    const id = `np_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO note_pages
             (id, project_id, title, crop_id, content_json, markdown, created_at, updated_at,
              learner_updated_at, view_json)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          title,
          content,
          markdown,
          now,
          now,
          input.by ? null : now,
          viewJson(input.view),
        );
      this.items.followNote(id);
    });
    const saved = this.getNotePage(id);
    if (!saved) throw new Error('Failed to load created note page');
    return saved;
  }

  /**
   * Idempotently creates the note page attached to `cropId`. If a note already exists for the
   * crop, returns it untouched with `created: false` so concurrent first saves never overwrite.
   */
  ensureNotePageForCrop(input: {
    cropId: string;
    content?: string;
    markdown?: string;
    isBegun?: boolean;
    by?: 'tutor';
  }): {
    notePage: NotePage;
    created: boolean;
    isSaved: boolean;
    /** What the tutor had written there, when the words of the learner took its place. */
    waits?: NoteAddition;
  } {
    const crop = this.getCrop(input.cropId);
    if (!crop) throw userError('highlight_not_found', {}, `Crop not found: ${input.cropId}`);
    const existing = this.getNotePageByCropId(crop.id);
    if (existing) {
      const { content, markdown, isBegun } = input;
      const waits =
        isBegun && content !== undefined
          ? this.putBeforeTutors(existing.id, { content, markdown })
          : null;
      if (!waits) return { notePage: existing, created: false, isSaved: false };
      const notePage = this.getNotePage(existing.id) ?? existing;
      return { notePage, created: false, isSaved: true, waits };
    }

    const resource = this.getResource(crop.resourceId);
    const title = highlightNoteTitle(crop, resource?.title ?? 'Document');
    const content = input.content ?? null;
    const markdown =
      input.markdown !== undefined
        ? input.markdown
        : content
          ? serializeNoteContentJsonToMarkdown(content)
          : '';
    const now = new Date().toISOString();
    const id = `np_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    let created = false;
    this.db.exec('BEGIN');
    try {
      const res = this.db
        .prepare(
          `INSERT INTO note_pages
             (id, project_id, title, crop_id, content_json, markdown, created_at, updated_at,
              learner_updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(crop_id) WHERE crop_id IS NOT NULL DO NOTHING`,
        )
        .run(
          id,
          crop.projectId,
          title,
          crop.id,
          content,
          markdown,
          now,
          now,
          input.by ? null : now,
        );
      created = Number(res.changes ?? 0) > 0;
      if (created) this.items.followNote(id);
      // A note is found by its highlight on the page, so what the tutor looked at or marked
      // becomes one, and so does what was only asked about.
      this.db.prepare("UPDATE crops SET source = 'learner' WHERE id = ?").run(crop.id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    const saved = created ? this.getNotePage(id) : this.getNotePageByCropId(crop.id);
    if (!saved) throw new Error('Failed to load ensured note page');
    return { notePage: saved, created, isSaved: created };
  }

  /**
   * Saves what the learner had begun to write when the tutor made the note. No editor has had the
   * tutor's text yet, so it waits to be put in, like all that is added to a note that is there. Null
   * when there is no such text.
   */
  private putBeforeTutors(
    notePageId: string,
    words: { content: string; markdown?: string },
  ): NoteAddition | null {
    const there = this.getNotePageDetail(notePageId);
    const markdown = there?.markdown.trim();
    if (!markdown || there?.content !== null) return null;
    return this.transaction(() => {
      const { id } =
        this.whatMadeNote(notePageId) ??
        this.createNoteAddition({ notePageId, threadId: null, caption: null, markdown });
      this.db
        .prepare(
          `UPDATE note_additions
           SET markdown = ?, made_note = 0, status = 'pending', resolved_at = NULL WHERE id = ?`,
        )
        .run(markdown, id);
      this.updateNotePage(notePageId, words);
      return this.getNoteAddition(id);
    });
  }

  /** Detaches a highlight note so it becomes a standalone project note page. */
  detachNotePage(notePageId: string): NotePage | null {
    if (!this.getNotePage(notePageId)) return null;
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE note_pages SET crop_id = NULL, updated_at = ? WHERE id = ?')
      .run(now, notePageId);
    return this.getNotePage(notePageId);
  }

  updateNotePage(
    notePageId: string,
    patch: { title?: string; content?: string; markdown?: string; byLearner?: boolean },
  ): NotePage | null {
    if (!this.getNotePage(notePageId)) return null;
    const now = new Date().toISOString();
    const byLearnerAt = (patch.byLearner ?? true) ? now : null;
    this.transaction(() => {
      if (patch.title !== undefined) {
        this.db
          .prepare(
            'UPDATE note_pages SET title = ?, updated_at = ?, learner_updated_at = ? WHERE id = ?',
          )
          .run(patch.title, now, now, notePageId);
      }
      if (patch.content !== undefined) {
        const markdown =
          patch.markdown !== undefined
            ? patch.markdown
            : serializeNoteContentJsonToMarkdown(patch.content);
        this.db
          .prepare(
            `UPDATE note_pages SET content_json = ?, markdown = ?, updated_at = ?,
               learner_updated_at = coalesce(?, learner_updated_at) WHERE id = ?`,
          )
          .run(patch.content, markdown, now, byLearnerAt, notePageId);
        this.items.followNote(notePageId);
      } else if (patch.markdown !== undefined) {
        this.db
          .prepare(
            `UPDATE note_pages SET markdown = ?, updated_at = ?,
               learner_updated_at = coalesce(?, learner_updated_at) WHERE id = ?`,
          )
          .run(patch.markdown, now, byLearnerAt, notePageId);
      }
    });
    return this.getNotePage(notePageId);
  }

  /** Most recently updated standalone note page (never returns highlight-attached notes). */
  getLatestNotePage(projectId: string): NotePage | null {
    const row = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_PAGE_COLUMNS} FROM ${FairuzDatabase.NOTE_PAGE_FROM}
         WHERE np.project_id = ? AND np.crop_id IS NULL
         ORDER BY np.updated_at DESC, np.created_at DESC LIMIT 1`,
      )
      .get(projectId) as NotePageRow | undefined;
    return row ? mapNotePageRow(row) : null;
  }

  private deleteNotePageRow(notePageId: string): boolean {
    this.items.leaveNote(notePageId);
    const res = this.db.prepare('DELETE FROM note_pages WHERE id = ?').run(notePageId);
    return Number(res.changes ?? 0) > 0;
  }

  /** Single delete path for `note_pages` (explicit delete and crop-delete cascade). */
  deleteNotePage(notePageId: string): boolean {
    this.db.exec('BEGIN');
    try {
      const deleted = this.deleteNotePageRow(notePageId);
      this.db.exec('COMMIT');
      return deleted;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private static readonly NOTE_ADDITION_COLUMNS =
    'id, note_page_id, project_id, thread_id, turn_id, message_id, caption, markdown, replaces, or_at_end, swap_json, before_json, status, error, created_at, resolved_at';

  /**
   * Queues what the tutor writes in a note, for its editor to put in: at the end, or with `place`
   * where something else stands. With `madeNote` it is there already, as what the new note says.
   */
  createNoteAddition(input: {
    notePageId: string;
    threadId: string | null;
    turnId?: string | null;
    messageId?: string | null;
    caption: string | null;
    markdown: string;
    place?: NotePlace;
    madeNote?: boolean;
  }): NoteAddition {
    const page = this.getNotePage(input.notePageId);
    if (!page) throw userError('note_not_found', {}, `Note page not found: ${input.notePageId}`);
    const { place, madeNote = false } = input;
    const markdown = place ? input.markdown : NoteAdditionMarkdownSchema.parse(input.markdown);
    const id = `npa_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO note_additions
           (id, note_page_id, project_id, thread_id, turn_id, message_id, caption, markdown, replaces,
            or_at_end, made_note, status, error, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        id,
        page.id,
        page.projectId,
        input.threadId,
        input.turnId ?? null,
        input.messageId ?? null,
        input.caption,
        markdown,
        place?.replaces ?? null,
        place?.orAtEnd ? 1 : 0,
        madeNote ? 1 : 0,
        madeNote ? 'applied' : 'pending',
        now,
        madeNote ? now : null,
      );
    this.db.prepare('UPDATE note_pages SET updated_at = ? WHERE id = ?').run(now, page.id);
    const saved = this.getNoteAddition(id);
    if (!saved) throw new Error('Failed to load saved note addition');
    return saved;
  }

  getNoteAddition(additionId: string): NoteAddition | null {
    const row = this.db
      .prepare(`SELECT ${FairuzDatabase.NOTE_ADDITION_COLUMNS} FROM note_additions WHERE id = ?`)
      .get(additionId) as NoteAdditionRow | undefined;
    return row ? mapNoteAdditionRow(row) : null;
  }

  listNoteAdditions(
    notePageId: string,
    options: { status?: NoteAdditionStatus } = {},
  ): NoteAddition[] {
    const rows = (options.status
      ? this.db
          .prepare(
            `SELECT ${FairuzDatabase.NOTE_ADDITION_COLUMNS} FROM note_additions
             WHERE note_page_id = ? AND status = ? ORDER BY created_at ASC, rowid ASC`,
          )
          .all(notePageId, options.status)
      : this.db
          .prepare(
            `SELECT ${FairuzDatabase.NOTE_ADDITION_COLUMNS} FROM note_additions
             WHERE note_page_id = ? ORDER BY created_at ASC, rowid ASC`,
          )
          .all(notePageId)) as unknown as NoteAdditionRow[];
    return rows.map(mapNoteAdditionRow);
  }

  /** What a note said when a reply made it, and null when the learner did or it is not known. */
  whatMadeNote(notePageId: string): NoteAddition | null {
    const row = this.db
      .prepare(
        `SELECT ${FairuzDatabase.NOTE_ADDITION_COLUMNS} FROM note_additions
         WHERE note_page_id = ? AND made_note = 1`,
      )
      .get(notePageId) as NoteAdditionRow | undefined;
    return row ? mapNoteAdditionRow(row) : null;
  }

  /** What an open note needs: what waits to be put in, and the last changes while they can be undone. */
  listNoteAdditionsToShow(notePageId: string): NoteAddition[] {
    return this.listNoteAdditions(notePageId).filter(
      ({ status, swap }) => status === 'pending' || swap !== null,
    );
  }

  /** Takes back what other replies to a message wrote for a note, where nobody has seen it yet. */
  withdrawFromNote(notePageId: string, by: { messageId: string; besidesTurnId: string }): void {
    this.transaction(() => {
      const { changes } = this.db
        .prepare(
          `DELETE FROM note_additions
           WHERE note_page_id = ? AND message_id = ? AND turn_id IS NOT ? AND status = 'pending'`,
        )
        .run(notePageId, by.messageId, by.besidesTurnId);
      if (changes) this.items.followNote(notePageId);
    });
  }

  /**
   * What the learner did with changes that can be undone. One that is undone keeps what it did for as
   * long as any other, since it can come back with redo.
   */
  settleNoteChanges({ notePageId, ids, to }: SettleNoteChangesInput): void {
    const settle = this.db.prepare(
      to === 'kept'
        ? `UPDATE note_additions SET swap_json = NULL
           WHERE id = ? AND note_page_id = ? AND swap_json IS NOT NULL`
        : `UPDATE note_additions SET status = '${to === 'undone' ? 'undone' : 'applied'}'
           WHERE id = ? AND note_page_id = ? AND swap_json IS NOT NULL
             AND status IN ('applied', 'undone')`,
    );
    this.transaction(() => ids.forEach((id) => settle.run(id, notePageId)));
  }

  /** The versions of a note from before the tutor changed it, the newest first. */
  listNotesBefore(notePageId: string): NoteBefore[] {
    return this.db
      .prepare(
        `SELECT id, resolved_at AS at, caption FROM note_additions
         WHERE note_page_id = ? AND before_json IS NOT NULL ORDER BY resolved_at DESC, rowid DESC`,
      )
      .all(notePageId) as unknown as NoteBefore[];
  }

  getNoteBefore(notePageId: string, id: string): NoteBeforeText | null {
    const row = this.db
      .prepare('SELECT before_json FROM note_additions WHERE note_page_id = ? AND id = ?')
      .get(notePageId, id) as { before_json: string | null } | undefined;
    if (!row?.before_json) return null;
    const doc = { type: 'doc', content: JSON.parse(row.before_json) as unknown };
    return { content: JSON.stringify(doc), markdown: serializeProseMirrorToMarkdown(doc) };
  }

  /** What a change took out is kept for a week, as with the items of plugins. */
  forgetOldNoteChanges(now = new Date()): void {
    const cutoff = new Date(now.getTime() - NOTE_CHANGES_KEPT_DAYS * 24 * 60 * 60 * 1000);
    this.db
      .prepare('UPDATE note_additions SET swap_json = NULL WHERE resolved_at < ?')
      .run(cutoff.toISOString());
    // A note from before stays for longer when a change made within a week after it can still be
    // undone: that one can have put its words back, and would take them out again.
    this.db
      .prepare(
        `UPDATE note_additions SET before_json = NULL
         WHERE resolved_at < ? AND before_json IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM note_additions later
           WHERE later.note_page_id = note_additions.note_page_id AND later.swap_json IS NOT NULL
             AND later.resolved_at > note_additions.resolved_at
             AND later.resolved_at <
               strftime('%Y-%m-%dT%H:%M:%fZ', note_additions.resolved_at, ?))`,
      )
      .run(cutoff.toISOString(), `+${NOTE_CHANGES_KEPT_DAYS} days`);
  }

  /**
   * Saves the note page holding the additions and resolves them in one transaction.
   * Only additions of this note page that are still pending change.
   */
  applyNoteAdditions(input: {
    notePageId: string;
    content?: string;
    markdown?: string;
    byLearner?: boolean;
    applied: string[];
    failed: { id: string; error: string }[];
    swaps?: { id: string; swap: NoteSwap }[];
  }): { notePage: NotePage; additions: NoteAddition[] } | null {
    if (!this.getNotePage(input.notePageId)) return null;
    const now = new Date().toISOString();
    const byLearnerAt = input.byLearner ? now : null;
    const touched: string[] = [];
    this.db.exec('BEGIN');
    try {
      if (input.content !== undefined) {
        const markdown =
          input.markdown !== undefined
            ? input.markdown
            : serializeNoteContentJsonToMarkdown(input.content);
        this.db
          .prepare(
            `UPDATE note_pages SET content_json = ?, markdown = ?, updated_at = ?,
               learner_updated_at = coalesce(?, learner_updated_at) WHERE id = ?`,
          )
          .run(input.content, markdown, now, byLearnerAt, input.notePageId);
      } else if (input.markdown !== undefined) {
        this.db
          .prepare(
            `UPDATE note_pages SET markdown = ?, updated_at = ?,
               learner_updated_at = coalesce(?, learner_updated_at) WHERE id = ?`,
          )
          .run(input.markdown, now, byLearnerAt, input.notePageId);
      }
      const resolve = this.db.prepare(
        `UPDATE note_additions SET status = ?, error = ?, resolved_at = ?
         WHERE id = ? AND note_page_id = ? AND status = 'pending'`,
      );
      for (const id of input.applied) {
        resolve.run('applied', null, now, id, input.notePageId);
        touched.push(id);
      }
      for (const { id, error } of input.failed) {
        resolve.run('failed', error, now, id, input.notePageId);
        touched.push(id);
      }
      const swaps = (input.swaps ?? []).filter(({ id }) => touched.includes(id));
      const keep = this.db.prepare(
        'UPDATE note_additions SET swap_json = ?, before_json = ? WHERE id = ?',
      );
      for (const { id, swap } of swaps) {
        const { note, ...others } = swap;
        keep.run(JSON.stringify({ ...others, note: null }), note && JSON.stringify(note), id);
      }
      // After that: what still waits counts as being in the note, and what failed does not.
      if (input.content !== undefined || input.failed.length > 0) {
        this.items.followNote(input.notePageId);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    const notePage = this.getNotePage(input.notePageId);
    if (!notePage) return null;
    const additions = touched
      .map((id) => this.getNoteAddition(id))
      .filter((a): a is NoteAddition => a !== null && a.notePageId === notePage.id);
    return { notePage, additions };
  }

  // --- Threads & Messages ---

  createThread(input: CreateThreadInput): Thread {
    const now = new Date().toISOString();
    const parent = input.sideChat && this.getThread(input.sideChat.parentThreadId);
    const ai = input.ai ?? parent?.ai ?? null;
    const id = `thr_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO threads (
          id, project_id, scope, title, resource_id, page_num, pinned,
          provider_session_id, provider_id, ai_json, parent_thread_id, parent_message_id, quote,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.scope,
        input.title,
        input.resourceId ?? null,
        input.pageNum ?? null,
        input.pinned ? 1 : 0,
        ai && JSON.stringify(ai),
        input.sideChat?.parentThreadId ?? null,
        input.sideChat?.parentMessageId ?? null,
        input.sideChat?.quote || null,
        now,
        now,
      );
    const created = this.getThread(id);
    if (!created) throw new Error('Failed to load created thread');
    return created;
  }

  getThread(threadId: string): Thread | null {
    const row = this.db
      .prepare(
        `SELECT t.*,
                (SELECT COUNT(*) FROM thread_captures tc WHERE tc.thread_id = t.id) AS capture_count,
                (SELECT COUNT(*) FROM messages m WHERE m.thread_id = t.id) AS message_count
         FROM threads t
         WHERE t.id = ?`,
      )
      .get(threadId) as ThreadRow | undefined;
    return row ? mapThreadRow(row) : null;
  }

  listThreads(filter: {
    projectId: string;
    resourceId?: string;
    pageNum?: number;
    scope?: ThreadScope;
    search?: string;
  }): Thread[] {
    const clauses = ['t.project_id = ?'];
    const params: Array<string | number> = [filter.projectId];

    if (filter.scope) {
      clauses.push('t.scope = ?');
      params.push(filter.scope);
    }

    if (filter.resourceId && filter.pageNum !== undefined) {
      clauses.push(
        `(
          (t.resource_id = ? AND t.page_num = ?)
          OR EXISTS (
            SELECT 1 FROM thread_captures tc
            INNER JOIN crops c ON c.id = tc.crop_id
            WHERE tc.thread_id = t.id AND c.resource_id = ? AND c.page_num = ?
          )
        )`,
      );
      params.push(filter.resourceId, filter.pageNum, filter.resourceId, filter.pageNum);
    } else if (filter.resourceId) {
      clauses.push(
        `(
          t.resource_id = ?
          OR EXISTS (
            SELECT 1 FROM thread_captures tc
            INNER JOIN crops c ON c.id = tc.crop_id
            WHERE tc.thread_id = t.id AND c.resource_id = ?
          )
        )`,
      );
      params.push(filter.resourceId, filter.resourceId);
    }

    if (filter.search && filter.search.trim().length > 0) {
      const pattern = `%${escapeLikePattern(filter.search.trim())}%`;
      clauses.push(
        `(
          t.title LIKE ? ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM messages m
            WHERE m.thread_id = t.id AND m.content LIKE ? ESCAPE '\\'
          )
        )`,
      );
      params.push(pattern, pattern);
    }

    const rows = this.db
      .prepare(
        `SELECT t.*,
                (SELECT COUNT(*) FROM thread_captures tc WHERE tc.thread_id = t.id) AS capture_count,
                (SELECT COUNT(*) FROM messages m WHERE m.thread_id = t.id) AS message_count
         FROM threads t
         WHERE ${clauses.join(' AND ')}
         ORDER BY t.pinned DESC, t.updated_at DESC, t.created_at DESC`,
      )
      .all(...params) as unknown as ThreadRow[];

    return rows.map(mapThreadRow);
  }

  updateThread(
    threadId: string,
    patch: {
      title?: string;
      pinned?: boolean;
      providerSessionId?: string | null;
      providerId?: ProviderId | null;
    },
  ): Thread | null {
    const current = this.getThread(threadId);
    if (!current) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE threads
         SET title = ?, pinned = ?, provider_session_id = ?, provider_id = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.title ?? current.title,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : current.pinned ? 1 : 0,
        patch.providerSessionId !== undefined ? patch.providerSessionId : current.providerSessionId,
        patch.providerId !== undefined ? patch.providerId : current.providerId,
        now,
        threadId,
      );
    return this.getThread(threadId);
  }

  /** Which AI answers in a chat. That is no reason for it to move up in the list. */
  setThreadAi(threadId: string, ai: AiChoice): Thread | null {
    this.db
      .prepare('UPDATE threads SET ai_json = ? WHERE id = ?')
      .run(JSON.stringify(ai), threadId);
    return this.getThread(threadId);
  }

  /** A row of `app_settings` that is none of the learner's settings, and only for the server. */
  getOwnRow(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  setOwnRow(key: string, value: string | null): void {
    if (value === null) this.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
    else {
      this.db
        .prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
        .run(key, value);
    }
  }

  /**
   * Deletes side chats that were opened but never sent to before `before` (ISO time), so
   * abandoned ones do not pile up. Returns how many went.
   */
  deleteEmptySideChats(before: string): number {
    return this.transaction(() => {
      const result = this.db
        .prepare(
          `DELETE FROM threads
           WHERE parent_message_id IS NOT NULL
             AND pinned = 0
             AND updated_at < ?
             AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = threads.id)`,
        )
        .run(before);
      this.nameOtherChats();
      return Number(result.changes ?? 0);
    });
  }

  /** What a deleted chat was about names another that has it, or was not asked about any more. */
  private nameOtherChats(): void {
    this.db.exec(`
      -- Another chat can have it because the tutor looked at it there.
      UPDATE crops SET source =
        iif(id IN (SELECT crop_id FROM thread_captures), 'tutor_look', 'taken_out')
      WHERE source = 'asked' AND thread_id IS NULL
        AND id NOT IN (SELECT crop_id FROM thread_captures WHERE queued = 1)
        AND id NOT IN (SELECT value FROM messages, json_each(capture_ids_json));
      UPDATE crops SET thread_id = ${CHAT_OF_CROP}
      WHERE thread_id IS NULL AND id IN (SELECT crop_id FROM thread_captures);
    `);
  }

  /**
   * Deletes a thread, cascading its messages and `thread_captures` links while keeping crops,
   * notes, drawings, attempts, mistakes, and what the tutor added to items. Any crop that was anchored to
   * this thread is re-pointed to the oldest remaining thread it belongs to, if any.
   */
  deleteThread(threadId: string): boolean {
    this.db.exec('BEGIN');
    try {
      this.tutorDrawings.forgetChat(threadId);
      const res = this.db.prepare('DELETE FROM threads WHERE id = ?').run(threadId);
      const deleted = Number(res.changes ?? 0) > 0;
      if (!deleted) {
        this.db.exec('COMMIT');
        return false;
      }

      this.nameOtherChats();
      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  newMessageId(): string {
    return `msg_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  }

  insertMessage(input: {
    /** From `newMessageId`, when something refers to the message before it is saved. */
    id?: string;
    threadId: string;
    role: MessageRole;
    content: string;
    captureIds?: string[];
    drawingIds?: string[];
    artifactIds?: string[];
    steps?: MessageStep[];
    /** What wrote it, for a reply. */
    ai?: AiChoice;
    turnId?: string | null;
    stopReason?: string | null;
    quizRef?: QuizRef | null;
    answerRef?: AnswerRef | null;
    workRef?: WorkRef | null;
    reports?: readonly PluginReport[];
    skillId?: string | null;
    citedResourceId?: string | null;
    /** What was open when it was sent. */
    view?: ActiveViewContext;
    /** The picture each of its captures went out with, or null for its text alone. */
    sentPictures?: ReadonlyMap<string, string | null>;
  }): ThreadMessage {
    const now = new Date().toISOString();
    const id = input.id ?? this.newMessageId();
    const captureIds = input.captureIds ?? [];
    const drawingIds = input.drawingIds ?? [];
    const artifactIds = input.artifactIds ?? [];
    this.db
      .prepare(
        `INSERT INTO messages (
          id, thread_id, role, content, capture_ids_json, drawing_ids_json, artifact_ids_json, steps_json, ai_json, turn_id, stop_reason, created_at, quiz_ref_json, answer_ref_json, work_ref_json, reports_json, skill_id, cited_resource_id, view_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.threadId,
        input.role,
        input.content,
        JSON.stringify(captureIds),
        JSON.stringify(drawingIds),
        JSON.stringify(artifactIds),
        JSON.stringify(input.steps ?? []),
        input.ai ? JSON.stringify(AiChoiceSchema.parse(input.ai)) : null,
        input.turnId ?? null,
        input.stopReason ?? null,
        now,
        input.quizRef ? JSON.stringify(QuizRefSchema.parse(input.quizRef)) : null,
        input.answerRef ? JSON.stringify(AnswerRefSchema.parse(input.answerRef)) : null,
        input.workRef ? JSON.stringify(WorkRefSchema.parse(input.workRef)) : null,
        JSON.stringify(input.reports ?? []),
        input.skillId ?? null,
        input.citedResourceId ?? null,
        viewJson(input.view),
      );
    const keepPicture = this.db.prepare(
      `INSERT INTO sent_pictures (message_id, crop_id, image_path)
       SELECT ?, id, ? FROM crops WHERE id = ?`,
    );
    for (const [cropId, path] of input.sentPictures ?? []) {
      keepPicture.run(id, path && toStoredPath(this.dataDir, path), cropId);
    }
    this.db.prepare('UPDATE threads SET updated_at = ? WHERE id = ?').run(now, input.threadId);
    const message = this.readMessages('m.id = ?', id)[0];
    if (!message) throw new Error('Failed to load inserted message');
    return message;
  }

  private readMessages(where: string, value: string): ThreadMessage[] {
    const rows = this.db
      .prepare(
        `SELECT m.*, (SELECT json_group_object(crop_id, image_path) FROM sent_pictures
                      WHERE message_id = m.id) AS pictures_json
         FROM messages m WHERE ${where} ORDER BY m.created_at ASC, m.rowid ASC`,
      )
      .all(value) as unknown as MessageRow[];
    return rows.map(mapMessageRow);
  }

  /** The last message of each chat in a project. */
  lastMessages(projectId: string): ThreadMessage[] {
    return this.readMessages(
      `m.rowid IN (
         SELECT rowid FROM (
           SELECT l.rowid, row_number() OVER (
             PARTITION BY l.thread_id ORDER BY l.created_at DESC, l.rowid DESC
           ) AS place
           FROM messages l INNER JOIN threads t ON t.id = l.thread_id WHERE t.project_id = ?
         ) WHERE place = 1
       )`,
      projectId,
    );
  }

  /** The picture that a passage was sent with. Null when it went as text, or that is not known. */
  sentPicture(messageId: string, cropId: string): string | null {
    const row = this.db
      .prepare('SELECT image_path FROM sent_pictures WHERE message_id = ? AND crop_id = ?')
      .get(messageId, cropId) as { image_path: string | null } | undefined;
    return row?.image_path ? resolveStoredPath(this.dataDir, row.image_path) : null;
  }

  /** The chat whose reply saved an artifact; the first one when several did. */
  findThreadOfArtifact(artifactId: string): string | null {
    const row = this.db
      .prepare(
        `SELECT m.thread_id AS threadId FROM messages m, json_each(m.artifact_ids_json) saved
          WHERE saved.value = ? ORDER BY m.created_at ASC, m.rowid ASC LIMIT 1`,
      )
      .get(artifactId) as { threadId: string } | undefined;
    return row?.threadId ?? null;
  }

  /**
   * The last chat that began with the result of this quiz, as one does whose own chat is gone. One that
   * began with a single question of it is about that question.
   */
  findThreadFromQuiz(artifactId: string): string | null {
    const row = this.db
      .prepare(
        `SELECT thread_id AS threadId FROM messages
          WHERE json_extract(quiz_ref_json, '$.artifactId') = ?
            AND json_extract(quiz_ref_json, '$.itemId') IS NULL AND skill_id IS NOT NULL
          ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(artifactId) as { threadId: string } | undefined;
    return row?.threadId ?? null;
  }

  /** The questions of a sitting that they wrote about before it was handed in, by their ids in it. */
  askedAboutWhileTaking({ id, submittedAt }: AssessmentRun): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT quiz_ref_json ->> 'itemId' AS itemId FROM messages
          WHERE quiz_ref_json ->> 'runId' = ? AND created_at < ?`,
      )
      .all(id, submittedAt) as Array<{ itemId: string | null }>;
    return new Set(rows.flatMap(({ itemId }) => itemId ?? []));
  }

  setMessageSteps(messageId: string, steps: readonly MessageStep[]): ThreadMessage | null {
    this.db
      .prepare('UPDATE messages SET steps_json = ? WHERE id = ?')
      .run(JSON.stringify(steps), messageId);
    return this.readMessages('m.id = ?', messageId)[0] ?? null;
  }

  listMessages(threadId: string): ThreadMessage[] {
    return this.readMessages('m.thread_id = ?', threadId);
  }

  /**
   * Rewinds a chat to one of its user messages so that turn can run again (retry, edit & resend,
   * regenerate), in one transaction:
   * - deletes every later message, and takes back what the replies among them drew and marked in files
   *   (notes, items of plugins and saved artifacts stay);
   * - rewrites the message's content (when given) and turn, keeping its attachments;
   * - puts captures that only went out with deleted messages back in the composer, so they are
   *   not silently lost;
   * - clears the chat's provider session, so a CLI provider re-seeds from the rewound history
   *   instead of resuming a session that still holds the discarded messages.
   */
  rewindThreadToMessage(input: {
    threadId: string;
    messageId: string;
    content?: string;
    /** These are kept as they were when not given. */
    captureIds?: string[];
    drawingIds?: string[];
    quizRef?: QuizRef | null;
    answerRef?: AnswerRef | null;
    reports?: readonly PluginReport[];
    turnId: string;
    /** `drawnOn` and `markedIn`: files that had drawings, or marks, of the replies that are gone. */
  }): {
    message: ThreadMessage;
    removedMessageIds: string[];
    drawnOn: string[];
    markedIn: string[];
  } {
    this.db.exec('BEGIN');
    try {
      const messages = this.listMessages(input.threadId);
      const index = messages.findIndex((m) => m.id === input.messageId);
      const target = messages[index];
      if (!target)
        throw userError(
          'message_not_found',
          {},
          `Message not found in this chat: ${input.messageId}`,
        );
      if (target.role !== 'user')
        throw userError('only_own_messages_editable', {}, 'Only a learner message can be re-sent.');

      const kept = messages.slice(0, index + 1);
      const removed = messages.slice(index + 1);
      const deleteStmt = this.db.prepare('DELETE FROM messages WHERE id = ? AND thread_id = ?');
      for (const message of removed) deleteStmt.run(message.id, input.threadId);
      // Also of one that broke off before it wrote anything: only the question knows of that.
      const turnIds = [target, ...removed].flatMap(({ turnId }) => turnId ?? []);
      const drawnOn = this.tutorDrawings.forgetReplies(input.threadId, turnIds);
      const markedIn = this.takeBackMarks(
        turnIds,
        this.getGuidedReading(input.threadId),
        target.id,
      );
      const { projectId } = this.getThread(input.threadId)!;
      this.db
        .prepare(
          'UPDATE resources SET told_in = NULL WHERE told_in IN (SELECT value FROM json_each(?))',
        )
        .run(JSON.stringify([target, ...removed].map(({ id }) => id)));
      const { purpose, starts } = this.projectSetup(projectId);
      const startsBefore = startsWithout(removed, starts);
      if (startsBefore !== starts) this.setStarts(projectId, startsBefore);
      const purposeBefore = purposeWithout(removed, purpose);
      if (purposeBefore !== purpose) this.updateProject(projectId, { purpose: purposeBefore });
      const noted = aboutWithout(removed, (id) => this.getResource(id)?.aboutNoted);
      for (const [resourceId, before] of noted) this.noteAboutFile(resourceId, before);

      const captureIds = input.captureIds ?? target.captureIds;
      const quizRef = input.quizRef === undefined ? target.quizRef : input.quizRef;
      const keptCaptureIds = new Set([
        ...kept.slice(0, -1).flatMap((m) => m.captureIds),
        ...captureIds,
      ]);
      const requeueStmt = this.db.prepare(
        'UPDATE thread_captures SET queued = 1 WHERE thread_id = ? AND crop_id = ?',
      );
      for (const message of removed) {
        if (message.role !== 'user') continue;
        for (const cropId of message.captureIds) {
          if (!keptCaptureIds.has(cropId)) requeueStmt.run(input.threadId, cropId);
        }
      }

      if (input.content !== undefined && input.content !== target.content) {
        const before = kept.slice(0, -1).findLast(({ role }) => role === 'user');
        this.topics.readAgainFrom(input.threadId, before?.createdAt ?? '');
        // A chat that still goes by its first words goes by the new ones.
        const { title, parentMessageId } = this.getThread(input.threadId)!;
        if (index === 0 && !parentMessageId && title === chatTitleFromMessage(target.content)) {
          this.updateThread(input.threadId, { title: chatTitleFromMessage(input.content) });
        }
      }
      const answerRef = input.answerRef === undefined ? target.answerRef : input.answerRef;
      this.db
        .prepare(
          `UPDATE messages SET content = ?, capture_ids_json = ?, drawing_ids_json = ?,
                  quiz_ref_json = ?, answer_ref_json = ?, reports_json = ?, turn_id = ?,
                  stop_reason = NULL WHERE id = ?`,
        )
        .run(
          input.content ?? target.content,
          JSON.stringify(captureIds),
          JSON.stringify(input.drawingIds ?? target.drawingIds),
          quizRef ? JSON.stringify(quizRef) : null,
          answerRef ? JSON.stringify(answerRef) : null,
          JSON.stringify(input.reports ?? target.reports),
          input.turnId,
          target.id,
        );
      // What was taken out of the message leaves the chat, unless it waits for another one.
      const waiting = new Set(this.listQueuedCaptureIds(input.threadId));
      for (const cropId of target.captureIds) {
        if (keptCaptureIds.has(cropId) || waiting.has(cropId)) continue;
        this.detachCropFromThread(cropId, input.threadId);
      }
      this.db
        .prepare('UPDATE threads SET provider_session_id = NULL, updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), input.threadId);

      const message = this.readMessages('m.id = ?', target.id)[0];
      if (!message) throw new Error('Failed to load the re-sent message');
      this.db.exec('COMMIT');
      return { message, removedMessageIds: removed.map((m) => m.id), drawnOn, markedIn };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Nothing would be left to take the marks and comments of these replies off with. What others made or
   * said there stays, whether before or since. Returns the files they are in.
   */
  private takeBackMarks(
    turnIds: readonly string[],
    reading: GuidedReading | null,
    messageId: string,
  ): string[] {
    // The notes of a reading that begins anew, from when they came with it and were of no reply.
    const isBegunAgain = reading?.madeFor === messageId;
    const ofReading = new Set(isBegunAgain ? reading.parts.flatMap(({ noteIds }) => noteIds) : []);
    const turns = new Set(turnIds);
    const rows = this.db
      .prepare(
        `SELECT id, resource_id, made_in, margin_note_json FROM crops
         WHERE source = 'tutor_mark' AND plugin_id IS NULL AND (
           id IN (SELECT value FROM json_each(?1))
           OR EXISTS (SELECT 1 FROM json_each(crops.made_in)
             WHERE value IN (SELECT value FROM json_each(?2)))
           OR EXISTS (SELECT 1 FROM json_tree(crops.margin_note_json)
             WHERE key = 'by' AND value IN (SELECT value FROM json_each(?2))))`,
      )
      .all(JSON.stringify([...ofReading]), JSON.stringify(turnIds)) as Array<
      Pick<CropRow, 'id' | 'resource_id' | 'made_in' | 'margin_note_json'>
    >;
    const put = this.db.prepare('UPDATE crops SET made_in = ?, margin_note_json = ? WHERE id = ?');
    const gone: string[] = [];
    for (const { id, made_in, margin_note_json } of rows) {
      const by = made_in
        ? (JSON.parse(made_in) as string[]).filter((turn) => !turns.has(turn))
        : null;
      const note = margin_note_json ? noteWithout(savedNote(margin_note_json), turns) : null;
      const isOver = margin_note_json
        ? !note || (ofReading.has(id) && !note.by && !note.before)
        : by?.length === 0;
      if (isOver) gone.push(id);
      else put.run(by && JSON.stringify(by), note && JSON.stringify(note), id);
    }
    this.changeMarks(gone, 'removed');
    return [...new Set(rows.map(({ resource_id }) => resource_id))];
  }

  // --- Full-text page search ---

  getPageText(resourceId: string, pageNum: number): string | null {
    const row = this.db
      .prepare('SELECT content FROM page_texts WHERE resource_id = ? AND page_num = ?')
      .get(resourceId, pageNum) as { content: string } | undefined;
    return row ? row.content : null;
  }

  upsertPageText(resourceId: string, pageNum: number, content: string): void {
    this.db
      .prepare(
        'INSERT INTO page_texts (resource_id, page_num, content) VALUES (?, ?, ?) ON CONFLICT(resource_id, page_num) DO UPDATE SET content = excluded.content',
      )
      .run(resourceId, pageNum, content);
  }

  /** How each page with text begins, from a page on. */
  listPageStarts(
    resourceId: string,
    fromPage: number,
    limit: number,
    chars: number,
  ): Array<{ pageNum: number; start: string }> {
    const rows = this.db
      .prepare(
        'SELECT page_num, substr(trim(content), 1, ?) AS start FROM page_texts WHERE resource_id = ? AND page_num >= ? ORDER BY page_num LIMIT ?',
      )
      .all(chars, resourceId, fromPage, limit) as Array<{ page_num: number; start: string }>;
    return rows.map((r) => ({
      pageNum: Number(r.page_num),
      start: r.start.replaceAll(/\s+/g, ' '),
    }));
  }

  /** Stores the text of a PDF's first pages, dropping any it had. Pages without text count too. */
  replacePageTexts(resourceId: string, pages: Array<{ pageNum: number; text: string }>): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM page_texts WHERE resource_id = ?').run(resourceId);
      this.db.prepare('DELETE FROM read_pages WHERE resource_id = ?').run(resourceId);
      this.db.prepare('UPDATE resources SET pictures_planned = 0 WHERE id = ?').run(resourceId);
      this.insertPageTexts(resourceId, pages);
    });
  }

  /** Stores the text of the pages after those read so far. */
  addPageTexts(resourceId: string, pages: Array<{ pageNum: number; text: string }>): void {
    this.transaction(() => this.insertPageTexts(resourceId, pages));
  }

  private insertPageTexts(
    resourceId: string,
    pages: Array<{ pageNum: number; text: string }>,
  ): void {
    for (const page of pages) {
      if (page.text.trim().length === 0) continue;
      // Nothing for a page whose text is wrong, and with what its pictures have besides.
      const planned = this.db
        .prepare('SELECT adds FROM read_pages WHERE resource_id = ? AND page_num = ?')
        .get(resourceId, page.pageNum) as { adds: number } | undefined;
      if (planned?.adds === 0) continue;
      const [read] = this.getReadPages(resourceId, [page.pageNum]);
      const text = read ? `${page.text}\n${textOf(read.lines)}` : page.text;
      this.upsertPageText(resourceId, page.pageNum, text);
    }
    this.db
      .prepare('UPDATE resources SET pages_read = ? WHERE id = ?')
      .run(pages.at(-1)?.pageNum ?? 0, resourceId);
  }

  // --- Text read from pictures of pages ---

  /**
   * What to do next: a page to read from its picture, or without one a file in which nobody has
   * looked through yet for which pages those are. Where the learner is comes first, in the file they
   * looked at last; then such files; then the rest, one file after the other.
   */
  nextPictureToRead(
    skipped: ReadonlySet<string>,
  ): { resourceId: string; pageNum: number | null } | null {
    const rows = this.db
      .prepare(
        `SELECT id, last_page, pictures_planned FROM resources r
         WHERE ${IS_READ_FROM_PICTURES} AND pages_read >= page_count
           AND (pictures_planned = 0 OR EXISTS (
             SELECT 1 FROM read_pages WHERE resource_id = r.id AND state = 'waits'))
         ORDER BY last_viewed_at IS NULL, last_viewed_at DESC, created_at DESC`,
      )
      .all() as Array<{ id: string; last_page: number | null; pictures_planned: number }>;
    const files = rows.filter(({ id }) => !skipped.has(id));
    const [first] = files;
    if (!first) return null;
    const here = first.last_page ?? 1;
    const near = this.nextWaitingPicture(first.id, here);
    if (near !== null && near >= here && near < here + PAGES_AHEAD) {
      return { resourceId: first.id, pageNum: near };
    }
    const unplanned = files.find((file) => !file.pictures_planned);
    if (unplanned) return { resourceId: unplanned.id, pageNum: null };
    return { resourceId: first.id, pageNum: near };
  }

  /** From a page on, then those before it; one that failed goes last. */
  private nextWaitingPicture(resourceId: string, fromPage: number): number | null {
    const row = this.db
      .prepare(
        `SELECT page_num FROM read_pages WHERE resource_id = ? AND state = 'waits'
         ORDER BY tries, page_num < ?, page_num LIMIT 1`,
      )
      .get(resourceId, fromPage) as { page_num: number } | undefined;
    return row ? Number(row.page_num) : null;
  }

  listPicturesToRead(resourceId: string): number[] {
    const rows = this.db
      .prepare(
        "SELECT page_num FROM read_pages WHERE resource_id = ? AND state = 'waits' ORDER BY page_num",
      )
      .all(resourceId) as Array<{ page_num: number }>;
    return rows.map((row) => Number(row.page_num));
  }

  listPlannedPictures(resourceId: string): Set<number> {
    const rows = this.db
      .prepare('SELECT page_num FROM read_pages WHERE resource_id = ?')
      .all(resourceId) as Array<{ page_num: number }>;
    return new Set(rows.map((row) => Number(row.page_num)));
  }

  /** How the text of each page begins, and how long it is without its spaces. */
  listPageTextStarts(
    resourceId: string,
    afterPage: number,
    limit: number,
  ): Array<{ pageNum: number; start: string; length: number }> {
    const rows = this.db
      .prepare(
        `SELECT page_num, substr(content, 1, ?) AS start, length(content) AS length FROM page_texts
         WHERE resource_id = ? AND page_num > ? ORDER BY page_num LIMIT ?`,
      )
      .all(PAGE_START_CHARS, resourceId, afterPage, limit) as Array<{
      page_num: number;
      start: string;
      length: number;
    }>;
    return rows.map((row) => ({
      pageNum: Number(row.page_num),
      start: row.start,
      length: Math.min(Number(row.length), row.start.replaceAll(/\s+/g, '').length),
    }));
  }

  /**
   * Which pages of a file are read from their picture. `wrong` have a text that is not what they
   * show, which nobody should find or be sent; what is read is added to the text of the others.
   */
  planPictures(
    resourceId: string,
    {
      wrong = [],
      adding = [],
      isDone,
    }: {
      wrong?: readonly number[];
      adding?: readonly number[];
      /** The whole file was looked through. */
      isDone: boolean;
    },
  ): void {
    this.transaction(() => {
      const add = this.db.prepare(
        'INSERT OR IGNORE INTO read_pages (resource_id, page_num, adds) VALUES (?, ?, ?)',
      );
      for (const pageNum of adding) add.run(resourceId, pageNum, 1);
      for (const pageNum of wrong) add.run(resourceId, pageNum, 0);
      // All at once: search looks after its index with every statement, which adds up in a long book.
      this.db
        .prepare(
          `DELETE FROM page_texts
           WHERE resource_id = ? AND page_num IN (SELECT value FROM json_each(?))`,
        )
        .run(resourceId, JSON.stringify(wrong));
      if (isDone) {
        this.db.prepare('UPDATE resources SET pictures_planned = 1 WHERE id = ?').run(resourceId);
      }
      if (wrong.length === 0) return;
      // With most of its text wrong, the tutor looks at a file rather than reading it.
      this.db
        .prepare(
          `UPDATE resources SET capture_profile = 'vision_first'
           WHERE id = ? AND capture_profile <> 'vision_first'
             AND page_count < 2 * (SELECT count(*) FROM read_pages
                                   WHERE resource_id = resources.id AND adds = 0)`,
        )
        .run(resourceId);
    });
  }

  /** Whether what is read from a page's picture goes with the file's own text. */
  isAddedTo(resourceId: string, pageNum: number): boolean {
    const row = this.db
      .prepare('SELECT adds FROM read_pages WHERE resource_id = ? AND page_num = ?')
      .get(resourceId, pageNum) as { adds: number } | undefined;
    return row?.adds === 1;
  }

  /** What was on a page; nothing for one that cannot be read. */
  saveReadPage(resourceId: string, pageNum: number, lines: ReadLines): void {
    this.transaction(() => {
      const { changes } = this.db
        .prepare(
          'UPDATE read_pages SET state = ?, lines = ? WHERE resource_id = ? AND page_num = ?',
        )
        .run(
          ...(lines.length > 0 ? ['read', packLines(lines)] : ['nothing', null]),
          resourceId,
          pageNum,
        );
      const read = textOf(lines);
      if (!changes || !read) return;
      const own = this.isAddedTo(resourceId, pageNum)
        ? this.getPageText(resourceId, pageNum)
        : null;
      this.upsertPageText(resourceId, pageNum, own ? `${own}\n${read}` : read);
    });
  }

  /** A page that failed is tried once more, after the others, and then left. */
  failedToRead(resourceId: string, pageNum: number): void {
    this.db
      .prepare(
        `UPDATE read_pages SET tries = tries + 1, state = iif(tries + 1 >= ?, 'nothing', 'waits')
         WHERE resource_id = ? AND page_num = ?`,
      )
      .run(TRIES_FOR_A_PAGE, resourceId, pageNum);
  }

  /** What went wrong with these was not about them. */
  forgivePages(resourceId: string, pageNums: readonly number[]): void {
    const forgive = this.db.prepare(
      `UPDATE read_pages SET tries = max(0, tries - 1), state = 'waits', lines = NULL
       WHERE resource_id = ? AND page_num = ?`,
    );
    for (const pageNum of pageNums) forgive.run(resourceId, pageNum);
  }

  /** The pages that still wait stay pictures. */
  giveUpPictures(resourceId: string): void {
    this.db
      .prepare("UPDATE read_pages SET state = 'nothing' WHERE resource_id = ? AND state = 'waits'")
      .run(resourceId);
  }

  /** Those of the pages that were read from their picture, with what was on them. */
  getReadPages(resourceId: string, pageNums: readonly number[]): ReadPage[] {
    const get = this.db.prepare(
      "SELECT adds, lines FROM read_pages WHERE resource_id = ? AND page_num = ? AND state = 'read'",
    );
    return pageNums.flatMap((pageNum) => {
      const row = get.get(resourceId, pageNum) as { adds: number; lines: Uint8Array } | undefined;
      const lines = row && unpackLines(row.lines);
      return row && lines?.length ? [{ pageNum, adds: row.adds === 1, lines }] : [];
    });
  }

  getReadPagesState(resourceId: string): ReadPagesState {
    const rows = this.db
      .prepare(
        "SELECT page_num FROM read_pages WHERE resource_id = ? AND state = 'read' ORDER BY page_num",
      )
      .all(resourceId) as Array<{ page_num: number }>;
    return {
      pageNums: rows.map((row) => Number(row.page_num)),
      left: this.listPicturesToRead(resourceId).length,
    };
  }

  /** Where the text of a page is from, `text` being all that is known of it. */
  pageTextFrom(resourceId: string, pageNum: number, text: string): PageText['textFrom'] {
    const row = this.db
      .prepare('SELECT state FROM read_pages WHERE resource_id = ? AND page_num = ?')
      .get(resourceId, pageNum) as { state: string } | undefined;
    if (row) {
      const [read] = this.getReadPages(resourceId, [pageNum]);
      // Next to the file's own words there can be none.
      if (read && (!read.adds || text.trim() === textOf(read.lines).trim())) return 'picture';
      if (text.trim()) return 'file';
      return row.state === 'waits' ? 'not yet' : 'none';
    }
    if (text.trim()) return 'file';
    const waits = this.db
      .prepare(
        `SELECT 1 FROM resources WHERE id = ? AND pictures_planned = 0 AND ${IS_READ_FROM_PICTURES}`,
      )
      .get(resourceId);
    return waits ? 'not yet' : 'none';
  }

  /** Whether a page's text was read already; without any stored, it has none. */
  isPageTextRead(resourceId: string, pageNum: number): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM resources WHERE id = ? AND pages_read >= ?')
      .get(resourceId, pageNum);
    return row !== undefined;
  }

  /** PDFs with pages whose text was not read yet, and the first of those pages. */
  listPartlyReadResources(): Array<{ resourceId: string; nextPage: number }> {
    const rows = this.db
      .prepare(
        `SELECT id, pages_read + 1 AS next_page FROM resources
         WHERE pages_read < page_count AND text_path IS NULL ORDER BY created_at DESC`,
      )
      .all() as Array<{ id: string; next_page: number }>;
    return rows.map((row) => ({ resourceId: row.id, nextPage: Number(row.next_page) }));
  }

  /**
   * What search cannot find in a project's PDFs: pages not read yet, and pages that are pictures.
   * A few pages without text are normal in any book (blank pages, plates), so those are left out.
   */
  listUnsearchablePages(projectId: string, resourceId?: string): UnsearchablePages[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.is_scanned, r.pictures_planned, r.pages_read,
                (SELECT count(*) FROM read_pages p WHERE p.resource_id = r.id AND p.state = 'waits')
                  AS to_read,
                (SELECT count(*) FROM read_pages p WHERE p.resource_id = r.id AND p.state = 'nothing'
                   AND p.page_num NOT IN
                     (SELECT page_num FROM page_texts pt WHERE pt.resource_id = r.id)) AS not_read,
                (SELECT count(*) FROM page_texts pt
                 WHERE pt.resource_id = r.id AND pt.page_num <= r.pages_read) AS with_text,
                r.page_count - r.pages_read
                  - (SELECT count(*) FROM page_texts pt
                     WHERE pt.resource_id = r.id AND pt.page_num > r.pages_read) AS unread
         FROM resources r
         WHERE r.project_id = ? AND r.id = coalesce(?, r.id)
         ORDER BY r.created_at`,
      )
      .all(projectId, resourceId ?? null) as Array<{
      id: string;
      is_scanned: number;
      pictures_planned: number;
      to_read: number;
      not_read: number;
      pages_read: number;
      with_text: number;
      unread: number;
    }>;
    const waiting = this.search.waitingPages();
    return rows.flatMap((row) => {
      const unread = Math.max(0, row.unread);
      const notReadable = this.unreadablePdfs.has(row.id) ? unread : 0;
      // Pages wait to be read from their picture, or could not be.
      const notReadYet = unread - notReadable + (waiting.get(row.id) ?? 0) + row.to_read;
      const stamped = row.is_scanned && !row.pictures_planned ? this.countStampedPages(row.id) : 0;
      const blank = row.pictures_planned ? row.not_read : row.pages_read - row.with_text + stamped;
      const pictures = row.is_scanned || blank >= Math.max(5, row.pages_read / 10) ? blank : 0;
      return notReadYet > 0 || notReadable > 0 || pictures > 0
        ? [{ resourceId: row.id, notReadYet, notReadable, withoutText: pictures }]
        : [];
    });
  }

  /** Pages of a scan with no text but what an app or a website puts on every one, or a number. */
  private countStampedPages(resourceId: string): number {
    const rows = this.db
      .prepare('SELECT content FROM page_texts WHERE resource_id = ? AND length(content) < ?')
      .all(resourceId, STAMP_MAX_CHARS) as Array<{ content: string }>;
    const pages = new Map<string, number>();
    for (const { content } of rows) {
      const words = searchWords(content).filter(({ text }) => !/^\p{N}+$/u.test(text));
      const stamp = words.map(({ text }) => text).join(' ');
      pages.set(stamp, (pages.get(stamp) ?? 0) + 1);
    }
    let stamped = 0;
    for (const [stamp, count] of pages) if (stamp === '' || count >= 3) stamped += count;
    return stamped;
  }

  /** Pages that hold a sign no word index keeps, such as "≤" or "->". */
  private pagesWithSymbols(symbols: string): Map<number, SearchFit> {
    const rows = this.db
      .prepare("SELECT rowid AS id FROM page_texts WHERE content LIKE ? ESCAPE '\\'")
      .all(`%${escapeLikePattern(symbols)}%`) as Array<{ id: number }>;
    return new Map(rows.map((row) => [row.id, { tier: 0, rank: 0 }]));
  }

  /** The pages that fit a query, best first. */
  findPages(
    typed: string,
    scope: { projectId?: string; resourceId?: string } = {},
  ): Array<{ resourceId: string; pageNum: number }> {
    const text = typed.trim();
    if (!text) return [];
    const pages = this.db
      .prepare(
        `SELECT pt.rowid AS id, pt.resource_id, pt.page_num
         FROM resources r
         CROSS JOIN page_texts pt ON pt.resource_id = r.id
         WHERE r.project_id = coalesce(?, r.project_id) AND r.id = coalesce(?, r.id)`,
      )
      .all(scope.projectId ?? null, scope.resourceId ?? null) as Array<{
      id: number;
      resource_id: string;
      page_num: number;
    }>;
    const all = this.db.prepare('SELECT count(*) AS count FROM page_texts').get() as {
      count: number;
    };
    const query = parseSearchQuery(typed);
    // Naming most of the pages there are takes longer than it saves.
    const among = pages.length * 2 < all.count ? pages.map(({ id }) => id) : undefined;
    const fits = query.length > 0 ? this.search.pages(query, among) : this.pagesWithSymbols(text);
    return pages
      .flatMap(({ id, resource_id: resourceId, page_num: pageNum }) => {
        const fit = fits.get(id);
        return fit ? [{ resourceId, pageNum, ...fit }] : [];
      })
      .toSorted((a, b) => compareFit(a, b) || a.pageNum - b.pageNum)
      .map(({ resourceId, pageNum }) => ({ resourceId, pageNum }));
  }

  /** The text on a page around the best match of a query. */
  pageExcerpt(resourceId: string, pageNum: number, typed: string, maxChars?: number): string {
    const content = this.getPageText(resourceId, pageNum) ?? '';
    const query = parseSearchQuery(typed);
    if (query.length > 0) {
      const words = searchWords(content);
      const anywhere = findSearchMatches(content, query, words);
      // The running header repeats the chapter's title: anything under it says more.
      const from = content.search(/[\r\n]/) + 1;
      const body = content.slice(from);
      const bodyWords = words
        .filter(({ start }) => start >= from)
        .map((word) => ({ ...word, start: word.start - from, end: word.end - from }));
      const inBody = findSearchMatches(body, query, bodyWords);
      return inBody && anywhere && inBody.spread <= anywhere.spread
        ? excerptAt(body, inBody.best.start, maxChars, bodyWords)
        : excerptAt(content, anywhere?.best.start ?? 0, maxChars, words);
    }
    return excerptAt(content, Math.max(0, content.indexOf(typed.trim())), maxChars);
  }

  /** The best pages for a query with the text around it, for the tutor's `search_pages`. */
  searchPages(
    typed: string,
    limit = 10,
    scope?: { projectId?: string; resourceId?: string },
  ): PageSearchHit[] {
    return this.findPages(typed, scope)
      .slice(0, limit)
      .map(({ resourceId, pageNum }) => ({
        resourceId,
        pageNum,
        excerpt: this.pageExcerpt(resourceId, pageNum, typed, TOOL_EXCERPT_CHARS),
      }));
  }

  // --- What the tutor was sent from the PDFs ---

  addPageRead(input: {
    sha256: string | null;
    pageNum: number | null;
    threadId: string;
    turnId: string | null;
    tokens: number;
  }): number {
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO page_reads (sha256, page_num, thread_id, turn_id, tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.sha256,
        input.pageNum,
        input.threadId,
        input.turnId,
        input.tokens,
        new Date().toISOString(),
      );
    return Number(lastInsertRowid);
  }

  /** Keeps what a read cost, but not that its page was read. */
  forgetReadPage(readId: number): void {
    this.db.prepare('UPDATE page_reads SET page_num = NULL WHERE id = ?').run(readId);
  }

  listReadTokensByTurn(threadId: string): Array<{ turnId: string | null; tokens: number }> {
    const rows = this.db
      .prepare(
        'SELECT turn_id, SUM(tokens) AS tokens FROM page_reads WHERE thread_id = ? GROUP BY turn_id',
      )
      .all(threadId) as Array<{ turn_id: string | null; tokens: number }>;
    return rows.map((r) => ({ turnId: r.turn_id, tokens: Number(r.tokens) }));
  }

  /** The pages of a PDF file that were sent in one chat or in one turn. */
  listPagesRead(sha256: string, where: { threadId: string } | { turnId: string }): Set<number> {
    const [clause, value] =
      'threadId' in where ? ['thread_id = ?', where.threadId] : ['turn_id = ?', where.turnId];
    const rows = this.db
      .prepare(
        `SELECT DISTINCT page_num FROM page_reads
         WHERE sha256 = ? AND page_num IS NOT NULL AND ${clause}`,
      )
      .all(sha256, value) as Array<{ page_num: number }>;
    return new Set(rows.map((r) => Number(r.page_num)));
  }

  /** Over all pages with text: the first ones of a book, which an import looks at, are often short. */
  averagePageChars(resourceId: string): number | null {
    const row = this.db
      .prepare('SELECT avg(length(content)) AS chars FROM page_texts WHERE resource_id = ?')
      .get(resourceId) as { chars: number | null };
    return row.chars;
  }

  getSamplePageTexts(resourceId: string, limit = 3): Array<{ pageNum: number; content: string }> {
    const rows = this.db
      .prepare(
        'SELECT page_num, content FROM page_texts WHERE resource_id = ? ORDER BY page_num ASC LIMIT ?',
      )
      .all(resourceId, limit) as Array<{ page_num: number; content: string }>;
    return rows.map((r) => ({ pageNum: Number(r.page_num), content: r.content }));
  }

  // --- Artifacts ---

  saveArtifact(input: SaveArtifactInput): Artifact {
    const now = new Date().toISOString();
    const id = input.id ?? newArtifactId();
    const parsedPayload = parsePayloadForPrimitive(input.primitive, input.payload);

    this.transaction(() => {
      const existing = this.db
        .prepare('SELECT project_id, primitive, payload_json FROM artifacts WHERE id = ?')
        .get(id) as
        | { project_id: string; primitive: NonThreadPrimitive; payload_json: string }
        | undefined;

      if (existing) {
        if (existing.project_id !== input.projectId) {
          throw new Error(`Artifact "${id}" belongs to a different project`);
        }
        if (existing.primitive !== input.primitive) {
          throw new Error(
            `Cannot overwrite artifact "${id}" primitive "${existing.primitive}" with "${input.primitive}"`,
          );
        }
      }

      const validatedPayload = ArtifactPayloadSchema.parse(
        input.primitive === 'assessment'
          ? withOwnItemIds(parsedPayload as AssessmentPayload)
          : parsedPayload,
      );

      if (existing) {
        this.db
          .prepare(
            `UPDATE artifacts
             SET title = ?,
                 pinned = COALESCE(?, pinned),
                 skill_id = COALESCE(?, skill_id),
                 payload_json = ?,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(
            input.title,
            input.pinned !== undefined ? (input.pinned ? 1 : 0) : null,
            input.skillId ?? null,
            JSON.stringify(validatedPayload),
            now,
            id,
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO artifacts (
              id, project_id, primitive, title, pinned, skill_id, payload_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            input.projectId,
            input.primitive,
            input.title,
            input.pinned ? 1 : 0,
            input.skillId ?? null,
            JSON.stringify(validatedPayload),
            now,
            now,
          );
      }
      if (existing?.primitive === 'assessment') this.quizChanged(id);
    });

    const saved = this.getArtifact(id);
    if (!saved) throw new Error('Failed to load saved artifact');
    return saved;
  }

  getArtifact(artifactId: string): Artifact | null {
    const row = this.db.prepare('SELECT * FROM artifacts WHERE id = ?').get(artifactId) as
      | ArtifactRow
      | undefined;
    return row ? mapArtifactRow(row) : null;
  }

  listArtifacts(filter: {
    projectId: string;
    primitive?: NonThreadPrimitive;
    pinnedOnly?: boolean;
  }): Artifact[] {
    const clauses = ['project_id = ?'];
    const params: Array<string | number> = [filter.projectId];
    if (filter.primitive) {
      clauses.push('primitive = ?');
      params.push(filter.primitive);
    }
    if (filter.pinnedOnly) {
      clauses.push('pinned = 1');
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM artifacts WHERE ${clauses.join(' AND ')} ORDER BY pinned DESC, updated_at DESC, created_at DESC`,
      )
      .all(...params) as unknown as ArtifactRow[];
    return rows.map(mapArtifactRow);
  }

  updateArtifact(input: UpdateArtifactInput): Artifact | null {
    const current = this.getArtifact(input.artifactId);
    if (!current) return null;
    const now = new Date().toISOString();
    let nextPayload =
      input.payload !== undefined
        ? parsePayloadForPrimitive(current.primitive, input.payload)
        : current.payload;
    if (current.primitive === 'assessment' && input.payload !== undefined) {
      nextPayload = withOwnItemIds(nextPayload as AssessmentPayload);
    }
    this.transaction(() => {
      this.db
        .prepare(
          `UPDATE artifacts
           SET title = ?, pinned = ?, payload_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.title ?? current.title,
          input.pinned !== undefined ? (input.pinned ? 1 : 0) : current.pinned ? 1 : 0,
          JSON.stringify(nextPayload),
          now,
          current.id,
        );
      if (current.primitive === 'assessment' && input.payload !== undefined) {
        this.quizChanged(current.id);
      }
    });
    return this.getArtifact(current.id);
  }

  /** What was answered in a quiz stays without it, unless that is to go as well. */
  deleteArtifact(artifactId: string, options: { withAnswers?: boolean } = {}): boolean {
    const artifact = this.getArtifact(artifactId);
    if (!artifact) return false;
    this.transaction(() => {
      if (options.withAnswers) {
        this.db.prepare('DELETE FROM attempts WHERE artifact_id = ?').run(artifactId);
      }
      this.db.prepare('DELETE FROM artifacts WHERE id = ?').run(artifactId);
      if (artifact.primitive === 'assessment') this.questions.dropUnanswered(artifact.projectId);
    });
    return true;
  }

  /**
   * A quiz was saved again. Questions asked before take over what it says about them, and a sitting
   * that is under way follows it: except for the questions already answered, which stay as they were
   * read. Of an answer that isn't marked yet, a corrected answer key counts.
   */
  private quizChanged(artifactId: string): void {
    const quiz = this.getArtifact(artifactId);
    if (quiz?.primitive !== 'assessment') return;
    const { projectId, payload } = quiz;
    for (const item of payload.items) this.questions.improve(projectId, item);

    const [run] = this.listAssessmentRuns(artifactId, 'in_progress');
    if (!run) return;
    const marked = new Set(
      this.listAttempts({ projectId, runId: run.id }).map((attempt) => attempt.itemId),
    );
    /** Its mark is there, or on its way: the question it was given for stays. */
    const isMarked = ({ id }: AssessmentItem) => {
      const check = run.answers[id]?.writtenCheck;
      return marked.has(id) || Boolean(check && check.status !== 'failed');
    };
    const hasAnswer = ({ id }: AssessmentItem) => isAnswered(run.answers[id]);
    const picked = payload.items.filter(({ id }) => !run.itemIds || run.itemIds.includes(id));
    // A retry of questions that are all gone goes on with what the quiz asks now, unless some of
    // them were answered: then it is about those.
    const hasQuestions =
      picked.length > 0 || run.items.some((item) => isMarked(item) || hasAnswer(item));
    const isRetry = run.itemIds !== null && hasQuestions;
    const inQuiz = run.itemIds && hasQuestions ? picked : payload.items;
    const asked = inQuiz.map((item): AskedRef => {
      const before = run.items.find(({ id }) => id === item.id);
      const stays =
        before && (isMarked(before) || (hasAnswer(before) && !readsTheSame(before, item)));
      return stays ? askedAs(before) : this.ask(projectId, item);
    });
    const gone = run.items.filter(
      (item) => !inQuiz.some(({ id }) => id === item.id) && (isMarked(item) || hasAnswer(item)),
    );
    this.setAsked(run.id, [...asked, ...gone.map(askedAs)], isRetry);
  }

  /**
   * Puts the questions of a sitting back that were changed while an answer to them was on its way:
   * the answer is to what they read. Returns the sitting as it is then.
   */
  askAsAnswered(run: AssessmentRun, answers: Record<string, RunAnswer>): AssessmentRun {
    const recorded = this.db.prepare('SELECT 1 FROM attempts WHERE run_id = ? AND item_id = ?');
    const isKept = this.db.prepare('SELECT 1 FROM asked_questions WHERE id = ? AND project_id = ?');
    const back = Object.entries(answers).flatMap(([itemId, answer]): AskedRef[] => {
      const { questionId } = answer;
      const now = run.items.find(({ id }) => id === itemId);
      if (!questionId || !isAnswered(answer) || now?.questionId === questionId) return [];
      if (recorded.get(run.id, itemId) || !isKept.get(questionId, run.projectId)) return [];
      const read = this.questions.get(questionId);
      // They read the same: only its key or rubric was corrected, and that counts.
      return read && !(now && readsTheSame(read, now)) ? [{ itemId, questionId }] : [];
    });
    if (back.length === 0) return run;
    const asked = run.items.map(
      (item) => back.find(({ itemId }) => itemId === item.id) ?? askedAs(item),
    );
    const gone = back.filter(({ itemId }) => !run.items.some(({ id }) => id === itemId));
    this.setAsked(run.id, [...asked, ...gone], run.itemIds !== null);
    return this.getAssessmentRun(run.id) ?? run;
  }

  /** Keeps a question as it is asked now. */
  private ask(projectId: string, item: AssessmentItem): AskedRef {
    return { itemId: item.id, questionId: this.questions.keep(projectId, item) };
  }

  private setAsked(runId: string, asked: readonly AskedRef[], isRetry: boolean): void {
    this.db
      .prepare(
        `UPDATE assessment_runs
         SET asked_json = ?, item_ids_json = CASE WHEN ? THEN item_ids_json END WHERE id = ?`,
      )
      .run(JSON.stringify(asked), isRetry ? 1 : 0, runId);
  }

  // --- Attempts ---

  createAttempt(input: CreateAttemptInput): Attempt {
    const questionId = this.questionOf(input);
    const now = new Date().toISOString();
    const id = `att_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO attempts (
          id, project_id, artifact_id, item_id, response_text,
          is_correct, error_type, score, feedback, created_at, run_id, confidence, hints_used, grading_json, asked_tutor,
          question_id, said_unknown, seconds
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.artifactId,
        input.itemId,
        input.responseText ?? '',
        input.isCorrect === undefined || input.isCorrect === null ? null : input.isCorrect ? 1 : 0,
        input.errorType ?? null,
        input.score ?? null,
        input.feedback ?? '',
        now,
        input.runId,
        input.confidence ?? null,
        input.hintsUsed ?? 0,
        input.grading ? JSON.stringify(AttemptGradingSchema.parse(input.grading)) : null,
        input.askedTutor ? 1 : 0,
        questionId,
        input.saidUnknown ? 1 : 0,
        input.seconds ?? null,
      );
    const row = this.db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) as
      | AttemptRow
      | undefined;
    if (!row) throw new Error('Failed to load created attempt');
    return mapAttemptRow(row);
  }

  /** What an answer was given to: the question as its sitting asks it. */
  private questionOf({ runId, itemId }: CreateAttemptInput): string {
    const run = this.db
      .prepare('SELECT asked_json FROM assessment_runs WHERE id = ?')
      .get(runId) as Pick<AssessmentRunRow, 'asked_json'> | undefined;
    const asked = run && (JSON.parse(run.asked_json) as AskedRef[]);
    const question = asked?.find((ref) => ref.itemId === itemId);
    if (!question) throw new Error(`Question not found in this sitting: ${itemId}`);
    return question.questionId;
  }

  getAttempt(attemptId: string): Attempt | null {
    const row = this.db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId) as
      | AttemptRow
      | undefined;
    return row ? mapAttemptRow(row) : null;
  }

  /** Records a grade for a submitted answer (the tutor's, or a failure to get one). */
  updateAttemptGrade(
    attemptId: string,
    grade: {
      isCorrect: boolean | null;
      score: number | null;
      feedback: string;
      errorType: ErrorType | null;
      grading: AttemptGrading;
    },
  ): Attempt | null {
    this.db
      .prepare(
        `UPDATE attempts SET is_correct = ?, score = ?, feedback = ?, error_type = ?, grading_json = ?
         WHERE id = ?`,
      )
      .run(
        grade.isCorrect === null ? null : grade.isCorrect ? 1 : 0,
        grade.score,
        grade.feedback,
        grade.errorType,
        JSON.stringify(AttemptGradingSchema.parse(grade.grading)),
        attemptId,
      );
    return this.getAttempt(attemptId);
  }

  listAttempts(filter: {
    projectId: string;
    artifactId?: string;
    itemId?: string;
    runId?: string;
  }): Attempt[] {
    const clauses = ['project_id = ?'];
    const params: string[] = [filter.projectId];
    if (filter.runId) {
      clauses.push('run_id = ?');
      params.push(filter.runId);
    }
    if (filter.artifactId) {
      clauses.push('artifact_id = ?');
      params.push(filter.artifactId);
    }
    if (filter.itemId) {
      clauses.push('item_id = ?');
      params.push(filter.itemId);
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM attempts WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, rowid DESC`,
      )
      .all(...params) as unknown as AttemptRow[];
    return rows.map(mapAttemptRow);
  }

  /**
   * What the learner still gets wrong: their last answer to a question, of quizzes they still have,
   * the newest first. A question goes by its place in the quiz, so one that was answered right after
   * its wording was corrected is not among them. Neither is what they said they don't know yet.
   */
  listStillWrong(projectId: string, limit: number): Attempt[] {
    const rows = this.db
      .prepare(
        `WITH last_answers AS (
           SELECT *, row_number() OVER (
             PARTITION BY artifact_id, item_id ORDER BY created_at DESC, rowid DESC
           ) AS nth
           FROM attempts WHERE project_id = ? AND is_correct IS NOT NULL
         )
         SELECT a.* FROM last_answers a JOIN artifacts quiz ON quiz.id = a.artifact_id
         WHERE a.nth = 1 AND a.is_correct = 0 AND a.said_unknown = 0
           -- Blanks of a quiz without help say what is new to them, not what they get wrong.
           AND NOT (a.response_text = '' AND quiz.payload_json ->> 'mode' = 'diagnostic')
           -- The same question can be in another quiz.
           AND NOT EXISTS (
             SELECT 1 FROM attempts later WHERE later.question_id = a.question_id
               AND later.is_correct = 1 AND later.created_at > a.created_at)
         ORDER BY a.created_at DESC LIMIT ?`,
      )
      .all(projectId, limit) as unknown as AttemptRow[];
    return rows.map(mapAttemptRow);
  }

  /** How often they got a question wrong as it was asked, in any quiz. */
  timesWrong({ questionId }: Pick<Attempt, 'questionId'>): number {
    const row = this.db
      .prepare(
        `SELECT count(*) AS times FROM attempts
         WHERE question_id = ? AND is_correct = 0 AND said_unknown = 0`,
      )
      .get(questionId) as { times: number };
    return row.times;
  }

  // --- Quiz runs ---

  /**
   * Starts a sitting with the questions as the quiz has them now; an unsubmitted one for the same
   * quiz is dropped (only one is resumable).
   */
  createAssessmentRun(input: {
    projectId: string;
    artifactId: string;
    itemIds: string[] | null;
  }): AssessmentRun {
    const quiz = this.getArtifact(input.artifactId);
    if (quiz?.primitive !== 'assessment') throw new Error(`Not a quiz: ${input.artifactId}`);
    const itemIds = input.itemIds?.length ? input.itemIds : null;
    const items = quiz.payload.items.filter(({ id }) => !itemIds || itemIds.includes(id));
    const now = new Date().toISOString();
    const id = `run_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.transaction(() => {
      this.db
        .prepare("DELETE FROM assessment_runs WHERE artifact_id = ? AND status = 'in_progress'")
        .run(input.artifactId);
      this.db
        .prepare(
          `INSERT INTO assessment_runs (
            id, project_id, artifact_id, status, item_ids_json, asked_json, answers_json,
            elapsed_seconds, created_at, updated_at, submitted_at
          ) VALUES (?, ?, ?, 'in_progress', ?, ?, '{}', 0, ?, ?, NULL)`,
        )
        .run(
          id,
          input.projectId,
          input.artifactId,
          itemIds && JSON.stringify(itemIds),
          JSON.stringify(items.map((item) => this.ask(input.projectId, item))),
          now,
          now,
        );
    });
    const run = this.getAssessmentRun(id);
    if (!run) throw new Error('Failed to load created quiz run');
    return run;
  }

  private runFromRow(row: AssessmentRunRow): AssessmentRun {
    return mapAssessmentRunRow(row, this.questions.of(JSON.parse(row.asked_json) as AskedRef[]));
  }

  getAssessmentRun(runId: string): AssessmentRun | null {
    const row = this.db.prepare('SELECT * FROM assessment_runs WHERE id = ?').get(runId) as
      | AssessmentRunRow
      | undefined;
    return row ? this.runFromRow(row) : null;
  }

  /** Runs of one quiz, newest first. */
  listAssessmentRuns(artifactId: string, status?: AssessmentRunStatus): AssessmentRun[] {
    const rows = (status
      ? this.db
          .prepare(
            'SELECT * FROM assessment_runs WHERE artifact_id = ? AND status = ? ORDER BY created_at DESC, rowid DESC',
          )
          .all(artifactId, status)
      : this.db
          .prepare(
            'SELECT * FROM assessment_runs WHERE artifact_id = ? ORDER BY created_at DESC, rowid DESC',
          )
          .all(artifactId)) as unknown as AssessmentRunRow[];
    return rows.map((row) => this.runFromRow(row));
  }

  /** Answers still being marked, in every project. */
  listPendingAttempts(): Attempt[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM attempts WHERE json_valid(grading_json)
          AND json_extract(grading_json, '$.status') = 'pending' ORDER BY created_at, rowid`,
      )
      .all() as unknown as AttemptRow[];
    return rows.map(mapAttemptRow);
  }

  /** Saves answers while the run is in progress; a submitted run is left as it is. */
  saveAssessmentRunAnswers(
    runId: string,
    answers: Record<string, RunAnswer>,
    elapsedSeconds?: number,
    submit = false,
  ): AssessmentRun | null {
    const current = this.getAssessmentRun(runId);
    if (!current || current.status !== 'in_progress') return current;
    const now = new Date().toISOString();
    // Asking the tutor and a written answer's check are recorded by the server and survive saves
    // that do not know about them. A checked (or checking) written answer is locked as checked.
    const merged: Record<string, RunAnswer> = {};
    for (const [itemId, answer] of Object.entries(answers)) {
      const item = current.items.find(({ id }) => id === itemId);
      merged[itemId] = keepServerOwned(answerTo(item ?? {}, current.answers[itemId]), answer);
    }
    for (const [itemId, answer] of Object.entries(current.answers)) {
      if ((answer.askedTutor || answer.writtenCheck) && !merged[itemId]) merged[itemId] = answer;
    }
    this.db
      .prepare(
        `UPDATE assessment_runs
         SET answers_json = ?, elapsed_seconds = ?, updated_at = ?, status = ?, submitted_at = ?
         WHERE id = ?`,
      )
      .run(
        JSON.stringify(merged),
        Math.max(current.elapsedSeconds, Math.floor(elapsedSeconds ?? 0)),
        now,
        submit ? 'submitted' : 'in_progress',
        submit ? now : null,
        runId,
      );
    return this.getAssessmentRun(runId);
  }

  /** Replaces one answer of a run in progress, as the server decides it (a written check). */
  setRunAnswer(runId: string, itemId: string, answer: RunAnswer): AssessmentRun | null {
    const current = this.getAssessmentRun(runId);
    if (!current || current.status !== 'in_progress') return current;
    this.db
      .prepare('UPDATE assessment_runs SET answers_json = ?, updated_at = ? WHERE id = ?')
      .run(
        JSON.stringify({ ...current.answers, [itemId]: RunAnswerSchema.parse(answer) }),
        new Date().toISOString(),
        runId,
      );
    return this.getAssessmentRun(runId);
  }

  /**
   * Records that the learner asked the tutor about one question of a run in progress. Once their
   * answer is checked, or being graded, it was no help with it.
   */
  markRunQuestionAskedTutor(runId: string, itemId: string): AssessmentRun | null {
    const current = this.getAssessmentRun(runId);
    if (!current || current.status !== 'in_progress') return current;
    const item = current.items.find(({ id }) => id === itemId);
    const before = answerTo(item ?? {}, current.answers[itemId]);
    if (before.askedTutor || before.checked) return current;
    const questionId = before.questionId ?? item?.questionId ?? null;
    const answer: RunAnswer = { ...before, questionId, askedTutor: true };
    this.db
      .prepare('UPDATE assessment_runs SET answers_json = ?, updated_at = ? WHERE id = ?')
      .run(
        JSON.stringify({ ...current.answers, [itemId]: answer }),
        new Date().toISOString(),
        runId,
      );
    return this.getAssessmentRun(runId);
  }

  // --- Mistakes (Error Taxonomy) ---

  /** A mistake with its page. Its topic is the one that goes by the same name. */
  createMistake(input: CreateMistakeInput): { mistake: Mistake; artifact: Artifact } {
    const { projectId, threadId, errorType, topic, contents } = input;
    return this.transaction(() => {
      const artifact = this.saveArtifact(
        SaveArtifactInputSchema.parse({
          projectId,
          primitive: 'mistake',
          title: topic,
          payload: contents,
        }),
      );
      const now = new Date().toISOString();
      const id = `mst_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      this.db
        .prepare(
          `INSERT INTO mistakes (
            id, project_id, artifact_id, thread_id, error_type, topic, topic_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          artifact.id,
          threadId ?? null,
          errorType,
          topic,
          this.topics.idOf(projectId, topic),
          now,
          now,
        );
      return { mistake: this.getMistake(id)!, artifact };
    });
  }

  private mistakeRow(where: 'id' | 'artifact_id', value: string): Mistake | null {
    const row = this.db.prepare(`SELECT * FROM mistakes WHERE ${where} = ?`).get(value) as
      | MistakeRow
      | undefined;
    return row ? mapMistakeRow(row) : null;
  }

  getMistake = (mistakeId: string): Mistake | null => this.mistakeRow('id', mistakeId);
  getMistakeOfPage = (artifactId: string): Mistake | null =>
    this.mistakeRow('artifact_id', artifactId);

  listMistakes(filter: { projectId: string; resolved?: boolean }): Mistake[] {
    const { projectId, resolved } = filter;
    const rows = this.db
      .prepare(
        `SELECT * FROM mistakes WHERE project_id = ? ${resolved === undefined ? '' : 'AND resolved = ?'}
         ORDER BY resolved ASC, updated_at DESC, created_at DESC`,
      )
      .all(projectId, ...(resolved === undefined ? [] : [resolved ? 1 : 0]));
    return (rows as unknown as MistakeRow[]).map(mapMistakeRow);
  }

  updateMistake(
    { mistakeId, resolved }: UpdateMistakeInput,
    by: 'learner' | 'tutor' = 'learner',
  ): Mistake | null {
    const now = new Date().toISOString();
    // Putting it away once more is not putting it away anew.
    this.db
      .prepare(
        `UPDATE mistakes SET resolved = ?, resolved_at = ?, resolved_by = ?,
           times_reopened = times_reopened + ?, updated_at = ?
         WHERE id = ? AND resolved != ?`,
      )
      .run(
        resolved ? 1 : 0,
        resolved ? now : null,
        resolved ? by : null,
        resolved ? 0 : 1,
        now,
        mistakeId,
        resolved ? 1 : 0,
      );
    return this.getMistake(mistakeId);
  }

  /** Its page has the same name, and its topic is the one that goes by it. */
  renameMistake({ id, projectId, artifactId }: Mistake, topic: string): void {
    this.transaction(() => {
      this.updateArtifact({ artifactId, title: topic });
      this.db
        .prepare('UPDATE mistakes SET topic = ?, topic_id = ? WHERE id = ?')
        .run(topic, this.topics.idOf(projectId, topic), id);
    });
  }

  /** The mistake whose page a chat goes on from. */
  getMistakeOfChat({ id, projectId }: Pick<Thread, 'id' | 'projectId'>): Mistake | null {
    const row = this.db
      .prepare(
        `SELECT m.* FROM mistakes m JOIN artifacts a ON a.id = m.artifact_id
         WHERE m.project_id = ? AND a.payload_json ->> 'chatId' = ?`,
      )
      .get(projectId, id) as MistakeRow | undefined;
    return row ? mapMistakeRow(row) : null;
  }

  /** The quizzes made about mistakes of a project, by mistake. */
  listQuizzesOfMistakes(projectId: string): Array<{ artifactId: string; mistakeId: string }> {
    return this.db
      .prepare(
        `SELECT id AS artifactId, payload_json ->> 'mistakeId' AS mistakeId FROM artifacts
         WHERE project_id = ? AND primitive = 'assessment'
           AND payload_json ->> 'mistakeId' IS NOT NULL`,
      )
      .all(projectId) as Array<{ artifactId: string; mistakeId: string }>;
  }

  /** Pages of mistakes whose words were being read when the app closed. */
  listUnreadWords(): Artifact[] {
    const rows = this.db
      .prepare(
        `SELECT id FROM artifacts WHERE primitive = 'mistake'
           AND payload_json ->> '$.check.status' = 'pending'`,
      )
      .all() as Array<{ id: string }>;
    return rows.flatMap(({ id }) => this.getArtifact(id) ?? []);
  }

  // --- Drawings & Image Attachments ---

  insertDrawing(input: {
    projectId: string;
    kind: DrawingKind;
    mimeType: ImageMimeType;
    imagePath: string;
    width: number | null;
    height: number | null;
  }): Drawing {
    const now = new Date().toISOString();
    const id = `drw_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO drawings (
          id, project_id, kind, mime_type, image_path, width, height, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.kind,
        input.mimeType,
        toStoredPath(this.dataDir, input.imagePath),
        input.width,
        input.height,
        now,
      );
    const saved = this.getDrawing(id);
    if (!saved) throw new Error('Failed to load inserted drawing');
    return saved;
  }

  /** One of the project that is in this file, the oldest. */
  drawingAt(projectId: string, imagePath: string): Drawing | null {
    const row = this.db
      .prepare(
        `SELECT * FROM drawings WHERE project_id = ? AND image_path = ? AND kind = 'attachment'
         ORDER BY created_at, id LIMIT 1`,
      )
      .get(projectId, toStoredPath(this.dataDir, imagePath)) as DrawingRow | undefined;
    return row ? mapDrawingRow(row, this.dataDir) : null;
  }

  getDrawing(drawingId: string): Drawing | null {
    const row = this.db.prepare('SELECT * FROM drawings WHERE id = ?').get(drawingId) as
      | DrawingRow
      | undefined;
    return row ? mapDrawingRow(row, this.dataDir) : null;
  }

  getAppSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM app_settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const raw: Record<string, unknown> = {};
    for (const row of rows) {
      // Rows that this version doesn't know are left alone, and an AI that it doesn't know is none.
      if (row.key === 'preferredProviderId') {
        raw.preferredProviderId = parseStoredProviderId(row.value);
      } else if (row.key === 'preferredModels') {
        try {
          const parsedModels: unknown = JSON.parse(row.value);
          if (
            typeof parsedModels === 'object' &&
            parsedModels !== null &&
            !Array.isArray(parsedModels)
          ) {
            const validModels: Partial<Record<ProviderId, string>> = {};
            for (const [key, value] of Object.entries(parsedModels as Record<string, unknown>)) {
              const providerId = parseStoredProviderId(key);
              if (providerId && typeof value === 'string' && value.trim().length > 0) {
                validModels[providerId] = value.trim();
              }
            }
            raw.preferredModels = validModels;
          }
        } catch {
          // Ignore corrupt stored JSON so other settings stay intact.
        }
      } else if (row.key === 'preferredEfforts') {
        const efforts = PreferredEffortsSchema.safeParse(parseJsonOrNull(row.value));
        if (efforts.success) raw.preferredEfforts = efforts.data;
      } else if (row.key === 'favoriteModels') {
        // One of a provider that is gone does not take the others along.
        const favorites = z.array(z.unknown()).safeParse(parseJsonOrNull(row.value));
        raw.favoriteModels = favorites.data?.flatMap(
          (favorite) => FavoriteModelSchema.safeParse(favorite).data ?? [],
        );
      } else if (row.key === 'theme') {
        // Drop unknown stored values per key so one bad row never resets every setting.
        const theme = ThemePreferenceSchema.safeParse(row.value);
        if (theme.success) raw.theme = theme.data;
      } else if (row.key === 'locale') {
        const locale = UiLocalePreferenceSchema.safeParse(row.value);
        if (locale.success) raw.locale = locale.data;
      } else if (row.key === 'spelling') {
        const spelling = SpellingSchema.safeParse(parseJsonOrNull(row.value));
        if (spelling.success) raw.spelling = spelling.data;
      } else if (row.key === 'onboarding') {
        const onboarding = OnboardingSchema.safeParse(row.value);
        if (onboarding.success) raw.onboarding = onboarding.data;
      } else if (row.key === 'plugins') {
        const plugins = PluginSwitchesSchema.safeParse(parseJsonOrNull(row.value));
        if (plugins.success) raw.plugins = plugins.data;
      }
    }
    raw.plugins = { ...(raw.plugins as PluginSwitches | undefined), ...this.addedSwitches() };
    const parsed = AppSettingsSchema.safeParse(raw);
    return parsed.success ? parsed.data : AppSettingsSchema.parse({});
  }

  updateAppSettings(patch: UpdateAppSettingsInput): AppSettings {
    const current = this.getAppSettings();
    const nextPreferred =
      patch.preferredProviderId !== undefined
        ? patch.preferredProviderId
        : current.preferredProviderId;
    const nextModels: Partial<Record<ProviderId, string>> = { ...current.preferredModels };
    if (patch.preferredModels) {
      for (const [key, value] of Object.entries(patch.preferredModels) as Array<
        [ProviderId, string | null | undefined]
      >) {
        if (value === undefined) continue;
        if (value === null || !value.trim()) {
          delete nextModels[key];
        } else {
          nextModels[key] = value.trim();
        }
      }
    }
    // An effort belongs to the model it was chosen with, so a new model alone drops the old one.
    const nextEfforts: Partial<Record<ProviderId, string>> = { ...current.preferredEfforts };
    for (const key of new Set([
      ...Object.keys(patch.preferredModels ?? {}),
      ...Object.keys(patch.preferredEfforts ?? {}),
    ]) as Set<ProviderId>) {
      const effort = patch.preferredEfforts?.[key];
      if (effort) nextEfforts[key] = effort;
      else delete nextEfforts[key];
    }

    const upsert = this.db.prepare(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    upsert.run('preferredProviderId', nextPreferred ?? '');
    upsert.run('preferredModels', JSON.stringify(nextModels));
    upsert.run('preferredEfforts', JSON.stringify(nextEfforts));
    upsert.run('favoriteModels', JSON.stringify(patch.favoriteModels ?? current.favoriteModels));
    upsert.run('theme', patch.theme ?? current.theme);
    upsert.run('locale', patch.locale ?? current.locale);
    const spelling = patch.spelling === undefined ? current.spelling : patch.spelling;
    upsert.run('spelling', JSON.stringify(spelling));
    upsert.run('onboarding', patch.onboarding ?? current.onboarding);
    // Added plugins have a row of their own, and are turned on nowhere else.
    const added = this.addedSwitches();
    const switches = Object.entries({ ...current.plugins, ...patch.plugins });
    const ours = switches.filter(([id]) => !(id in added));
    upsert.run('plugins', JSON.stringify(Object.fromEntries(ours)));
    return this.getAppSettings();
  }

  isPluginOn(pluginId: string): boolean {
    return isPluginOn(this.getAppSettings().plugins, pluginId);
  }

  close(): void {
    this.db.close();
  }
}
