import { z } from 'zod';

export const WORKBENCH_SEARCH_DEFAULTS = {
  page: 1,
  draftThread: false,
} as const;

/**
 * Paths that name the focused Center Stage tab. A chat tab's thread rides in `chatTab`;
 * `threadId` is the chat at hand, in front or beside what is read.
 */
export const TAB_PATHS = {
  pdf: '/',
  artifact: '/artifact',
  plugin_item: '/item',
  note: '/note',
  chat: '/chat',
  /** A page of the project itself, by its `section`. */
  page: '/overview',
} as const;

/**
 * The pages of a project itself: all there is on one, one for each kind, and what they told the
 * tutor about it. Each opens in a tab like the files and all else, and the first is there when
 * nothing else is.
 */
export const OVERVIEW_SECTIONS = [
  'overview',
  'days',
  'files',
  'chats',
  'highlights',
  'notes',
  'aids',
  'mistakes',
  'about',
] as const;
export type OverviewSection = (typeof OVERVIEW_SECTIONS)[number];

export type TabPath = (typeof TAB_PATHS)[keyof typeof TAB_PATHS];

const OptionalEntityIdSchema = z.string().trim().min(1).optional().catch(undefined);

/**
 * Zod v4 Standard Schema for workspace URL search parameters.
 * Validated directly by TanStack Router without `@tanstack/zod-adapter`.
 */
export const WorkbenchSearchSchema = z.object({
  projectId: OptionalEntityIdSchema,
  resourceId: OptionalEntityIdSchema,
  page: z.number().int().min(1).default(WORKBENCH_SEARCH_DEFAULTS.page).catch(1),
  threadId: OptionalEntityIdSchema,
  chatTab: OptionalEntityIdSchema,
  draftThread: z.boolean().default(WORKBENCH_SEARCH_DEFAULTS.draftThread).catch(false),
  artifactId: OptionalEntityIdSchema,
  itemId: OptionalEntityIdSchema,
  notePageId: OptionalEntityIdSchema,
  /** Which page of the project it is; the overview without one. */
  section: z.enum(OVERVIEW_SECTIONS).optional().catch(undefined),
  /** The one file that the pages of the project are about, for as long as they are. */
  onlyFile: OptionalEntityIdSchema,
  /** The one type of thing shown on a page that has several, such as quizzes among the study aids. */
  onlyType: OptionalEntityIdSchema,
});

export type WorkbenchSearch = z.infer<typeof WorkbenchSearchSchema>;
/** Search params as navigation writes them (defaults may be left out). */
export type WorkbenchSearchInput = z.input<typeof WorkbenchSearchSchema>;

export function parseWorkbenchSearch(raw: Record<string, unknown>): WorkbenchSearch {
  return WorkbenchSearchSchema.parse(raw);
}

/** Pages that take the whole window instead of the project's panes. */
export function isFullPage(pathname: string): boolean {
  return pathname === '/settings' || pluginOfPage(pathname) !== null;
}

/** The pages of Settings, in the order of its menu. The first one is where it opens. */
export const SETTINGS_PAGES = ['general', 'ai', 'plugins', 'shortcuts'] as const;
export type SettingsPageId = (typeof SETTINGS_PAGES)[number];

/** One of ours, or one from outside, which can have the same name. */
export interface PluginRef {
  id: string;
  isAdded: boolean;
}

/** Where in Settings: a page, a part of one, or the page of one plugin. */
export type SettingsPlace = SettingsPageId | keyof typeof PARTS | `plugins/${string}`;

/** Parts of a page with an address of their own, which has it scrolled to. */
const PARTS = { updates: 'general', 'about-you': 'ai' } as const satisfies Record<
  string,
  SettingsPageId
>;

/** The address of it. It stays when the window starts again, as it does to turn a plugin on. */
export const settingsAt = (place?: SettingsPlace) => ({ to: '/settings', hash: place }) as const;

export const pluginInSettings = ({ id, isAdded }: PluginRef): SettingsPlace =>
  `plugins/${isAdded ? 'added/' : ''}${id}`;

export function readSettingsPlace(hash: string): {
  page: SettingsPageId;
  plugin: PluginRef | null;
} {
  const [isPlugin, added, id] = /^plugins\/(added\/)?(.*)$/.exec(hash) ?? [];
  if (isPlugin) return { page: 'plugins', plugin: id ? { id, isAdded: Boolean(added) } : null };
  const page = Object.hasOwn(PARTS, hash) ? PARTS[hash as keyof typeof PARTS] : hash;
  return { page: SETTINGS_PAGES.find((id) => id === page) ?? 'general', plugin: null };
}

/** The address of the page of a plugin. */
export const pluginPage = (pluginId: string) =>
  ({ to: '/plugin/$pluginId', params: { pluginId } }) as const;

/** The plugin whose page is at this address. */
export function pluginOfPage(pathname: string): string | null {
  return /^\/plugin\/([^/]+)$/.exec(pathname)?.[1] ?? null;
}

export function isTabPath(pathname: string): pathname is TabPath {
  return (Object.values(TAB_PATHS) as string[]).includes(pathname);
}
