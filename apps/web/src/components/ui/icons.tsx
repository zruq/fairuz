import type { SVGProps } from 'react';

/**
 * Minimal inline icon set (16px grid, 1.5 stroke, currentColor). Icons are
 * decorative by default; pass `aria-label` and `aria-hidden={false}` when an
 * icon carries meaning on its own.
 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/**
 * `directional` icons point along the reading direction (back/next, undo/redo, a side panel) and
 * are mirrored in right-to-left layouts. Symbols that mean the same either way (play, check,
 * search, refresh, plus/minus, math) are not.
 */
function Icon({
  size = 14,
  directional = false,
  className,
  children,
  ...props
}: IconProps & { directional?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={directional ? `rtl:-scale-x-100 ${className ?? ''}`.trim() : className}
      {...props}
    >
      {children}
    </svg>
  );
}

/** All there is in a project, seen from a distance. */
export function OverviewIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <rect x="2.25" y="2.25" width="4.25" height="5.25" rx="0.75" />
      <rect x="9.5" y="2.25" width="4.25" height="3.25" rx="0.75" />
      <rect x="9.5" y="8.5" width="4.25" height="5.25" rx="0.75" />
      <rect x="2.25" y="10.5" width="4.25" height="3.25" rx="0.75" />
    </Icon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 4.75V8l2.25 1.5" />
    </Icon>
  );
}

/** A field with the caret in it: to change a name. The pen means drawing. */
export function RenameIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.75 4.5H3A1.25 1.25 0 0 0 1.75 5.75v4.5A1.25 1.25 0 0 0 3 11.5h2.75M10.25 4.5H13a1.25 1.25 0 0 1 1.25 1.25v4.5A1.25 1.25 0 0 1 13 11.5h-2.75M8 2.75v10.5M6.5 2.25c.9 0 1.5.2 1.5.75 0-.55.6-.75 1.5-.75M6.5 13.75c.9 0 1.5-.2 1.5-.75 0 .55.6.75 1.5.75" />
    </Icon>
  );
}

/** To save something as a file. */
export function ExportIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 2.5v7.75M4.75 7.25 8 10.5l3.25-3.25M2.75 13.5h10.5" />
    </Icon>
  );
}

/** Books on a shelf: every project there is. */
export function ShelfIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="M2.75 3v10M6 5v8M9.25 3v10M11.75 4.25l2 8.75" />
    </Icon>
  );
}

/** Several files. */
export function FilesIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.5 2.5H6.75A1.25 1.25 0 0 0 5.5 3.75v6A1.25 1.25 0 0 0 6.75 11H12a1.25 1.25 0 0 0 1.25-1.25v-3.5zM9.5 2.5v3.75h3.75" />
      <path d="M2.75 5v7.25A1.25 1.25 0 0 0 4 13.5h6.5" />
    </Icon>
  );
}

export function PinIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 2h4M7 2v4L4.5 8.5V10h7V8.5L9 6V2M8 10v4" />
    </Icon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m4 6 4 4 4-4" />
    </Icon>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="m10 4-4 4 4 4" />
    </Icon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="m6 4 4 4-4 4" />
    </Icon>
  );
}

export function SkipIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="m4.5 4 4 4-4 4M11.5 4v8" />
    </Icon>
  );
}

export function MoreIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="3.5" cy="8" r="0.75" fill="currentColor" />
      <circle cx="8" cy="8" r="0.75" fill="currentColor" />
      <circle cx="12.5" cy="8" r="0.75" fill="currentColor" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 3v10M3 8h10" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Icon>
  );
}

/** The one in front stays, and the ones behind it go. */
export function CloseOthersIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2" y="6.25" width="7.5" height="7.5" rx="1.5" />
      <path d="m10.75 2.25 3 3M13.75 2.25l-3 3" />
    </Icon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m13.5 13.5-3.2-3.2" />
    </Icon>
  );
}

/** The order of a list. */
export function OrderIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="M4.5 3v10M2.5 11l2 2 2-2M9 4h5M9 8h3.5M9 12h2" />
    </Icon>
  );
}

/** Out of sight, to be recalled. */
export function HiddenIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.6 3.7A6.6 6.6 0 0 1 8 3.5c3.6 0 5.8 3 6.5 4.5a9 9 0 0 1-1.6 2.3M4.2 4.9A9 9 0 0 0 1.5 8c.7 1.5 2.9 4.5 6.5 4.5 1.3 0 2.4-.4 3.4-1M2.5 2.5l11 11" />
    </Icon>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.68 3.07 6.85 1.5h2.3l.17 1.57a5.1 5.1 0 0 1 1.23.51l1.24-.99 1.62 1.62-.99 1.24a5.1 5.1 0 0 1 .51 1.23l1.57.17v2.3l-1.57.17a5.1 5.1 0 0 1-.51 1.23l.99 1.24-1.62 1.62-1.24-.99a5.1 5.1 0 0 1-1.23.51l-.17 1.57h-2.3l-.17-1.57a5.1 5.1 0 0 1-1.23-.51l-1.24.99-1.62-1.62.99-1.24a5.1 5.1 0 0 1-.51-1.23L1.5 9.15v-2.3l1.57-.17a5.1 5.1 0 0 1 .51-1.23l-.99-1.24 1.62-1.62 1.24.99a5.1 5.1 0 0 1 1.23-.51Z" />
      <circle cx="8" cy="8" r="2" />
    </Icon>
  );
}

export function NoteIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13.5 9V4A1.5 1.5 0 0 0 12 2.5H4A1.5 1.5 0 0 0 2.5 4v8A1.5 1.5 0 0 0 4 13.5h5z" />
      <path d="M13.5 9H9v4.5M5.5 5.75h5" />
    </Icon>
  );
}

/** A marker, and the ink it leaves. */
export function HighlightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.9 2.1a1.5 1.5 0 0 1 2.1 0l1.65 1.65a1.5 1.5 0 0 1 0 2.1l-4.4 4.4H5.5V6.5z" />
      <path d="M5.5 7.75 3 10.25h2.5M2.5 13.5h11" />
    </Icon>
  );
}

/** A short comment anchored to a PDF highlight (distinct from full Note pages and Chats). */
export function CommentIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 3.5A1.5 1.5 0 0 1 4 2h8a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 12 11H6l-3.5 2.5V3.5Z" />
      <path d="M5.5 5.5h5M5.5 8h3" />
    </Icon>
  );
}

export function ChatIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.18 12.48A5.5 5.5 0 1 0 3.52 9.82L2.25 13.75Z" />
    </Icon>
  );
}

/** The tutor says whether it is right. */
export function TutorChecksIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.18 12.48A5.5 5.5 0 1 0 3.52 9.82L2.25 13.75Z" />
      <path d="m6.25 7.75 1.6 1.6 3-3.45" />
    </Icon>
  );
}

/** Puts something in the chat that is open. */
export function AddToChatIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.18 12.48A5.5 5.5 0 1 0 3.52 9.82L2.25 13.75Z" />
      <path d="M8.5 5v5M6 7.5h5" />
    </Icon>
  );
}

/** A side chat: a line branching into a small chat bubble, like a reply thread. */
export function SideChatIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="M2.25 2v5.5a2 2 0 0 0 2 2h1.5" />
      <path d="M7.75 6h4.5a1.5 1.5 0 0 1 1.5 1.5V11a1.5 1.5 0 0 1-1.5 1.5h-.75l-1.75 1.75V12.5h-2A1.5 1.5 0 0 1 6.25 11V7.5A1.5 1.5 0 0 1 7.75 6Z" />
    </Icon>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 4.5h11M5.75 4.5V3a1 1 0 0 1 1-1h2.5a1 1 0 0 1 1 1v1.5" />
      <path d="m3.75 4.5.55 8.05a1 1 0 0 0 1 .95h5.4a1 1 0 0 0 1-.95l.55-8.05" />
    </Icon>
  );
}

export function SidebarIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <rect x="2" y="2.75" width="12" height="10.5" rx="2" />
      <path d="M6 2.75v10.5" />
    </Icon>
  );
}

export function MinusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 8h9" />
    </Icon>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 13V3.5M4 7.5l4-4 4 4" />
    </Icon>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="4.5" y="4.5" width="7" height="7" rx="1.25" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 3.5 12 8l-6.5 4.5z" />
    </Icon>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 3.5v9M10.5 3.5v9" />
    </Icon>
  );
}

export function SoundIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 6.25v3.5H5L8.5 12.5v-9L5 6.25zM11 6a3 3 0 0 1 0 4M12.75 4a5.75 5.75 0 0 1 0 8" />
    </Icon>
  );
}

export function PaperclipIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 7.5 8.1 12.4a3 3 0 0 1-4.2-4.2l5.3-5.3a2 2 0 0 1 2.8 2.8L6.7 11a1 1 0 0 1-1.4-1.4l4.6-4.6" />
    </Icon>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M2.25 6.75h11.5M5.25 1.75v2.5M10.75 1.75v2.5" />
    </Icon>
  );
}

export function PenIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10.5 3.2a1.6 1.6 0 0 1 2.3 2.3L6 12.3l-3 .7.7-3z" />
      <path d="M9.4 4.3l2.3 2.3" />
    </Icon>
  );
}

/** A drawn line that was put aside, and comes back. */
export function DrawingBackIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 12.5c1.6-3.6 3-3.6 3.6-1.6s2 2 3-.4" />
      <path d="M13.5 9.5a4 4 0 0 0-4-4H5" />
      <path d="M7.2 3 4.7 5.5 7.2 8" />
    </Icon>
  );
}

export function EraserIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.2 13.5 2.6 9.9a1.2 1.2 0 0 1 0-1.7l5.7-5.7a1.2 1.2 0 0 1 1.7 0l3.5 3.5a1.2 1.2 0 0 1 0 1.7l-5.8 5.8z" />
      <path d="M5.4 5.4l5.2 5.2M6.2 13.5h7.3" />
    </Icon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 8.5l3 3 6-7" />
    </Icon>
  );
}

export function QuoteIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 9.5h3v3H3zM3 9.5C3 6.5 4 5 6 4M9.5 9.5h3v3h-3zM9.5 9.5c0-3 1-4.5 3-5.5" />
    </Icon>
  );
}

export function CropIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 1.5v9.5a.5.5 0 0 0 .5.5h9.5M1.5 4.5H11a.5.5 0 0 1 .5.5v9.5" />
    </Icon>
  );
}

export function TextCursorIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 2.5h4M6 13.5h4M8 2.5v11" />
    </Icon>
  );
}

/** New chat: a page with a pen over its corner. */
export function ComposeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7.5 3H4a1.5 1.5 0 0 0-1.5 1.5V12A1.5 1.5 0 0 0 4 13.5h7.5A1.5 1.5 0 0 0 13 12V8.75" />
      <path d="M11.35 2.45a1.4 1.4 0 0 1 2 2l-5.2 5.2-2.6.8.8-2.6z" />
    </Icon>
  );
}

/**
 * The tutor's sign: the nuqta from the Fairuz mark, a square pen dot leaning 32°. Filled, unlike
 * the outline icons, so it reads as the brand's dot and not as a diamond.
 */
export function NuqtaIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.11 12.82 12.82 6.89 6.89 3.18 3.18 9.11z" fill="currentColor" strokeWidth={1} />
    </Icon>
  );
}

/** A PDF tab: a page with a folded corner. */
export function FolderIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 12V4.5a1 1 0 0 1 1-1h2.75l1.5 1.75h4.75a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" />
    </Icon>
  );
}

export function FileIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 1.75H4.5A1.25 1.25 0 0 0 3.25 3v10a1.25 1.25 0 0 0 1.25 1.25h7A1.25 1.25 0 0 0 12.75 13V5.5zM9 1.75V5.5h3.75" />
    </Icon>
  );
}

/** Open to the side: a frame split into two columns. */
export function SplitIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" />
      <path d="M8 2.75v10.5" />
    </Icon>
  );
}

/** Open the chat in a tab: arrows pointing out to two corners. */
export function ExpandIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
    </Icon>
  );
}

export function CollapseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13.5 2.5 9.5 6.5M9.5 3v3.5H13M2.5 13.5l4-4M6.5 13V9.5H3" />
    </Icon>
  );
}

/** Move the chat back beside the reader: a frame with a side panel at its end. */
export function SidePanelIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <rect x="2" y="2.75" width="12" height="10.5" rx="1.5" />
      <path d="M9.75 2.75v10.5" />
      <path d="M11.5 5.5h.75M11.5 7.5h.75" />
    </Icon>
  );
}

/** Slides: a screen on its stand. */
export function SlidesIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M1.75 2.5h12.5M2.75 2.5v7.25A1.25 1.25 0 0 0 4 11h8a1.25 1.25 0 0 0 1.25-1.25V2.5M5.5 14 8 11l2.5 3" />
    </Icon>
  );
}

/** A web page. */
export function GlobeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M1.75 8h12.5M8 1.75c1.8 1.7 2.7 3.8 2.7 6.25S9.8 12.55 8 14.25C6.2 12.55 5.3 10.45 5.3 8S6.2 3.45 8 1.75z" />
    </Icon>
  );
}

/** The reader: an open book. */
export function BookIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 4.5C6.8 3.5 5 3 2.5 3v9c2.5 0 4.3.5 5.5 1.5 1.2-1 3-1.5 5.5-1.5V3C11 3 9.2 3.5 8 4.5zM8 4.5v9" />
    </Icon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </Icon>
  );
}

/** A mistake: a small flag. */
export function FlagIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 14V2.5M3.5 3h8l-1.75 3 1.75 3h-8" />
    </Icon>
  );
}

/** A hint: a small light bulb. */
export function BulbIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 12h4M6.5 14h3M5.75 10.25C4.6 9.4 4 8.25 4 6.75a4 4 0 0 1 8 0c0 1.5-.6 2.65-1.75 3.5V12h-4.5v-1.75Z" />
    </Icon>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" />
    </Icon>
  );
}

/** Words that the tutor marked: its line under them. */
export function MarksIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 4h10M3 7.75h7" strokeOpacity={0.45} />
      <path d="M2.5 12h11" />
    </Icon>
  );
}

/** A quiz: a ticked box. */
export function QuizIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <path d="m5.5 8 1.75 1.75L10.75 6" />
    </Icon>
  );
}

/** A page of a calendar: what is due on a day. */
export function DeadlineIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2.5" y="3" width="11" height="10.5" rx="1.5" />
      <path d="M2.5 6.5h11M5.5 1.75v2.5M10.5 1.75v2.5M5 9h2M5 11h4" />
    </Icon>
  );
}

/** Questions to practice with. */
export function PracticeIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <path d="M6.3 6.4a1.75 1.75 0 1 1 2.55 1.5c-.55.3-.85.6-.85 1.1" />
      <circle cx="8" cy="11" r=".35" fill="currentColor" />
    </Icon>
  );
}

/** An exam against the clock: a stopwatch. */
export function StopwatchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="9" r="5" />
      <path d="M8 9V6.25M6.5 1.75h3M12.25 3.75l1 1" />
    </Icon>
  );
}

/** A guide through a text: a signpost. */
export function SignpostIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="M8 1.75v1.5M8 8v6.25M3 3.25h7.75L13.25 5.6 10.75 8H3z" />
    </Icon>
  );
}

export function PersonIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="5" r="2.75" />
      <path d="M2.75 13.75c.5-2.6 2.5-3.75 5.25-3.75s4.75 1.15 5.25 3.75" />
    </Icon>
  );
}

/* Note editor: formatting and block icons. */

export function BoldIcon(props: IconProps) {
  return (
    <Icon {...props} strokeWidth={1.9}>
      <path d="M4.5 2.75h4.25a2.6 2.6 0 0 1 0 5.2H4.5zM4.5 7.95h5a2.65 2.65 0 0 1 0 5.3h-5z" />
    </Icon>
  );
}

export function ItalicIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.5 2.75h5M4.5 13.25h5M9.75 2.75l-3.5 10.5" />
    </Icon>
  );
}

export function StrikeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 8h11M11 4.5c-.4-1.1-1.6-1.9-3-1.9-1.8 0-3 1-3 2.3 0 .9.5 1.6 1.5 2M5 11.3c.4 1.2 1.6 2.1 3.2 2.1 1.8 0 3.1-1 3.1-2.4 0-.6-.2-1.1-.6-1.5" />
    </Icon>
  );
}

export function CodeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" />
    </Icon>
  );
}

export function CodeBlockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
      <path d="M6 6.5 4.5 8 6 9.5M10 6.5l1.5 1.5-1.5 1.5" />
    </Icon>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.6.6M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.6-.6" />
    </Icon>
  );
}

export function UnlinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8.75 4.25l.6-.6a2.75 2.75 0 0 1 3.9 3.9l-.85.85M7.25 11.75l-.6.6a2.75 2.75 0 0 1-3.9-3.9l.85-.85M2.5 2.5l11 11" />
    </Icon>
  );
}

export function TextIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 4V2.75h10V4M8 2.75v10.5M6 13.25h4" />
    </Icon>
  );
}

/** A heading glyph; `level` draws the small numeral. */
export function HeadingIcon({ level, ...props }: IconProps & { level: 1 | 2 | 3 }) {
  return (
    <Icon {...props}>
      <path d="M2 3.5v9M8 3.5v9M2 8h6" />
      {level === 1 ? <path d="M11.5 7.25 13 6v6.5" /> : null}
      {level === 2 ? (
        <path d="M11 7.25c.3-.8 1-1.25 1.75-1.25.9 0 1.5.6 1.5 1.45 0 1.55-3.25 2.6-3.25 5.05h3.25" />
      ) : null}
      {level === 3 ? (
        <path d="M11 6.5c.3-.35.8-.5 1.4-.5.9 0 1.6.5 1.6 1.4 0 .8-.65 1.3-1.6 1.3.95 0 1.85.5 1.85 1.6 0 1-.85 1.7-1.85 1.7-.65 0-1.2-.2-1.55-.6" />
      ) : null}
    </Icon>
  );
}

export function BulletListIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="M6.5 4h7M6.5 8h7M6.5 12h7" />
      <circle cx="3" cy="4" r=".6" fill="currentColor" />
      <circle cx="3" cy="8" r=".6" fill="currentColor" />
      <circle cx="3" cy="12" r=".6" fill="currentColor" />
    </Icon>
  );
}

export function OrderedListIcon(props: IconProps) {
  return (
    <Icon {...props}>
      {/* From the right, the figures change sides and are still read the same way. */}
      <path d="M6.5 4h7M6.5 8h7M6.5 12h7" className="origin-center rtl:-scale-x-100" />
      <g strokeWidth={1} className="rtl:translate-x-[9.5px]">
        <path d="M2.25 2.75 3.25 2.25v3.5" />
        <path d="M2.25 11.1c.15-.5.55-.85 1.05-.85s.95.35.95.85c0 .85-2 1.3-2 2.65h2" />
      </g>
    </Icon>
  );
}

export function ChecklistIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <g className="rtl:translate-x-[9px]">
        <rect x="1.75" y="2.75" width="3.5" height="3.5" rx=".75" />
        <path d="m2.25 11.75 1.15 1.15 2-2.3" />
      </g>
      <path d="M7.5 4.5h6M7.5 11.75h6" className="origin-center rtl:-scale-x-100" />
    </Icon>
  );
}

export function CalloutIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
      <path d="M4.75 5.75v4.5M7.5 6.5h4M7.5 9.5h2.5" />
    </Icon>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 7.25v3.5" />
      <circle cx="8" cy="5.1" r=".55" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function WarningIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7.13 2.75a1 1 0 0 1 1.74 0l5.2 9a1 1 0 0 1-.87 1.5H2.8a1 1 0 0 1-.87-1.5Z" />
      <path d="M8 6.25v3" />
      <circle cx="8" cy="11.1" r=".55" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function TableIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M1.75 6.25h12.5M1.75 9.75h12.5M6.25 6.25v7M10 6.25v7" />
    </Icon>
  );
}

/** Σ — an equation. */
export function SigmaIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4.5V2.75H3.75L8 8l-4.25 5.25H12V11.5" />
    </Icon>
  );
}

/** An inline equation: √x (x² read as superscript). */
export function InlineMathIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M1.5 9.25l1.75-1 2.25 5 3-10.5h6" />
      <path d="M9.5 6.5l3.75 4.5M13.25 6.5L9.5 11" strokeWidth={1.25} />
    </Icon>
  );
}

export function DiagramIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.25" width="4.5" height="3.5" rx=".75" />
      <rect x="9.75" y="10.25" width="4.5" height="3.5" rx=".75" />
      <path d="M4 5.75v4.25a2 2 0 0 0 2 2h3.75" />
    </Icon>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.75" />
      <circle cx="5.5" cy="6.25" r="1.1" />
      <path d="m2 11.5 3.25-3 2.5 2.25L10.5 8l3.5 3.25" />
    </Icon>
  );
}

export function DividerIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2 8h12M4.5 4h7M4.5 12h7" opacity={0.45} />
      <path d="M2 8h12" />
    </Icon>
  );
}

/** A page of a PDF with a bookmark tab: a citation. */
export function CitePageIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.25" y="1.75" width="9.5" height="12.5" rx="1.25" />
      <path d="M7.25 1.75V7L9 5.5 10.75 7V1.75M5.75 11h4.5" />
    </Icon>
  );
}

/** A sheet with an arrow over its corner: turn it a quarter clockwise. */
export function TurnIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="6" width="6.75" height="7" rx="1.25" />
      <path d="M5.5 3H9a3.5 3.5 0 0 1 3.5 3.5v2" />
      <path d="M10.75 6.75 12.5 8.5l1.75-1.75" />
    </Icon>
  );
}

/** A circular arrow: run again (retry a turn, regenerate a reply). */
export function RetryIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 8a5 5 0 1 1-1.46-3.54" />
      <path d="M13 2.5v3h-3" />
    </Icon>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="m5.5 2.5-3 3 3 3" />
      <path d="M2.75 5.5H9.5a4 4 0 0 1 0 8H7" />
    </Icon>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <Icon directional {...props}>
      <path d="m10.5 2.5 3 3-3 3" />
      <path d="M13.25 5.5H6.5a4 4 0 0 0 0 8H9" />
    </Icon>
  );
}

export function RowAddIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.25" width="12.5" height="6" rx="1.25" />
      <path d="M8 10.75v4M6 12.75h4" />
    </Icon>
  );
}

export function ColumnAddIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="1.75" width="6" height="12.5" rx="1.25" />
      <path d="M10.75 8h4M12.75 6v4" />
    </Icon>
  );
}

export function RowRemoveIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.25" width="12.5" height="6" rx="1.25" />
      <path d="M6 12.75h4" />
    </Icon>
  );
}

export function ColumnRemoveIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="1.75" width="6" height="12.5" rx="1.25" />
      <path d="M10.75 8h4" />
    </Icon>
  );
}

export function TableHeaderIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
      <path d="M1.75 6.25h12.5" />
      <path d="M2.5 3.5h11v2h-11z" fill="currentColor" stroke="none" opacity={0.35} />
    </Icon>
  );
}

/** Outlined by default; `filled` marks a starred item. */
export function StarIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Icon {...props} fill={filled ? 'currentColor' : 'none'}>
      <path d="M8 2l1.85 3.75 4.15.6-3 2.93.7 4.12L8 11.45 4.3 13.4l.7-4.12-3-2.93 4.15-.6z" />
    </Icon>
  );
}
