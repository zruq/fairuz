import {
  type FinishPluginToolInput,
  PLUGIN_TOOL_TEXT_CHARS,
  PLUGIN_TOOL_TEXT_MAX_CHARS,
  type PluginItem,
  type PluginItemContent,
  type PluginToolCall,
  type PluginToolTarget,
  type RpcServerEvent,
} from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { RpcError } from '../../lib/server-messages.ts';
import { itemServer } from '../../state/plugin-items.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { writeDown } from '../added/errors.ts';
import { changeItem } from '../items/change-item.ts';
import { carriedOver, itemForPlugin } from '../items/item-content.ts';
import { changeOwnData } from '../items/own-data.ts';
import { type SavedPicture, showPicture } from '../items/show-picture.ts';
import type { DataFormat, ItemChange, ToolCore } from '../plugin.ts';
import { allPlugins, isRunning, ownFormat } from '../plugins.ts';

type Answer = FinishPluginToolInput['answer'];

const running = new Map<string, AbortController>();

/** Runs a tool of a plugin that the tutor uses, and tells the server what came of it. */
export function handleToolEvent(
  event: Extract<RpcServerEvent, { kind: 'pluginTool.called' | 'pluginTool.stopped' }>,
  queryClient: QueryClient,
): void {
  if (event.kind === 'pluginTool.stopped') {
    running.get(event.callId)?.abort();
    return;
  }
  const { call } = event;
  const stop = new AbortController();
  running.set(call.callId, stop);
  void runTool(call, stop.signal, queryClient)
    .then((answer) => {
      if (stop.signal.aborted) return;
      return getReadyRpcClient().finishPluginTool({ callId: call.callId, answer });
    })
    // It is gone, or can't take the answer. Then it is told, or the reply would wait for nothing.
    .catch((err: unknown) => {
      if (!(err instanceof RpcError)) return;
      const error = 'What the tool answered could not be sent.';
      const answer = { ok: false, error } as const;
      return getReadyRpcClient().finishPluginTool({ callId: call.callId, answer });
    })
    .catch(() => undefined)
    .finally(() => running.delete(call.callId));
}

async function runTool(
  call: PluginToolCall,
  signal: AbortSignal,
  queryClient: QueryClient,
): Promise<Answer> {
  const { toolName, projectId } = call;
  const plugin = allPlugins().find(({ id, tools }) => isRunning(id) && tools?.[toolName]);
  const tool = plugin?.tools?.[toolName];
  if (!plugin || !tool) return { ok: false, error: `This window has no tool ${toolName}.` };
  let isUsed = false;
  const useOnce = () => {
    if (isUsed) throw new Error('A tool changes one thing in a call.');
    isUsed = true;
  };
  const save = (format: DataFormat, target: PluginToolTarget, content: PluginItemContent) =>
    saveForCall(call, signal, queryClient, format, target, content);
  let picture: Promise<SavedPicture> = Promise.resolve({ id: null });
  const core: ToolCore = {
    projectId,
    signal,
    next: { replyId: call.replyId, work: call.work },
    change: async (target, change) => {
      useOnce();
      const kind = plugin.items?.[target.kind];
      const { item, after } = await changeItem(queryClient, plugin, target, change as ItemChange, {
        who: 'tutor',
        projectId,
        save: (to, content) => save(kind!, to, content),
      });
      picture = showPicture(queryClient, item, kind!, after);
      return itemForPlugin(item);
    },
    changeOwnData: async (change) => {
      useOnce();
      // That is where the learner sees it, and where they can undo it.
      if (!plugin.page) throw new Error(`${plugin.id} needs a page for a tool to change its data.`);
      await changeOwnData(queryClient, plugin, change as ItemChange, (content) =>
        save(ownFormat(plugin), { to: 'own_data' }, content),
      );
    },
  };
  try {
    const answer = await tool.run(call.input, core);
    const said = typeof answer === 'string' ? { text: answer } : answer;
    if (typeof said?.text !== 'string') throw new TypeError(`${toolName} answered with no text.`);
    if (said.picture) picture = savedPicture(queryClient, projectId, said.picture);
    const { id, problem } = await picture;
    return {
      ok: true,
      // The server cuts it to what this tool may say.
      text: said.text.slice(0, PLUGIN_TOOL_TEXT_MAX_CHARS),
      isCut: said.text.length > PLUGIN_TOOL_TEXT_MAX_CHARS,
      imageDrawingId: id,
      ...(problem ? { pictureProblem: problem.slice(0, PLUGIN_TOOL_TEXT_CHARS) } : {}),
    };
  } catch (err) {
    if (!signal.aborted) {
      console.warn(`[fairuz] ${toolName} did not work:`, err);
      writeDown(err, { pluginId: plugin.id });
    }
    return { ok: false, error: errorText(err).slice(0, PLUGIN_TOOL_TEXT_CHARS) };
  }
}

/** The text is worth something without it, and the tutor is told why no picture came along. */
async function savedPicture(
  queryClient: QueryClient,
  projectId: string,
  picture: Blob,
): Promise<SavedPicture> {
  try {
    return { id: await itemServer(queryClient, projectId).savePicture!(picture) };
  } catch (err) {
    console.warn('[fairuz] the picture of a tool could not be saved:', err);
    return { id: null, problem: errorText(err) };
  }
}

/** For the tutor, which reads English and can correct what it sent. */
function errorText(err: unknown): string {
  if (err instanceof z.ZodError) return `The input is not right.\n${z.prettifyError(err)}`;
  // Worded for the learner, in their language. The server tells the tutor why it refused something.
  if (err instanceof RpcError) return err.notice.detail ?? err.notice.code;
  return err instanceof Error ? err.message : String(err);
}

/** Saves what a call made, under the name of the call: the server refuses it once nobody waits. */
async function saveForCall(
  { callId, projectId }: PluginToolCall,
  signal: AbortSignal,
  queryClient: QueryClient,
  format: DataFormat,
  target: PluginToolTarget,
  content: PluginItemContent,
): Promise<PluginItem> {
  signal.throwIfAborted();
  const client = getReadyRpcClient();
  try {
    let saved = await client.savePluginTool({ callId, target, content });
    if (saved.later && (target.to === 'item' || target.to === 'own_data')) {
      // What the learner did after an earlier change of this reply stays when they undo the reply.
      const before = carriedOver(format, saved.later) ?? 'as_it_was';
      saved = await client.savePluginTool({ callId, target: { ...target, before }, content });
    }
    if (saved.later) throw new Error('This could not be saved.');
    return saved.item;
  } catch (err) {
    if (err instanceof RpcError) throw err;
    // Its answer was lost, and it may be saved.
    if (target.to === 'item') {
      const now = await client.getPluginItem(target.itemId).catch(() => null);
      if (now?.data === content.data) return now.item;
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.pluginItems(projectId) });
    throw err;
  }
}
