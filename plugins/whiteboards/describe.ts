import type { ItemData } from 'fairuz';
import { TUTOR_GROUP } from './placement';

/** What the tutor reads of a drawing: shapes, labels and arrows. It sees the rest in the picture. */

const MAX_ITEMS = 150;
const MAX_TEXT_CHARS = 300;
const MAX_CHARS = 12_000;

interface SceneElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  containerId: string | null;
  name: string | null;
  groupIds: string[];
  startBinding: { elementId?: string } | null;
  endBinding: { elementId?: string } | null;
}

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Whether a board can show it: Excalidraw waits without an end for elements that are none. */
export const isDrawing = ({ elements }: ItemData): boolean =>
  Array.isArray(elements) && elements.every((el) => typeof el === 'object' && el !== null);

function readElements(data: ItemData): SceneElement[] {
  if (!Array.isArray(data.elements)) return [];
  const elements: SceneElement[] = [];
  for (const item of data.elements as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const el = item as Record<string, unknown>;
    if (el.isDeleted === true || typeof el.id !== 'string' || typeof el.type !== 'string') continue;
    elements.push({
      id: el.id,
      type: el.type,
      x: num(el.x),
      y: num(el.y),
      width: num(el.width),
      height: num(el.height),
      text: str(el.originalText) ?? str(el.text),
      containerId: str(el.containerId) ?? null,
      name: str(el.name) ?? null,
      groupIds: Array.isArray(el.groupIds)
        ? el.groupIds.filter((id) => typeof id === 'string')
        : [],
      startBinding: (el.startBinding as SceneElement['startBinding']) ?? null,
      endBinding: (el.endBinding as SceneElement['endBinding']) ?? null,
    });
  }
  return elements;
}

export const isBoardEmpty = (data: ItemData) => readElements(data).length === 0;

function quote(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return JSON.stringify(line.length > MAX_TEXT_CHARS ? `${line.slice(0, MAX_TEXT_CHARS)}…` : line);
}

const SHAPE_TYPES = new Set(['rectangle', 'ellipse', 'diamond']);
const LINEAR_TYPES = new Set(['arrow', 'line']);

/** One line per element, in reading order. Each has a short name (`#1`), for arrows to refer to. */
export function describeBoard(data: ItemData): string {
  const elements = readElements(data);
  if (elements.length === 0) return 'The board is empty.';
  const byId = new Map(elements.map((el) => [el.id, el]));
  const boundText = new Map<string, string>();
  for (const el of elements) {
    if (el.type === 'text' && el.containerId && el.text) boundText.set(el.containerId, el.text);
  }

  let strokes = 0;
  let images = 0;
  let others = 0;
  const listed: SceneElement[] = [];
  for (const el of elements) {
    if (el.type === 'freedraw') strokes++;
    else if (el.type === 'image') images++;
    else if (el.type === 'text') {
      if (!el.containerId || !byId.has(el.containerId)) listed.push(el);
    } else if (
      SHAPE_TYPES.has(el.type) ||
      LINEAR_TYPES.has(el.type) ||
      el.type === 'frame' ||
      el.type === 'magicframe'
    ) {
      listed.push(el);
    } else others++;
  }
  // Rows of roughly 40 px, then left to right.
  listed.sort((a, b) => Math.round(a.y / 40) - Math.round(b.y / 40) || a.x - b.x);

  const refs = new Map(listed.map((el, i) => [el.id, `#${i + 1}`]));
  const nameOf = (id: string | undefined): string => {
    const target = id === undefined ? undefined : byId.get(id);
    if (!target) return 'nothing';
    const label = target.type === 'text' ? target.text : boundText.get(target.id);
    const ref = refs.get(target.id) ?? '';
    return (label ? `${ref} ${quote(label)}` : `${ref} (unlabelled ${target.type})`).trim();
  };
  const lineOf = (el: SceneElement): string => {
    const ref = refs.get(el.id);
    const at = `at (${Math.round(el.x)}, ${Math.round(el.y)})`;
    const label = boundText.get(el.id);
    const named = label ? ` ${quote(label)}` : '';
    if (SHAPE_TYPES.has(el.type)) {
      return `${ref} ${el.type}${named} ${at}, ${Math.round(el.width)}×${Math.round(el.height)}`;
    }
    if (LINEAR_TYPES.has(el.type)) {
      const from = el.startBinding?.elementId;
      const to = el.endBinding?.elementId;
      return from || to
        ? `${ref} ${el.type} from ${nameOf(from)} to ${nameOf(to)}${label ? `, labelled${named}` : ''}`
        : `${ref} ${el.type}${named} ${at} (not connected)`;
    }
    if (el.type === 'text') return `${ref} text ${quote(el.text ?? '')} ${at}`;
    return `${ref} frame${el.name ? ` ${quote(el.name)}` : ''} ${at}`;
  };

  const lines: string[] = [];
  let size = 0;
  for (const el of listed.slice(0, MAX_ITEMS)) {
    const line = lineOf(el);
    if (size + line.length > MAX_CHARS) break;
    lines.push(line);
    size += line.length + 1;
  }

  const left = listed.length - lines.length;
  const extras = [
    strokes > 0 && `${strokes} freehand stroke(s) (handwriting or sketches)`,
    images > 0 && `${images} image(s)`,
    others > 0 && `${others} other element(s)`,
    left > 0 && `${left} more item(s) not listed`,
  ].filter(Boolean);
  if (extras.length > 0) lines.push(`Also on the board: ${extras.join('; ')}.`);
  // By their ids it can replace them.
  const drawings = new Map<string, string[]>();
  for (const el of elements) {
    const id = el.groupIds.find((group) => group.startsWith(TUTOR_GROUP));
    if (id === undefined) continue;
    const ref = refs.get(el.id);
    drawings.set(id, [...(drawings.get(id) ?? []), ...(ref ? [ref] : [])]);
  }
  for (const [id, shapes] of drawings) {
    lines.push(`You drew ${id}${shapes.length > 0 ? `: ${shapes.join(', ')}` : ''}.`);
  }
  return lines.join('\n');
}
