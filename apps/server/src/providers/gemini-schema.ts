/**
 * What Gemini takes of a JSON Schema, for `geminiSchemaProblems`. Nothing is sent this way: the apps in
 * between, such as Antigravity and OpenCode, make their own of it.
 * - Removes `additionalProperties` (rejected by Gemini).
 * - Turns a type that may be null (`["string", "null"]`) into Gemini's one type and `nullable`.
 */
function toGeminiToolSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'additionalProperties') continue;
    if (key === 'type' && Array.isArray(value)) {
      out.type = value.find((type) => type !== 'null');
      if (value.includes('null')) out.nullable = true;
      continue;
    }
    if (key === 'properties' && typeof value === 'object' && value !== null) {
      const nextProps: Record<string, unknown> = {};
      for (const [pKey, pVal] of Object.entries(value as Record<string, unknown>)) {
        if (typeof pVal === 'object' && pVal !== null && !Array.isArray(pVal)) {
          nextProps[pKey] = toGeminiToolSchema(pVal as Record<string, unknown>);
        } else {
          nextProps[pKey] = pVal;
        }
      }
      out.properties = nextProps;
      continue;
    }
    if (key === 'items' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
      out.items = toGeminiToolSchema(value as Record<string, unknown>);
      continue;
    }
    out[key] = value;
  }
  return out;
}

/**
 * Of https://ai.google.dev/api/caching#Schema (as of 2026-12). Not `anyOf`, which Anthropic refuses
 * at the top, and not `format`, of which Gemini takes only some: no tool needs them.
 */
const KEYS = new Set([
  // `toGeminiToolSchema` takes it out.
  'additionalProperties',
  'type',
  'description',
  'enum',
  'properties',
  'required',
  'items',
  'nullable',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'pattern',
  'title',
  'default',
]);
const TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object']);

/**
 * What Gemini turns down in the schema of a tool, as `toGeminiToolSchema` makes it. One such tool
 * fails every request it is sent with, whatever the chat is about.
 */
export const geminiSchemaProblems = (schema: Record<string, unknown>): string[] => [
  ...keyProblems(schema, 'input'),
  ...problemsIn(toGeminiToolSchema(schema), 'input'),
];

/** Before the change, which leaves some of it out. */
function keyProblems(schema: unknown, path: string): string[] {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return [];
  const { properties, items, additionalProperties } = schema as {
    properties?: object;
    items?: unknown;
    additionalProperties?: unknown;
  };
  return [
    ...Object.keys(schema).flatMap((key) => (KEYS.has(key) ? [] : [`${path} has \`${key}\``])),
    ...Object.entries(properties ?? {}).flatMap(([name, p]) => keyProblems(p, `${path}.${name}`)),
    ...keyProblems(items, `${path}[]`),
    ...keyProblems(additionalProperties, `${path}.*`),
  ];
}

function problemsIn(schema: unknown, path: string): string[] {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return [`${path} is not a schema`];
  }
  const node = schema as Record<string, unknown>;
  const properties = (node.properties ?? {}) as Record<string, unknown>;
  const { type, enum: choices, required } = node;
  const unknown = (Array.isArray(required) ? required : []).filter(
    (name) => typeof name !== 'string' || !(name in properties),
  );
  return [
    ...(typeof type === 'string' && TYPES.has(type)
      ? []
      : [`${path} has the type ${JSON.stringify(type)}`]),
    ...(choices === undefined ||
    (type === 'string' &&
      Array.isArray(choices) &&
      choices.every((choice) => typeof choice === 'string' && choice !== ''))
      ? []
      : [`${path} has choices that are no text, or empty`]),
    ...unknown.map((name) => `${path} requires ${JSON.stringify(name)}, which it does not have`),
    ...Object.entries(properties).flatMap(([name, p]) => problemsIn(p, `${path}.${name}`)),
    ...(type === 'array' ? problemsIn(node.items, `${path}[]`) : []),
  ];
}
