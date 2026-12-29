import type { ShownText } from './reader-focus.ts';

export const queryKeys = {
  projects: ['projects'] as const,
  overview: (projectId: string) => ['overview', projectId] as const,
  projectContents: (projectId: string) => ['projectContents', projectId] as const,
  resourcesAll: ['resources'] as const,
  allResources: ['resources'] as const,
  projectOfFile: (fileId: string) => ['projectOfFile', fileId] as const,
  resources: (projectId: string | undefined) => ['resources', projectId ?? null] as const,
  resourceContents: (resourceId: string) => ['resourceContents', resourceId] as const,
  manifest: (resourceId: string | undefined) => ['manifest', resourceId ?? null] as const,
  readingText: (resourceId: string, sha256: string) => ['readingText', resourceId, sha256] as const,
  /** `root` is an address that names the file. */
  readingPart: (root: string, part: number) => ['readingPart', root, part] as const,
  foundInText: (root: string, query: string) => ['foundInText', root, query] as const,
  readPages: (resourceId: string, sha256?: string) =>
    ['readPages', resourceId, ...(sha256 ? [sha256] : [])] as const,
  readPlaces: (resourceId: string, sha256: string, pageNum: number) =>
    ['readPlaces', resourceId, sha256, pageNum] as const,
  openedPages: (resourceId: string | undefined) => ['openedPages', resourceId ?? null] as const,
  pageLabels: (resourceId: string, sha256: string) => ['pageLabels', resourceId, sha256] as const,
  /** Of any passage of a file. */
  passageSpotsOf: (resourceId: string) => ['passageSpots', resourceId] as const,
  passageSpots: (resourceId: string, sha256: string, pageNum: number, text: ShownText) =>
    ['passageSpots', resourceId, sha256, pageNum, text] as const,
  threadsAll: ['threads'] as const,
  threads: (projectId: string | undefined) => ['threads', projectId ?? null] as const,
  threadDetailAll: ['threadDetail'] as const,
  threadDetail: (threadId: string | undefined) => ['threadDetail', threadId ?? null] as const,
  cropsAll: ['crops'] as const,
  crops: (projectId: string | undefined, resourceId: string | undefined) =>
    ['crops', projectId ?? null, resourceId ?? null] as const,
  /** Below the highlights of the project, so that it is asked for again with them. */
  highlightSentences: (projectId: string) => ['crops', projectId, null, 'sentences'] as const,
  /** What is drawn on a file. */
  ink: (resourceId: string) => ['ink', resourceId] as const,
  tutorDrawings: (resourceId: string) => ['tutorDrawings', resourceId] as const,
  addedPlugins: ['addedPlugins'] as const,
  itemsOfPlugins: ['itemsOfPlugins'] as const,
  itemsOfPlugin: (pluginId: string, withData: boolean) =>
    ['itemsOfPlugins', pluginId, { withData }] as const,
  ownData: (pluginId: string) => ['ownData', pluginId] as const,
  pluginItems: (projectId: string | null | undefined) =>
    ['pluginItems', projectId ?? null] as const,
  marginNotes: (projectId: string | null | undefined) =>
    ['marginNotes', projectId ?? null] as const,
  pluginItemOpenings: (itemId: string) => ['pluginItemOpening', itemId] as const,
  pluginItemOpening: (itemId: string, opening: string) =>
    ['pluginItemOpening', itemId, opening] as const,
  itemWords: (itemId: string, updatedAt: string) => ['itemWords', itemId, updatedAt] as const,
  notePagesAll: ['notePages'] as const,
  notePages: (projectId: string | undefined) => ['notePages', projectId ?? null] as const,
  notePageDetail: (notePageId: string | undefined) =>
    ['notePageDetail', notePageId ?? null] as const,
  /** For an editor, which starts from it: another one each time a note is opened. */
  notePageOpening: (notePageId: string | null, opening: string) =>
    ['notePageOpening', notePageId, opening] as const,
  notesBefore: (notePageId: string | undefined) => ['notesBefore', notePageId ?? null] as const,
  noteBefore: (notePageId: string, id: string) => ['noteBefore', notePageId, id] as const,
  notePageAdditions: (notePageId: string | undefined) =>
    ['notePageAdditions', notePageId ?? null] as const,
  /** What is read together with the tutor in a project. */
  guidedReadings: (projectId: string | undefined) => ['guidedReadings', projectId ?? null] as const,
  /** Where the learner is with what they work on, in all projects. */
  workPlaces: ['workPlaces'] as const,
  /** The days that the learner keeps free, for every project. */
  freeDays: ['freeDays'] as const,
  artifactsAll: ['artifacts'] as const,
  artifacts: (projectId: string | undefined) => ['artifacts', projectId ?? null] as const,
  artifactDetail: (artifactId: string | undefined) =>
    ['artifactDetail', artifactId ?? null] as const,
  /** The sitting a quiz shows, or one of its others by `runId`. */
  quizRun: (projectId: string | undefined, artifactId: string | undefined, runId?: string) =>
    ['quizRun', projectId ?? null, artifactId ?? null, ...(runId ? [runId] : [])] as const,
  topics: (projectId: string | undefined) => ['topics', projectId ?? null] as const,
  /** Under `topics`, so that it is asked for again with them. */
  topicRecords: (projectId: string, names: readonly string[]) =>
    ['topics', projectId, 'records', names] as const,
  mistakesAll: ['mistakes'] as const,
  mistakes: (projectId: string | undefined) => ['mistakes', projectId ?? null] as const,
  skills: ['skills'] as const,
  providers: ['providers'] as const,
  providerSetup: ['providerSetup'] as const,
  spellingLanguages: ['spellingLanguages'] as const,
  interfaceSize: ['interfaceSize'] as const,
  office: ['office'] as const,
  backup: ['backup'] as const,
  providerModels: (providerId: string | null) => ['providerModels', providerId] as const,
  settings: ['settings'] as const,
  search: (projectId: string | undefined, query: string) =>
    ['search', projectId ?? null, query] as const,
  pdfSearch: (projectId: string | undefined, resourceId: string | null, query: string) =>
    ['search', projectId ?? null, query, resourceId] as const,
  recentItems: (projectId: string | undefined) => ['recentItems', projectId ?? null] as const,
  pdfFile: (resourceId: string | undefined, sha256: string | undefined) =>
    ['pdfFile', resourceId ?? null, sha256 ?? null] as const,
};
