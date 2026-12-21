import { describe, expect, it } from 'vite-plus/test';
import {
  CreatePluginItemInNoteInputSchema,
  CreatePluginItemInputSchema,
  parsePluginItemHref,
  PLUGIN_ITEM_DATA_MAX_CHARS,
  PluginItemClientIdSchema,
  PluginItemDataSchema,
  pluginItemHref,
  PluginItemSchema,
  UpdatePluginItemInputSchema,
} from './plugin-items.ts';
import { SavePluginToolInputSchema } from './plugin-tools.ts';
import { RpcServerEventSchema } from './rpc.ts';

const item = {
  id: 'pi_1',
  pluginId: 'whiteboards',
  kind: 'board',
  projectId: 'p1',
  title: 'Whiteboard',
  inNote: false,
  notePageId: null,
  signs: [],
  imageDrawingId: null,
  imageStale: false,
  dataVersion: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  learnerUpdatedAt: null,
  tutorChange: null,
  madeInThreadId: null,
};

describe('the items of plugins', () => {
  it('lists items without what is in them', () => {
    expect(PluginItemSchema.parse({ ...item, data: '{"secret":1}' })).toEqual(item);
    expect(PluginItemSchema.parse({ ...item, projectId: null }).projectId).toBeNull();
  });

  it('takes only ids and names it can keep', () => {
    expect(PluginItemClientIdSchema.parse('pi_0123456789ab')).toBe('pi_0123456789ab');
    expect(PluginItemClientIdSchema.parse('pi_0123456789abcdef0123456789abcdef')).toBe(
      'pi_0123456789abcdef0123456789abcdef',
    );
    for (const id of [
      'pi_short',
      'wb_0123456789ab',
      'pi_UPPERCASE123',
      '0123456789ab',
      '../pi_0123456789ab',
    ]) {
      expect(PluginItemClientIdSchema.safeParse(id).success).toBe(false);
    }
    const deck = { pluginId: 'flashcards', kind: 'deck', projectId: 'p1', title: 'Verbs' };
    expect(CreatePluginItemInputSchema.parse(deck)).toEqual({ ...deck, numbered: false });
    // Both end up in links, where a slash or a space would break them.
    for (const wrong of ['', 'Flash Cards', 'a/b', '1st']) {
      expect(CreatePluginItemInputSchema.safeParse({ ...deck, pluginId: wrong }).success).toBe(
        false,
      );
      expect(CreatePluginItemInputSchema.safeParse({ ...deck, kind: wrong }).success).toBe(false);
    }
    expect(
      CreatePluginItemInNoteInputSchema.parse({
        id: 'pi_0123456789ab',
        pluginId: 'whiteboards',
        kind: 'board',
        projectId: 'p1',
        notePageId: 'np_1',
        title: 'Sketch',
        copyOf: 'wb_source',
      }).copyOf,
    ).toBe('wb_source');
  });

  it('saves any JSON object up to the limit, with the version of its format', () => {
    expect(PluginItemDataSchema.safeParse('{"cards":[]}').success).toBe(true);
    for (const wrong of ['[]', 'null', '1', '"text"', '{', '']) {
      expect(PluginItemDataSchema.safeParse(wrong).success).toBe(false);
    }
    const tooLarge = `{"a":"${'x'.repeat(PLUGIN_ITEM_DATA_MAX_CHARS)}"}`;
    expect(PluginItemDataSchema.safeParse(tooLarge).success).toBe(false);

    const update = { itemId: 'pi_1', data: '{}', dataVersion: 1, markdown: null };
    expect(UpdatePluginItemInputSchema.parse(update)).toEqual(update);
    expect(UpdatePluginItemInputSchema.safeParse({ itemId: 'pi_1', data: '{}' }).success).toBe(
      false,
    );
    expect(UpdatePluginItemInputSchema.safeParse({ itemId: 'pi_1', dataVersion: 2 }).success).toBe(
      false,
    );
  });

  it('writes links that name the plugin and the kind, and reads only those', () => {
    const ref = { pluginId: 'whiteboards', kind: 'board', id: 'wb_15e1d553cc5c' };
    expect(pluginItemHref(ref)).toBe('fairuz-item:whiteboards/board/wb_15e1d553cc5c');
    expect(parsePluginItemHref(pluginItemHref(ref))).toEqual(ref);
    expect(parsePluginItemHref(` ${pluginItemHref(ref)} `)).toEqual(ref);
    for (const other of [
      null,
      undefined,
      '',
      'fairuz-item:whiteboards/wb_1',
      'fairuz-item:whiteboards/board/',
      'fairuz-item:whiteboards/board/wb_1/more',
      'fairuz-drawing:wb_1',
      'https://example.com/fairuz-item:a/b/c',
    ]) {
      expect(parsePluginItemHref(other)).toBeNull();
    }
  });

  it('says where a tool of a plugin puts what it made', () => {
    const content = { data: '{"cards":[]}', dataVersion: 1, markdown: null };
    const saving = (target: unknown) =>
      SavePluginToolInputSchema.safeParse({ callId: 'c1', target, content }).success;
    expect(saving({ to: 'item', kind: 'deck', itemId: 'pi_1' })).toBe(true);
    expect(saving({ to: 'item', kind: 'deck', itemId: 'pi_1', learner: content })).toBe(true);
    expect(saving({ to: 'new_item', kind: 'deck', title: 'Verbs' })).toBe(true);
    const note = { to: 'note', kind: 'deck', title: 'Verbs' };
    expect(saving({ ...note, note: { noteTitle: 'Lesson 3' } })).toBe(true);
    expect(saving({ ...note, note: {} })).toBe(false);
    // Whatever the plugin understands goes to it, as the tutor sent it.
    const call = {
      callId: 'c1',
      projectId: 'p1',
      toolName: 'flashcards_add',
      replyId: 'turn_1',
      input: { cards: [1] },
    };
    const event = RpcServerEventSchema.parse({ kind: 'pluginTool.called', call });
    // It is about nothing that is worked on in its chat, unless that is said.
    expect(event).toEqual({ kind: 'pluginTool.called', call: { ...call, work: null } });
  });
});
