import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { PluginItemClientIdSchema } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { createDuplicatePlugin, PluginItemNode } from './plugin-item.tsx';

function makeSchema() {
  return new Schema({
    nodes: {
      doc: { content: 'block+' },
      paragraph: { group: 'block', content: 'text*' },
      text: { group: 'inline' },
      pluginItem: {
        group: 'block',
        atom: true,
        attrs: {
          pluginId: { default: 'whiteboards' },
          kind: { default: 'board' },
          itemId: { default: null },
          drawingId: { default: null },
          caption: { default: '' },
          height: { default: 520 },
          copyOf: { default: null },
        },
      },
    },
  });
}

describe('createDuplicatePlugin', () => {
  it('re-ids duplicate ids on paste and sets copyOf while keeping the original', () => {
    const schema = makeSchema();
    const original = schema.nodes.pluginItem!.create({
      itemId: 'pi_aaaaaaaaaaaa',
      caption: 'Original',
    });
    const para = schema.nodes.paragraph!.create();
    let state = EditorState.create({
      schema,
      doc: schema.nodes.doc!.create(null, [original, para]),
      plugins: [createDuplicatePlugin()],
    });

    // Paste a copy of the item after the paragraph.
    const pasted = schema.nodes.pluginItem!.create({
      itemId: 'pi_aaaaaaaaaaaa',
      caption: 'Original',
    });
    state = state.apply(state.tr.insert(state.doc.content.size, pasted));

    const items: Array<{ itemId: string | null; copyOf: string | null }> = [];
    state.doc.descendants((node) => {
      if (node.type.name === 'pluginItem') {
        items.push({
          itemId: node.attrs.itemId as string | null,
          copyOf: node.attrs.copyOf as string | null,
        });
      }
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ itemId: 'pi_aaaaaaaaaaaa', copyOf: null });
    expect(items[1]?.copyOf).toBe('pi_aaaaaaaaaaaa');
    expect(items[1]?.itemId).not.toBe('pi_aaaaaaaaaaaa');
    expect(PluginItemClientIdSchema.safeParse(items[1]?.itemId).success).toBe(true);
  });

  it('keeps the same itemId when moving an item inside one document', () => {
    const schema = makeSchema();
    const sketch = schema.nodes.pluginItem!.create({
      itemId: 'pi_bbbbbbbbbbbb',
      caption: 'Move me',
    });
    const p1 = schema.nodes.paragraph!.create();
    const p2 = schema.nodes.paragraph!.create();
    let state = EditorState.create({
      schema,
      doc: schema.nodes.doc!.create(null, [sketch, p1, p2]),
      plugins: [createDuplicatePlugin()],
    });

    // Delete from position 0 and insert at the end in one transaction (drag move / cut+paste).
    const tr = state.tr;
    const node = tr.doc.nodeAt(0)!;
    tr.delete(0, node.nodeSize);
    tr.insert(tr.doc.content.size, node);
    state = state.apply(tr);

    const items: Array<{ itemId: string | null; copyOf: string | null }> = [];
    state.doc.descendants((n) => {
      if (n.type.name === 'pluginItem') {
        items.push({
          itemId: n.attrs.itemId as string | null,
          copyOf: n.attrs.copyOf as string | null,
        });
      }
    });
    expect(items).toEqual([{ itemId: 'pi_bbbbbbbbbbbb', copyOf: null }]);
  });
});

describe('PluginItemNode attribute parseHTML / renderHTML', () => {
  it('writes what the block needs to HTML, but never what it is a copy of', () => {
    const addAttributes = PluginItemNode.config.addAttributes as () => Record<
      string,
      {
        default: unknown;
        parseHTML: (el: { getAttribute: (name: string) => string | null }) => unknown;
        renderHTML: (attrs: Record<string, unknown>) => Record<string, string>;
      }
    >;
    const attrs = addAttributes();
    const fakeEl = (values: Record<string, string>) => ({
      getAttribute: (name: string) => values[name] ?? null,
    });

    expect(attrs.copyOf!.parseHTML(fakeEl({ 'data-copy-of': 'pi_old' }))).toBeNull();
    expect(attrs.copyOf!.renderHTML({ copyOf: 'pi_old' })).toEqual({});

    expect(attrs.pluginId!.parseHTML(fakeEl({ 'data-plugin': 'whiteboards' }))).toBe('whiteboards');
    expect(attrs.kind!.renderHTML({ kind: 'board' })).toEqual({ 'data-kind': 'board' });

    expect(attrs.itemId!.parseHTML(fakeEl({ 'data-item-id': 'pi_123' }))).toBe('pi_123');
    expect(attrs.itemId!.renderHTML({ itemId: 'pi_123' })).toEqual({
      'data-item-id': 'pi_123',
    });

    expect(attrs.drawingId!.parseHTML(fakeEl({ 'data-drawing-id': 'drw_9' }))).toBe('drw_9');
    expect(attrs.drawingId!.renderHTML({ drawingId: 'drw_9' })).toEqual({
      'data-drawing-id': 'drw_9',
    });

    expect(attrs.title!.parseHTML(fakeEl({ 'data-title': 'Sketch' }))).toBe('Sketch');
    expect(attrs.title!.renderHTML({ title: 'Sketch' })).toEqual({ 'data-title': 'Sketch' });

    expect(attrs.caption!.parseHTML(fakeEl({ 'data-caption': 'Diagram' }))).toBe('Diagram');
    expect(attrs.caption!.renderHTML({ caption: 'Diagram' })).toEqual({
      'data-caption': 'Diagram',
    });

    expect(attrs.height!.parseHTML(fakeEl({ 'data-height': '680' }))).toBe(680);
    expect(attrs.height!.renderHTML({ height: 520 })).toEqual({});
    expect(attrs.height!.renderHTML({ height: 680 })).toEqual({ 'data-height': '680' });
  });
});
