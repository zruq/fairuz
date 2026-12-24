import { z } from 'zod';

const count = z.number().int().nonnegative().optional();
const TypeSchema = z.enum(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);

/** JSON Schema as far as tools use it. Which words there may be is for each provider to say. */
const InputSchema: z.ZodType = z.lazy(() =>
  z
    .looseObject({
      type: z.union([TypeSchema, z.array(TypeSchema).min(1)]).optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      enum: z.array(z.unknown()).min(1).optional(),
      nullable: z.boolean().optional(),
      properties: z.record(z.string(), InputSchema).optional(),
      required: z.array(z.string()).optional(),
      additionalProperties: z.union([z.boolean(), InputSchema]).optional(),
      items: InputSchema.optional(),
      minItems: count,
      maxItems: count,
      minLength: count,
      maxLength: count,
      minimum: z.number().optional(),
      maximum: z.number().optional(),
      pattern: z
        .string()
        .refine(isPattern, {
          error: ({ input }) =>
            /\\p/i.test(String(input))
              ? 'This is no regular expression. With a `\\p` in it, only what has to be is escaped'
              : 'This is no regular expression',
        })
        .optional(),
    })
    .superRefine(({ properties, required = [] }, ctx) => {
      for (const name of properties ? required.filter((one) => !(one in properties)) : []) {
        const message = `“${name}” is not one of its properties`;
        ctx.addIssue({ code: 'custom', path: ['required'], message });
      }
    }),
);

/**
 * With the flag that knows `\p{L}` and the like. It takes no `\-` or `\'`, which others write, so
 * those go without it, unless they need it: there `\p` would only be a `p`.
 */
function regexOf(pattern: string): RegExp {
  try {
    return new RegExp(pattern, 'u');
  } catch (err) {
    if (/\\p/i.test(pattern)) throw err;
    return new RegExp(pattern);
  }
}

function isPattern(pattern: string): boolean {
  try {
    regexOf(pattern);
    return true;
  } catch {
    return false;
  }
}

/**
 * What is wrong with the description of what a tool takes. A provider refuses a whole request for one
 * that is no JSON Schema, and with it everything the learner asks.
 */
export function problemsOfSchema(schema: unknown): string[] {
  const { error } = InputSchema.safeParse(schema);
  return (error?.issues ?? []).map(
    ({ path, message }) =>
      `its input${path.length > 0 ? ` at ${z.core.toDotPath(path)}` : ''}: ${message}`,
  );
}

/**
 * What is in an object has to be said. A service that holds a model to the description takes no fields
 * named for none allowed, and then `{}` is all that ever arrives. A tool as a whole can take
 * nothing.
 */
export function objectsWithoutFields(schema: unknown, path = 'input'): string[] {
  if (!schema || typeof schema !== 'object') return [];
  const { type, properties = {}, items } = schema as Partial<Description>;
  const fields = Object.entries(properties);
  const isEmpty = path !== 'input' && [type].flat().includes('object') && fields.length === 0;
  return [
    ...(isEmpty ? [`${path} is an object, so name its fields in \`properties\``] : []),
    ...fields.flatMap(([name, field]) => objectsWithoutFields(field, `${path}.${name}`)),
    ...objectsWithoutFields(items, `${path}[]`),
  ];
}

interface Description {
  type: string | string[];
  enum?: unknown[];
  nullable?: boolean;
  properties?: Record<string, Description>;
  required?: string[];
  additionalProperties?: boolean | Description;
  items?: Description;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
}

/**
 * Checks an input against the description of it, one that every provider takes (`problemsOf` of the
 * registry). `z.fromJSONSchema` can't: it does not know `nullable`, nor a pattern with `\p{L}`.
 */
export function checkOf(schema: unknown): z.ZodType {
  const description = schema as Description;
  const kinds = [description.type].flat().map((type) => checkOfType(type, description));
  const [first, ...others] = kinds;
  let check: z.ZodType = others.length > 0 ? z.union(kinds) : first!;
  if (description.enum) {
    const allowed = new Set(description.enum);
    const message = `Has to be one of ${JSON.stringify(description.enum)}`;
    check = check.refine((one) => allowed.has(one), message);
  }
  return description.nullable ? check.nullable() : check;
}

function checkOfType(type: string, description: Description): z.ZodType {
  const { minItems = 0, maxItems = Infinity, minLength = 0, maxLength = Infinity } = description;
  const { minimum = -Infinity, maximum = Infinity, pattern, items } = description;
  switch (type) {
    case 'string': {
      const text = z.string().min(minLength).max(maxLength);
      return pattern === undefined ? text : text.regex(regexOf(pattern));
    }
    case 'number':
      return z.number().min(minimum).max(maximum);
    case 'integer':
      return z.int().min(minimum).max(maximum);
    case 'boolean':
      return z.boolean();
    case 'null':
      return z.null();
    case 'array':
      return z
        .array(items ? checkOf(items) : z.unknown())
        .min(minItems)
        .max(maxItems);
    default:
      return checkOfObject(description);
  }
}

function checkOfObject({ properties = {}, required = [], additionalProperties }: Description) {
  const check = z.object(
    Object.fromEntries(
      Object.entries(properties).map(([name, one]) => {
        const inside = checkOf(one);
        return [name, required.includes(name) ? inside : inside.optional()];
      }),
    ),
  );
  if (additionalProperties === false) return check.strict();
  return typeof additionalProperties === 'object'
    ? check.catchall(checkOf(additionalProperties))
    : check.loose();
}
