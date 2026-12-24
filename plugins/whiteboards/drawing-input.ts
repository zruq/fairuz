import { z } from 'zod';

// The tool's description in `plugin.json` says the same.
export const DRAWING_MAX_ELEMENTS = 120;
const DRAWING_LABEL_MAX_CHARS = 1_000;
const DRAWING_MERMAID_MAX_CHARS = 8_000;
const TITLE_MAX_CHARS = 160;
const CAPTION_MAX_CHARS = 120;

/**
 * What the tutor may draw: a small diagram, either as an Excalidraw-style "element skeleton"
 * list or as Mermaid source. Arrows may only bind to elements of the same drawing, so the learner's
 * elements are never touched.
 */

const TitleSchema = z.string().trim().min(1).max(TITLE_MAX_CHARS);
const TOTAL_TEXT_MAX_CHARS = 8_000;

const COORD_LIMIT = 100_000;
const SIZE_LIMIT = 20_000;

const SkeletonCoordSchema = z.number().finite().min(-COORD_LIMIT).max(COORD_LIMIT);
const SkeletonSizeSchema = z.number().finite().min(0).max(SIZE_LIMIT);
const SkeletonIdSchema = z.string().trim().min(1).max(64);
/** A CSS hex colour or a plain colour keyword (`red`, `transparent`); nothing else reaches the canvas. */
const SkeletonColorSchema = z
  .string()
  .trim()
  .max(32)
  .regex(/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,24})$/, 'Use a hex colour like #1e1e1e or a colour name.');
const LabelTextSchema = z.string().trim().min(1).max(DRAWING_LABEL_MAX_CHARS);
const SkeletonFontSizeSchema = z.number().finite().min(8).max(96);

const SkeletonStyleShape = {
  strokeColor: SkeletonColorSchema.optional(),
  backgroundColor: SkeletonColorSchema.optional(),
  fillStyle: z.enum(['solid', 'hachure', 'cross-hatch']).optional(),
  strokeStyle: z.enum(['solid', 'dashed', 'dotted']).optional(),
  strokeWidth: z.number().finite().min(0.5).max(8).optional(),
  opacity: z.number().finite().min(10).max(100).optional(),
};

const SkeletonLabelSchema = z.object({
  text: LabelTextSchema,
  fontSize: SkeletonFontSizeSchema.optional(),
});

const SkeletonShapeSchema = z.object({
  type: z.enum(['rectangle', 'ellipse', 'diamond']),
  id: SkeletonIdSchema.optional(),
  x: SkeletonCoordSchema,
  y: SkeletonCoordSchema,
  width: SkeletonSizeSchema.optional(),
  height: SkeletonSizeSchema.optional(),
  label: SkeletonLabelSchema.optional(),
  ...SkeletonStyleShape,
});

const SkeletonTextSchema = z.object({
  type: z.literal('text'),
  id: SkeletonIdSchema.optional(),
  x: SkeletonCoordSchema,
  y: SkeletonCoordSchema,
  text: LabelTextSchema,
  fontSize: SkeletonFontSizeSchema.optional(),
  textAlign: z.enum(['left', 'center', 'right']).optional(),
  strokeColor: SkeletonColorSchema.optional(),
});

const SkeletonEndpointSchema = z.object({ id: SkeletonIdSchema });
const ArrowheadSchema = z.enum(['arrow', 'triangle', 'dot', 'bar']).nullable();

/**
 * An arrow or line. When both `start` and `end` name shapes of the same drawing, it is
 * routed between their edges, so `x`/`y`/`points` may be left out.
 */
const SkeletonLinearSchema = z.object({
  type: z.enum(['arrow', 'line']),
  id: SkeletonIdSchema.optional(),
  x: SkeletonCoordSchema.default(0),
  y: SkeletonCoordSchema.default(0),
  width: SkeletonSizeSchema.optional(),
  height: SkeletonSizeSchema.optional(),
  /** Points relative to `x`/`y`, starting at [0, 0]. */
  points: z
    .array(z.tuple([SkeletonCoordSchema, SkeletonCoordSchema]))
    .min(2)
    .max(50)
    .optional(),
  start: SkeletonEndpointSchema.optional(),
  end: SkeletonEndpointSchema.optional(),
  label: SkeletonLabelSchema.optional(),
  startArrowhead: ArrowheadSchema.optional(),
  endArrowhead: ArrowheadSchema.optional(),
  ...SkeletonStyleShape,
});

const SKELETON_TYPE_ALIASES: Record<string, string> = {
  rect: 'rectangle',
  square: 'rectangle',
  box: 'rectangle',
  circle: 'ellipse',
  oval: 'ellipse',
  rhombus: 'diamond',
  label: 'text',
};

function normalizeSkeletonType(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (typeof record.type !== 'string') return value;
  const lower = record.type.trim().toLowerCase();
  return { ...record, type: SKELETON_TYPE_ALIASES[lower] ?? lower };
}

export const SkeletonElementSchema = z.preprocess(
  normalizeSkeletonType,
  z.discriminatedUnion('type', [SkeletonShapeSchema, SkeletonTextSchema, SkeletonLinearSchema]),
);
export type SkeletonElement = z.infer<typeof SkeletonElementSchema>;

function skeletonText(el: SkeletonElement): number {
  if (el.type === 'text') return el.text.length;
  return el.label?.text.length ?? 0;
}

/** Element list with bounds that need the whole list: unique ids, bindings, total text. */
export const SkeletonListSchema = z
  .array(SkeletonElementSchema)
  .min(1)
  .max(DRAWING_MAX_ELEMENTS)
  .superRefine((elements, ctx) => {
    const ids = new Map<string, SkeletonElement['type']>();
    elements.forEach((el, index) => {
      if (!el.id) return;
      if (ids.has(el.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'id'],
          message: `Duplicate element id "${el.id}".`,
        });
      }
      ids.set(el.id, el.type);
    });
    elements.forEach((el, index) => {
      if (el.type !== 'arrow' && el.type !== 'line') return;
      for (const side of ['start', 'end'] as const) {
        const ref = el[side];
        if (!ref) continue;
        const target = ids.get(ref.id);
        if (!target) {
          ctx.addIssue({
            code: 'custom',
            path: [index, side, 'id'],
            message: `${side} id "${ref.id}" must name a shape in this same list (the learner's own drawing cannot be connected to).`,
          });
        } else if (target === 'arrow' || target === 'line') {
          ctx.addIssue({
            code: 'custom',
            path: [index, side, 'id'],
            message: `${side} id "${ref.id}" names an ${target}; arrows connect shapes or text.`,
          });
        }
      }
    });
    const total = elements.reduce((sum, el) => sum + skeletonText(el), 0);
    if (total > TOTAL_TEXT_MAX_CHARS) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: `Too much text for one diagram (${total} characters, at most ${TOTAL_TEXT_MAX_CHARS}). Keep diagrams small.`,
      });
    }
  });

const MermaidSchema = z.string().trim().min(1).max(DRAWING_MERMAID_MAX_CHARS);

/** A model sends the list as a JSON string now and then. */
function parsedIfText(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

const InNoteSchema = z
  .object({
    notePageId: z.string().min(1).optional(),
    noteTitle: TitleSchema.optional(),
    caption: z.string().trim().max(CAPTION_MAX_CHARS).optional(),
  })
  .refine((note) => note.notePageId || note.noteTitle, 'Give `notePageId` or `noteTitle`.');

/** What `whiteboards_draw` takes. */
export const DrawInputSchema = z
  .object({
    itemId: z.string().min(1).optional(),
    boardTitle: TitleSchema.optional(),
    inNote: InNoteSchema.optional(),
    replaces: z.string().min(1).optional(),
    elements: z.preprocess(parsedIfText, SkeletonListSchema.optional()),
    mermaid: MermaidSchema.optional(),
  })
  .refine(
    ({ elements, mermaid }) => Boolean(elements) !== Boolean(mermaid),
    'Send either `elements` or `mermaid`, exactly one of them.',
  )
  .refine(
    ({ itemId, boardTitle, inNote }) => [itemId, boardTitle, inNote].filter(Boolean).length <= 1,
    'Say where to draw once: `itemId`, `boardTitle` or `inNote`.',
  )
  .refine(
    ({ inNote, replaces }) => !inNote || !replaces,
    '`replaces` is for a board that is there: give its `itemId`.',
  );
export type DrawInput = z.infer<typeof DrawInputSchema>;
