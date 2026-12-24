import { WEB_SEARCH_TOOL, webPagesOf } from '@fairuz/contracts';
import { z } from 'zod';

const SearchUpdateSchema = z.object({
  update: z.object({
    sessionUpdate: z.enum(['tool_call', 'tool_call_update']),
    toolCallId: z.string(),
    name: z.string().optional().catch(undefined),
    status: z.string().optional().catch(undefined),
    rawInput: z.object({ query: z.string() }).optional().catch(undefined),
    content: z
      .array(
        z
          .object({ content: z.object({ text: z.string() }) })
          .nullable()
          .catch(null),
      )
      .catch([]),
  }),
});

type ToldSearch =
  | { kind: 'tool.call'; callId: string; toolName: string; input: { query: string } }
  | { kind: 'tool.result'; callId: string; output: object; isError: boolean };

/** `## [Title](https://…)`, as OpenCode lists what it found. Antigravity says nothing of it (`1.6.4`). */
const PAGE = /^## \[(.*)\]\((https?:\/\/\S+)\)$/gmu;

/**
 * Reads the updates of a session for searches with the app's own tool `name`, and tells each once its
 * words are there and once it is over.
 */
export function acpWebSearches(name: string, tell: (search: ToldSearch) => void) {
  /** By call, whether its words were told. */
  const running = new Map<string, boolean>();
  return (params: unknown): void => {
    const update = SearchUpdateSchema.safeParse(params).data?.update;
    if (!update) return;
    const { toolCallId: callId, status, rawInput, content } = update;
    if (update.name === name && !running.has(callId)) running.set(callId, false);
    if (!running.has(callId)) return;
    const query = rawInput?.query.trim();
    if (query && !running.get(callId)) {
      running.set(callId, true);
      tell({ kind: 'tool.call', callId, toolName: WEB_SEARCH_TOOL, input: { query } });
    }
    if (status !== 'completed' && status !== 'failed') return;
    if (running.get(callId)) {
      const text = content.map((block) => block?.content.text ?? '').join('\n');
      const found = [...text.matchAll(PAGE)].map(([, title, url]) => ({ title, url }));
      const isError = status === 'failed';
      tell({ kind: 'tool.result', callId, output: { pages: webPagesOf(found) }, isError });
    }
    running.delete(callId);
  };
}
