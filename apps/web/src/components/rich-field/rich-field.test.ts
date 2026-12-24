import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { markdownToProseMirrorDoc } from '../notes/note-markdown.ts';
import {
  extractRichFieldImage,
  getRichFieldKeyAction,
  isExternalMarkdownUpdate,
  looksLikeMarkdown,
  minRowsToMinHeight,
  resolveToolbarPlacement,
} from './rich-field-helpers.ts';
import {
  buildFieldSlashCommands,
  FIELD_BLOCK_IDS,
  filterSlashCommands,
  FIELD_MENTION_TRIGGER,
  foldForSearch,
  getSlashMenuKeyAction,
  limitMentionResults,
  matchSlashTrigger,
} from './use-field-slash-menu.ts';

function fakeTransfer(opts: { plain?: string; file?: File | null }) {
  const file = opts.file ?? null;
  const items = file
    ? ([
        {
          kind: 'file',
          type: file.type,
          getAsFile: () => file,
        },
      ] as unknown as DataTransferItemList)
    : ([] as unknown as DataTransferItemList);
  const files = (file ? [file] : []) as unknown as FileList;
  return {
    items,
    files,
    getData: (type: string) => (type === 'text/plain' ? (opts.plain ?? '') : ''),
  };
}

describe('minRowsToMinHeight', () => {
  it('defaults to 2 lines and clamps non-positive or invalid values to 1', () => {
    expect(minRowsToMinHeight(undefined)).toBe('calc(2 * 1.625em)');
    expect(minRowsToMinHeight(4)).toBe('calc(4 * 1.625em)');
    expect(minRowsToMinHeight(0)).toBe('calc(1 * 1.625em)');
    expect(minRowsToMinHeight(-3)).toBe('calc(1 * 1.625em)');
    expect(minRowsToMinHeight(Number.NaN)).toBe('calc(2 * 1.625em)');
  });

  it('uses the reading serif line height for the prose variant', () => {
    expect(minRowsToMinHeight(4, 'prose')).toBe('calc(4 * 1.7em)');
  });
});

describe('getRichFieldKeyAction', () => {
  const base = { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false };

  it('submits on Ctrl+Enter and Cmd+Enter when enabled', () => {
    expect(getRichFieldKeyAction({ ...base, ctrlKey: true }, { hasSubmit: true })).toBe('submit');
    expect(getRichFieldKeyAction({ ...base, metaKey: true }, { hasSubmit: true })).toBe('submit');
    expect(getRichFieldKeyAction(base, { hasSubmit: true })).toBeNull();
    expect(getRichFieldKeyAction({ ...base, shiftKey: true }, { hasSubmit: true })).toBeNull();
    expect(
      getRichFieldKeyAction({ ...base, ctrlKey: true }, { hasSubmit: true, disabled: true }),
    ).toBeNull();
    expect(getRichFieldKeyAction({ ...base, ctrlKey: true }, { hasSubmit: false })).toBeNull();
  });

  it('ignores keys while IME is composing', () => {
    expect(
      getRichFieldKeyAction({ ...base, ctrlKey: true, isComposing: true }, { hasSubmit: true }),
    ).toBeNull();
    expect(
      getRichFieldKeyAction({ ...base, ctrlKey: true, keyCode: 229 }, { hasSubmit: true }),
    ).toBeNull();
    expect(
      getRichFieldKeyAction(
        { ...base, key: 'Escape', isComposing: true },
        { hasCancel: true, linkEditing: false },
      ),
    ).toBeNull();
    expect(
      getRichFieldKeyAction(
        { ...base, key: 'Escape', keyCode: 229 },
        { hasCancel: true, linkEditing: false },
      ),
    ).toBeNull();
  });

  it('cancels on Escape only when no bubble-menu link field is open', () => {
    const esc = { ...base, key: 'Escape' };
    expect(getRichFieldKeyAction(esc, { hasCancel: true, linkEditing: false })).toBe('cancel');
    expect(getRichFieldKeyAction(esc, { hasCancel: true, linkEditing: true })).toBeNull();
    expect(getRichFieldKeyAction(esc, { hasCancel: false, linkEditing: false })).toBeNull();
    expect(
      getRichFieldKeyAction({ ...esc, shiftKey: true }, { hasCancel: true, linkEditing: false }),
    ).toBeNull();
    expect(
      getRichFieldKeyAction({ ...esc, altKey: true }, { hasCancel: true, linkEditing: false }),
    ).toBeNull();
  });
});

describe('extractRichFieldImage', () => {
  const png = new File(['abc'], 'paste.png', { type: 'image/png' });

  it('prefers plain text on paste when clipboard also contains an image', () => {
    const transfer = fakeTransfer({ plain: 'copied text', file: png });
    expect(extractRichFieldImage(transfer, { preferText: true })).toBeNull();
  });

  it('extracts an image on paste when plain text is absent or whitespace', () => {
    const transfer = fakeTransfer({ plain: '   ', file: png });
    expect(extractRichFieldImage(transfer, { preferText: true })).toBe(png);
  });

  it('extracts an image on drop even when plain text is present', () => {
    const transfer = fakeTransfer({ plain: 'file.png', file: png });
    expect(extractRichFieldImage(transfer, { preferText: false })).toBe(png);
  });

  it('returns null when no image or no dataTransfer is present', () => {
    const txt = new File(['hi'], 'note.txt', { type: 'text/plain' });
    expect(extractRichFieldImage(fakeTransfer({ file: txt }), { preferText: true })).toBeNull();
    expect(extractRichFieldImage(null, { preferText: true })).toBeNull();
  });
});

describe('isExternalMarkdownUpdate', () => {
  it('detects when incoming value differs from the last emitted Markdown', () => {
    expect(isExternalMarkdownUpdate('**hi**', '**hi**')).toBe(false);
    expect(isExternalMarkdownUpdate('', '**hi**')).toBe(true);
    expect(isExternalMarkdownUpdate('updated', 'original')).toBe(true);
  });
});

describe('resolveToolbarPlacement', () => {
  it('maps false/undefined to null, true/top to top, and bottom to bottom', () => {
    expect(resolveToolbarPlacement(undefined)).toBeNull();
    expect(resolveToolbarPlacement(false)).toBeNull();
    expect(resolveToolbarPlacement(true)).toBe('top');
    expect(resolveToolbarPlacement('top')).toBe('top');
    expect(resolveToolbarPlacement('bottom')).toBe('bottom');
  });
});

describe('matchSlashTrigger', () => {
  it('matches a slash at block start, after whitespace, or after a newline', () => {
    expect(matchSlashTrigger('/')).toEqual({ query: '', offset: 0 });
    expect(matchSlashTrigger('/Eq')).toEqual({ query: 'eq', offset: 0 });
    expect(matchSlashTrigger('hello /li')).toEqual({ query: 'li', offset: 6 });
    expect(matchSlashTrigger('hello /')).toEqual({ query: '', offset: 6 });
    expect(matchSlashTrigger('line1\n/q')).toEqual({ query: 'q', offset: 6 });
    expect(matchSlashTrigger('/inline eq')).toEqual({ query: 'inline eq', offset: 0 });
    expect(matchSlashTrigger('/نص')).toEqual({ query: 'نص', offset: 0 });
  });

  it('ignores slashes inside words, fractions, URLs, or queries longer than 24 chars', () => {
    expect(matchSlashTrigger('1/2')).toBeNull();
    expect(matchSlashTrigger('x/y')).toBeNull();
    expect(matchSlashTrigger('https://example.com')).toBeNull();
    expect(matchSlashTrigger(`/${'a'.repeat(25)}`)).toBeNull();
  });
});

describe('buildFieldSlashCommands and filterSlashCommands', () => {
  it('includes the 7 core field commands and appends host extras only when provided', () => {
    const base = buildFieldSlashCommands({});
    // Listed in the menu's section order (Text, Lists, Math), whatever the order of the ids.
    expect(base.map((c) => c.id)).toEqual([
      'text',
      'quote',
      'bullet',
      'numbered',
      'equation',
      'inline-equation',
      'code',
    ]);
    expect(new Set(base.map((c) => c.id))).toEqual(new Set(FIELD_BLOCK_IDS));

    let sketched = 0;
    let picked = 0;
    const withExtras = buildFieldSlashCommands({
      onSketch: () => {
        sketched += 1;
      },
      onPickImage: () => {
        picked += 1;
      },
    });
    expect(withExtras.map((c) => c.id)).toEqual([
      'text',
      'quote',
      'bullet',
      'numbered',
      'equation',
      'inline-equation',
      'sketch',
      'code',
      'image',
    ]);

    const sketch = withExtras.find((c) => c.id === 'sketch')!;
    const image = withExtras.find((c) => c.id === 'image')!;
    expect(sketch.hint).toBe('Draw a sketch or diagram');
    expect(image.hint).toBe('Attach a photo or image');

    const fakeCtx = { openCitation: () => {}, pickImage: () => {} };
    sketch.run(null as never, fakeCtx);
    image.run(null as never, fakeCtx);
    expect(sketched).toBe(1);
    expect(picked).toBe(1);
  });

  it('ranks label prefix ahead of word prefix, keyword, and substring matches', () => {
    const commands = buildFieldSlashCommands({
      onSketch: () => {},
      onPickImage: () => {},
    });
    expect(filterSlashCommands(commands, '').map((c) => c.id)).toEqual(commands.map((c) => c.id));
    expect(filterSlashCommands(commands, 'eq').map((c) => c.id)).toEqual([
      'equation',
      'inline-equation',
    ]);
    expect(filterSlashCommands(commands, 'draw').map((c) => c.id)).toEqual(['sketch']);
    expect(filterSlashCommands(commands, 'photo').map((c) => c.id)).toEqual(['image']);
    expect(filterSlashCommands(commands, 'list').map((c) => c.id)).toEqual(['bullet', 'numbered']);
    expect(filterSlashCommands(commands, 'zzzz')).toEqual([]);
  });

  it('keeps what is only found by its name out of the menu until it is typed', () => {
    const [first] = buildFieldSlashCommands({});
    const quiz = { ...first!, id: 'quiz', label: 'Check what I know', keywords: 'Quiz' };
    const commands = [first!, { ...quiz, isFoundByName: true }];
    expect(filterSlashCommands(commands, '').map((c) => c.id)).toEqual([first!.id]);
    expect(filterSlashCommands(commands, 'quiz').map((c) => c.id)).toEqual(['quiz']);
  });
});

describe('getSlashMenuKeyAction', () => {
  it('handles navigation, picking, Escape close, Mod+Enter submit/ignore, and IME composition', () => {
    expect(getSlashMenuKeyAction({ key: 'ArrowDown' }, {})).toBe('next');
    expect(getSlashMenuKeyAction({ key: 'ArrowUp' }, {})).toBe('prev');
    expect(getSlashMenuKeyAction({ key: 'Enter' }, { hasSubmit: true })).toBe('pick');
    expect(getSlashMenuKeyAction({ key: 'Tab' }, { hasSubmit: true })).toBe('pick');
    expect(getSlashMenuKeyAction({ key: 'Escape' }, { hasSubmit: true })).toBe('close');

    // Mod+Enter submits when available and enabled; otherwise it is ignored (never runs a command).
    expect(getSlashMenuKeyAction({ key: 'Enter', ctrlKey: true }, { hasSubmit: true })).toBe(
      'submit',
    );
    expect(getSlashMenuKeyAction({ key: 'Enter', metaKey: true }, { hasSubmit: true })).toBe(
      'submit',
    );
    expect(
      getSlashMenuKeyAction({ key: 'Enter', ctrlKey: true }, { hasSubmit: true, disabled: true }),
    ).toBe('ignore');
    expect(getSlashMenuKeyAction({ key: 'Enter', metaKey: true }, { hasSubmit: false })).toBe(
      'ignore',
    );

    // Shift+Enter falls through so ProseMirror can handle line breaks.
    expect(getSlashMenuKeyAction({ key: 'Enter', shiftKey: true }, { hasSubmit: true })).toBeNull();

    // IME composition leaves all keys to the input method.
    expect(
      getSlashMenuKeyAction({ key: 'Enter', isComposing: true }, { hasSubmit: true }),
    ).toBeNull();
    expect(getSlashMenuKeyAction({ key: 'Escape', keyCode: 229 }, { hasSubmit: true })).toBeNull();
    expect(getSlashMenuKeyAction({ key: 'ArrowDown', isComposing: true }, {})).toBeNull();
  });
});

describe('RichField Markdown round-trip', () => {
  it('round-trips typical quiz answer Markdown including math, code, links, lists, and Arabic/RTL text', () => {
    const md = [
      'The derivative is **important**, *smooth*, ~~wrong~~, ==key==, `f(x)`, and see [proof](https://example.com/proof).',
      '',
      'Inline math: $x^2 + 1 = 0$.',
      '',
      '$$',
      '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
      '$$',
      '',
      '- First point',
      '- Second point',
      '',
      '1. Step one',
      '2. Step two',
      '',
      '> Quoted premise',
      '',
      '```ts',
      'const n = 42;',
      '```',
      '',
      'الإجابة: الدالة متصلة عند الصفر.',
    ].join('\n');

    const doc = markdownToProseMirrorDoc(md);
    const out = serializeProseMirrorToMarkdown(doc);

    expect(out).toContain(
      'The derivative is **important**, *smooth*, ~~wrong~~, ==key==, `f(x)`, and see [proof](https://example.com/proof).',
    );
    expect(out).toContain('Inline math: $x^2 + 1 = 0$.');
    expect(out).toContain('$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$');
    expect(out).toContain('- First point\n- Second point');
    expect(out).toContain('1. Step one\n2. Step two');
    expect(out).toContain('> Quoted premise');
    expect(out).toContain('```ts\nconst n = 42;\n```');
    expect(out).toContain('الإجابة: الدالة متصلة عند الصفر.');
  });

  it('preserves full-schema tutor-authored Markdown losslessly without dropping text', () => {
    const md = [
      '#### Deeper Note',
      '',
      '> **Warning:**',
      '> Check domain restrictions.',
      '',
      '- [x] Verify base case',
      '- [ ] Verify inductive step',
      '',
      '| Term | Sign |',
      '| --- | --- |',
      '| a | + |',
      '',
      '---',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      'See [p. 12](fairuz-resource:res_1#page=12).',
      '',
      '![Diagram](fairuz-drawing:drw_1)',
    ].join('\n');

    const doc = markdownToProseMirrorDoc(md);
    const out = serializeProseMirrorToMarkdown(doc);

    expect(out).toContain('#### Deeper Note');
    expect(out).toContain('> **Warning:**\n> Check domain restrictions.');
    expect(out).toContain('- [x] Verify base case\n- [ ] Verify inductive step');
    expect(out).toContain('| Term | Sign |\n| --- | --- |\n| a | + |');
    expect(out).toContain('---');
    expect(out).toContain('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(out).toContain('[p. 12](fairuz-resource:res_1#page=12)');
    expect(out).toContain('![Diagram](fairuz-drawing:drw_1)');
  });
});

describe('chat composer keys and menus', () => {
  const enter = { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false };

  it('sends on plain Enter only where Enter sends, never on Shift+Enter or while composing', () => {
    expect(getRichFieldKeyAction(enter, { hasSubmit: true, enterSubmits: true })).toBe('submit');
    expect(getRichFieldKeyAction(enter, { hasSubmit: true })).toBeNull();
    expect(
      getRichFieldKeyAction({ ...enter, shiftKey: true }, { hasSubmit: true, enterSubmits: true }),
    ).toBeNull();
    expect(
      getRichFieldKeyAction(
        { ...enter, isComposing: true },
        { hasSubmit: true, enterSubmits: true },
      ),
    ).toBeNull();
    // An open menu owns Enter.
    expect(
      getRichFieldKeyAction(enter, { hasSubmit: true, enterSubmits: true, linkEditing: true }),
    ).toBeNull();
  });

  it('opens the @ menu after a space or at the start, not inside an email address', () => {
    expect(matchSlashTrigger('draw on @kern', FIELD_MENTION_TRIGGER)).toEqual({
      query: 'kern',
      offset: 8,
    });
    expect(matchSlashTrigger('@Algèbre l', FIELD_MENTION_TRIGGER)).toEqual({
      query: 'algèbre l',
      offset: 0,
    });
    expect(matchSlashTrigger('mail me@uni', FIELD_MENTION_TRIGGER)).toBeNull();
  });
});

describe('mention menu search and limits', () => {
  const entry = (id: string, label: string, group: string) => ({
    id,
    label,
    hint: '',
    group,
    keywords: '',
    icon: () => null,
    run: () => {},
  });

  it('keeps the @ menu open across dashes, colons and combining marks', () => {
    expect(matchSlashTrigger('see @Chapter 3: Limits', FIELD_MENTION_TRIGGER)?.query).toBe(
      'chapter 3: limits',
    );
    expect(matchSlashTrigger('@self-study', FIELD_MENTION_TRIGGER)?.query).toBe('self-study');
    // Devanagari vowel signs and Arabic harakat are combining marks.
    expect(matchSlashTrigger('@गणित', FIELD_MENTION_TRIGGER)?.query).toBe('गणित');
    expect(matchSlashTrigger('@الْجَبْر', FIELD_MENTION_TRIGGER)?.query).toBe('الْجَبْر');
    expect(matchSlashTrigger('@Re\u0301sume\u0301', FIELD_MENTION_TRIGGER)).not.toBeNull();
  });

  it('matches without accents or vowel marks', () => {
    expect(foldForSearch('Résumé')).toBe('resume');
    expect(foldForSearch('الْجَبْر')).toBe('الجبر');
    const items = [entry('a', 'Résumé de cours', 'Notes'), entry('b', 'الْجَبْر', 'PDFs')];
    expect(filterSlashCommands(items, 'resume').map((c) => c.id)).toEqual(['a']);
    expect(filterSlashCommands(items, 'الجبر').map((c) => c.id)).toEqual(['b']);
  });

  it('shows a few of each kind for a bare @, and the best eight once filtered', () => {
    const many = [
      ...Array.from({ length: 6 }, (_, i) => entry(`p${i}`, `Paper ${i}`, 'PDFs')),
      ...Array.from({ length: 6 }, (_, i) => entry(`n${i}`, `Note ${i}`, 'Notes')),
      entry('s0', 'Saved quiz', 'Saved work'),
    ];
    expect(limitMentionResults(many, '').map((c) => c.id)).toEqual([
      'p0',
      'p1',
      'p2',
      'n0',
      'n1',
      'n2',
      's0',
    ]);
    expect(limitMentionResults(many, 'p')).toHaveLength(8);
  });
});

describe('looksLikeMarkdown', () => {
  it('spots lists, headings, fences, math and inline formatting', () => {
    expect(looksLikeMarkdown('- one\n- two')).toBe(true);
    expect(looksLikeMarkdown('1. first\n2. second')).toBe(true);
    expect(looksLikeMarkdown('## Heading')).toBe(true);
    expect(looksLikeMarkdown('```py\nprint(1)\n```')).toBe(true);
    expect(looksLikeMarkdown('$$\nx^2\n$$')).toBe(true);
    expect(looksLikeMarkdown('so $x^2$ grows')).toBe(true);
    expect(looksLikeMarkdown('it is **bold**')).toBe(true);
    expect(looksLikeMarkdown('so [p. 5](fairuz-resource:book#page=5 "A list is")')).toBe(true);
  });

  it('leaves ordinary text alone', () => {
    expect(looksLikeMarkdown('Just a sentence, with $5 and $10 prices.')).toBe(false);
    expect(looksLikeMarkdown('a - b = c')).toBe(false);
    expect(looksLikeMarkdown('   ')).toBe(false);
  });
});
