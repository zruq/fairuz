import { describe, expect, it, onTestFinished } from 'vite-plus/test';
import { replacePlugins } from '../plugins/plugins.ts';
import { whiteboards } from '../plugins/testing/ours.ts';
import { baseToolName, citedBySteps, describeToolCall } from './tool-labels.ts';

describe('tool labels', () => {
  it('strips MCP prefixes', () => {
    expect(baseToolName('mcp__fairuz__read_pdf_page')).toBe('read_pdf_page');
    expect(baseToolName('read_pdf_page')).toBe('read_pdf_page');
  });

  it('describes tool calls in plain language', () => {
    onTestFinished(replacePlugins([whiteboards]));
    expect(describeToolCall('mcp__fairuz__read_pdf_page', { pageNum: 89 })).toBe('Read page 89');
    expect(describeToolCall('search_pages', { query: 'elasticity' })).toBe(
      'Searched your sources for “elasticity”',
    );
    expect(describeToolCall('run_python_sandbox', { code: 'print(1)' })).toBe('Ran a calculation');
    expect(describeToolCall('mcp__fairuz__whiteboards_draw', { mermaid: 'graph TD' })).toBe(
      'Drew on your whiteboard',
    );
    expect(describeToolCall('read_plugin_item', {})).toBe('Viewed an item');
    expect(
      describeToolCall(
        'read_plugin_item',
        {},
        { kind: 'plugin_item', id: 'pi_1', title: 'Forces' },
      ),
    ).toBe('Viewed “Forces”');
    expect(describeToolCall('mcp__fairuz__read_note', {})).toBe('Read your notes');
    expect(describeToolCall('append_to_note', { markdown: 'hi' })).toBe('Added to your notes');
    expect(describeToolCall('append_to_note', { markdown: 'hi', cropId: 'crop_1' })).toBe(
      'Wrote a comment',
    );
    expect(describeToolCall('find_items', { query: 'cosets', kind: 'chat' })).toBe(
      'Searched your chats for “cosets”',
    );
    expect(describeToolCall('find_items', { query: 'cosets' })).toBe(
      'Searched your project for “cosets”',
    );
    expect(describeToolCall('find_items', { kind: 'highlight' })).toBe(
      'Looked through your highlights',
    );
    expect(describeToolCall('mcp__fairuz__read_highlights', {})).toBe('Read your highlights');
    expect(describeToolCall('get_reading_time', {})).toBe('Looked at which pages you had open');
    expect(describeToolCall('update_mistake', { mistakeId: 'm', resolved: true })).toBe(
      'Put a mistake away',
    );
    expect(describeToolCall('update_mistake', { mistakeId: 'm', resolved: false })).toBe(
      'Took a mistake up again',
    );
    expect(describeToolCall('mcp__fairuz__read_chat', { chatId: 'c1' })).toBe('Read another chat');
    expect(describeToolCall('mcp__fairuz__suggest_to_remember', {})).toBe(
      'Suggested something to remember',
    );
    const opened = { kind: 'pdf', id: 'r1', title: 'Artin' } as const;
    expect(describeToolCall('open_item', {}, { ...opened, page: 57 })).toBe(
      'Opened “Artin”, page 57',
    );
    expect(describeToolCall('open_item', {}, { ...opened, page: 57, printedPage: '41' })).toBe(
      'Opened “Artin”, page 41 (PDF page 57)',
    );
    expect(describeToolCall('mcp__fairuz__open_item', {}, opened)).toBe('Opened “Artin”');
    expect(describeToolCall('open_item', { kind: 'pdf', id: 'r1' })).toBe('Opened an item');
    expect(describeToolCall('mcp__fairuz__ask_learner', {})).toBe('Asked you a question');
    const parts = [
      { resourceId: 'a', pageNum: 1, toPage: 40 },
      { resourceId: 'b', pageNum: 5, toPage: 5 },
    ];
    expect(describeToolCall('read_with_helpers', { job: 'List', parts })).toBe(
      'Helpers read 41 pages',
    );
    const helpers = { pages: 38, model: 'Haiku 5.5' };
    expect(describeToolCall('read_with_helpers', { job: 'List', parts }, null, { helpers })).toBe(
      'Helpers read 38 pages (Haiku 5.5)',
    );
    expect(describeToolCall('something_new', {})).toBe('Used a tool');
  });

  it('says how many passages were marked, not how many the tutor asked for', () => {
    const marks = [
      { pageNum: 1, firstWords: 'An offer is' },
      { pageNum: 2, firstWords: 'Not there' },
    ];
    const label = (done?: Parameters<typeof describeToolCall>[3]) =>
      describeToolCall('mark_passages', { resourceId: 'r1', marks, replace: true }, null, done);
    const marked = (...cropIds: string[]) => ({ marked: { resourceId: 'r1', cropIds } });
    expect(label(marked('c1'))).toBe('Marked 1 passage');
    expect(label({ ...marked('c1', 'c2'), unmarked: 4 })).toBe('Marked 2 passages');
    expect(label({ unmarked: 4 })).toBe('Removed marks from a file');
    // Still looking, or found none.
    expect(label()).toBe('Looked for passages to mark');
    expect(label({})).toBe('Looked for passages to mark');
    const said = (done?: Parameters<typeof describeToolCall>[3]) =>
      describeToolCall('comment_on_passages', { resourceId: 'r1' }, null, done);
    expect(said(marked('c1', 'c2'))).toBe('Wrote 2 comments');
    expect(said({ unmarked: 1 })).toBe('Removed comments from a file');
    expect(said()).toBe('Looked for passages to comment on');
  });

  it('ties a live reply to the PDF its saved version will have', () => {
    const search = (output: unknown, isError = false) => ({
      toolName: 'mcp__fairuz__search_pages',
      input: { query: 'cosets' },
      output,
      isError,
    });
    const hits = (...ids: string[]) => ({ hits: ids.map((resourceId) => ({ resourceId })) });
    const read = { toolName: 'read_pdf_page', input: { resourceId: 'b' }, isError: false };
    expect(citedBySteps([search(hits('b'))], 'a')).toBe('b');
    expect(citedBySteps([search(hits('b', 'c'))], 'a')).toBeNull();
    expect(citedBySteps([search(hits()), search(hits('b'), true)], 'a')).toBe('a');
    expect(citedBySteps([search(hits('b', 'c')), read], 'a')).toBe('b');
    // Saved steps carry the PDFs instead of the output.
    const saved = { toolName: 'search_pages', isError: false, foundIn: ['b'] };
    expect(citedBySteps([saved], 'a')).toBe('b');
  });
});
