import { describe, expect, it } from 'vite-plus/test';
import {
  attachmentHref,
  attachmentsAsLabels,
  attachmentsAsWords,
  chatTitleFromMessage,
  citationLink,
  citedPassage,
  citedTextInAddress,
  citedPdf,
  extractAttachmentRefs,
  parseAttachmentHref,
  parseCitationHref,
  standsFor,
  withoutAttachments,
  withoutItems,
  searchHitPdfs,
  extractMentionRefs,
  mentionHref,
  parseMentionHref,
  serializeProseMirrorToMarkdown,
  stepTargetFor,
} from './index.ts';

describe('mentions', () => {
  it('round-trips mention hrefs and rejects other links or kinds', () => {
    const href = mentionHref({ kind: 'plugin_item', id: 'wb 1' });
    expect(href).toBe('fairuz-ref:plugin_item/wb%201');
    expect(parseMentionHref(href)).toEqual({ kind: 'plugin_item', id: 'wb 1' });
    expect(parseMentionHref('fairuz-ref:thread/abc')).toBeNull();
    expect(parseMentionHref('fairuz-ref:pdf/')).toBeNull();
    expect(parseMentionHref('https://example.com')).toBeNull();
  });

  it('extracts distinct mentions in order', () => {
    const md =
      'See [Groups](fairuz-ref:plugin_item/wb1), [p. 3](fairuz-resource:r1#page=3), [Groups](fairuz-ref:plugin_item/wb1) and [Algèbre](fairuz-ref:pdf/r1).';
    expect(extractMentionRefs(md)).toEqual([
      { kind: 'plugin_item', id: 'wb1' },
      { kind: 'pdf', id: 'r1' },
    ]);
  });

  it('ignores mention links inside code and escaped labels', () => {
    const md = [
      'Real: [Board](fairuz-ref:plugin_item/wb1)',
      'Inline `[x](fairuz-ref:pdf/code1)` code',
      '```',
      '[y](fairuz-ref:pdf/code2)',
      '```',
      'Escaped [label\\](fairuz-ref:pdf/esc)',
    ].join('\n');
    expect(extractMentionRefs(md)).toEqual([{ kind: 'plugin_item', id: 'wb1' }]);
  });

  it('serializes mention nodes as links with escaped labels', () => {
    const md = serializeProseMirrorToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Draw on ' },
            {
              type: 'resourceMention',
              attrs: { kind: 'plugin_item', id: 'wb1', label: 'Kernel *proof*' },
            },
            { type: 'text', text: ' please' },
          ],
        },
      ],
    });
    expect(md).toBe('Draw on [Kernel \\*proof\\*](fairuz-ref:plugin_item/wb1) please');
  });

  it('finds what a tool step worked on', () => {
    expect(stepTargetFor('render_pdf_page', { resourceId: 'r1', pageNum: 3 })).toEqual({
      kind: 'pdf',
      id: 'r1',
      page: 3,
    });
    expect(
      stepTargetFor(
        'whiteboards_draw',
        { inNote: { notePageId: 'n1' } },
        {
          item: {
            id: 'wb9',
            plugin: 'whiteboards',
            inNote: { notePageId: 'n1', noteTitle: 'Groups' },
          },
        },
      ),
    ).toEqual({ kind: 'note', id: 'n1' });
    expect(
      stepTargetFor('flashcards_add', {}, { item: { id: 'pi_2', plugin: 'flashcards' } }),
    ).toEqual({ kind: 'plugin_item', id: 'pi_2' });
    expect(stepTargetFor('flashcards_add', { itemId: 'pi_2' }, { error: 'No' })).toBeNull();
    expect(
      stepTargetFor(
        'append_to_note',
        { cropId: 'c1' },
        { structuredContent: { notePage: { id: 'n2' } } },
      ),
    ).toEqual({ kind: 'note', id: 'n2' });
    expect(stepTargetFor('get_quiz_results', { artifactId: 'a1' })).toEqual({
      kind: 'artifact',
      id: 'a1',
    });
    // The result wins: it names the page and the note a sketch is in.
    expect(
      stepTargetFor(
        'open_item',
        { kind: 'pdf', id: 'r1' },
        { opened: { kind: 'pdf', id: 'r1', title: 'Artin', page: 57, pageCount: 300 } },
      ),
    ).toEqual({ kind: 'pdf', id: 'r1', title: 'Artin', page: 57 });
    expect(stepTargetFor('open_item', { kind: 'chat', id: 't1', beside: true })).toEqual({
      kind: 'chat',
      id: 't1',
    });
    expect(stepTargetFor('open_item', { kind: 'settings', id: 'x' })).toBeNull();
    // Only the result knows whether the passage was found, so the input's is not used.
    const passage = { firstWords: 'A group is' };
    const asked = { kind: 'pdf', id: 'r1', page: 4, passage };
    expect(stepTargetFor('open_item', asked)).toEqual({ kind: 'pdf', id: 'r1', page: 4 });
    expect(stepTargetFor('open_item', asked, { opened: asked })).toEqual(asked);
    expect(stepTargetFor('run_python_sandbox', { code: 'x' })).toBeNull();
    expect(stepTargetFor('read_plugin_item', {})).toBeNull();
  });

  it('names the PDF a reply cites only when there is one', () => {
    const pdf = (id: string) => ({ target: { kind: 'pdf', id } }) as const;
    const note = { target: { kind: 'note', id: 'n' } } as const;
    expect(citedPdf([pdf('a'), note, {}, pdf('a')], 'z')).toBe('a');
    expect(citedPdf([pdf('a'), pdf('b')], 'z')).toBeNull();
    expect(citedPdf([note], 'z')).toBe('z');
    // Searches count when nothing was read or opened.
    expect(citedPdf([note, { foundIn: ['a'] }, { foundIn: ['a'] }], 'z')).toBe('a');
    expect(citedPdf([{ foundIn: ['a'] }, { foundIn: ['b'] }], 'z')).toBeNull();
    expect(citedPdf([{ foundIn: [] }], 'z')).toBe('z');
    expect(citedPdf([{ foundIn: ['a', 'b'] }, pdf('b')], 'z')).toBe('b');
  });

  it('lists the PDFs a search found something in', () => {
    const output = { hits: [{ resourceId: 'a' }, { resourceId: 'b' }, { resourceId: 'a' }, null] };
    expect(searchHitPdfs('search_pages', output)).toEqual(['a', 'b']);
    const mcp = { content: [{ type: 'text', text: JSON.stringify(output) }] };
    expect(searchHitPdfs('search_pages', mcp)).toEqual(['a', 'b']);
    expect(searchHitPdfs('search_pages', { hits: [] })).toEqual([]);
    expect(searchHitPdfs('search_pages', 'failed')).toEqual([]);
    expect(searchHitPdfs('read_note', output)).toEqual([]);
  });
});

describe('page citations that name a passage', () => {
  const read = (markdown: string) => {
    const href = /\]\((fairuz-resource:[^()\s]*)\)/.exec(citedTextInAddress(markdown))?.[1];
    return parseCitationHref(href);
  };

  it('are read back as they were written', () => {
    for (const text of [
      'A list is … of numbers',
      'the "smallest" subspace',
      'he said "go"',
      "l'ensemble (fini",
      'costs $5 or $6, see [p. 3] (or `f(x)`)',
      'القائمة هي … من الأعداد',
      'a back\\slash',
      '函数的定义',
    ]) {
      const link = citationLink('p. 63', 'res 1', 81, text);
      expect(link.startsWith('[p. 63](fairuz-resource:res%201#page=81 "')).toBe(true);
      expect(read(link)).toEqual({ resourceId: 'res 1', pageNum: 81, text });
      // Once moved, they stay as they are.
      expect(citedTextInAddress(citedTextInAddress(link))).toBe(citedTextInAddress(link));
    }
    expect(citationLink('p. 63', 'r', 81, ' ')).toBe('[p. 63](fairuz-resource:r#page=81)');
    expect(read('[p. 63](fairuz-resource:r#page=81)')).toEqual({ resourceId: 'r', pageNum: 81 });
  });

  it('are read when the model leaves the quote marks of the passage as they are', () => {
    expect(read(`[p. 1](fairuz-resource:r#page=2 "the "smallest" subspace")`)?.text).toBe(
      'the "smallest" subspace',
    );
    expect(read(`[p. 1](fairuz-resource:r#page=2 'it is a "list"')`)?.text).toBe('it is a "list"');
    // Hebrew writes some words with a quote mark in them.
    const hebrew = 'הסכם או"ם נחתם';
    expect(read(`[p. 1](fairuz-resource:r#page=2 "${hebrew}")`)?.text).toBe(hebrew);
  });

  it('are read with any quote marks, also mixed up, or on two lines', () => {
    for (const [open, close] of ['""', '“”', '"”', '„“', '«»', '「」', "''", '’"']) {
      expect(read(`[p. 1](fairuz-resource:r#page=2 ${open}a list${close})`)?.text).toBe('a list');
      expect(read(`[p. 1](fairuz-resource:r#page=2${open}a list${close})`)?.text).toBe('a list');
    }
    expect(read('[p. 1](fairuz-resource:r#page=2\n"a\nlist")')?.text).toBe('a\nlist');
  });

  it('never take in what comes after the link', () => {
    const next =
      'So (3, 1) is not (1, 3), see [p. 2](fairuz-resource:r#page=3 "A set"). The "end").';
    const end = next.replace(' "A set"', '&text=A%20set');
    for (const [words, text] of [
      ['"A list”', 'A%20list'],
      // A passage that starts inside brackets.
      ['"(which might be"', '%28which%20might%20be'],
    ]) {
      expect(citedTextInAddress(`[p. 1](fairuz-resource:r#page=2 ${words}). ${next}`)).toBe(
        `[p. 1](fairuz-resource:r#page=2&text=${text}). ${end}`,
      );
    }
    // Written as Markdown has it, whatever brackets are left open in it.
    for (const words of ['a function f (also called a map … of the codomain', 'the “kernel”) of']) {
      const after = ', often called "onto") are what we need.';
      expect(citedTextInAddress(`(see [p. 1](fairuz-resource:r#page=2 "${words}")${after}`)).toBe(
        `(see [p. 1](fairuz-resource:r#page=2&text=${encodeURIComponent(words).replace('(', '%28').replace(')', '%29')})${after}`,
      );
    }
    // The last quote mark is missing.
    const after =
      '). The students’ notes on f\'(x) say so (a "set", ארה"ב (המכונה "אמריקה")) and more.';
    for (const noEnd of [
      '- [p. 1](fairuz-resource:r#page=2 "A list … numbers) has an order (it is no "set")\n- (a "map")',
      `[p. 1](fairuz-resource:r#page=2 "a map (or function)${after}`,
      `[p. 1](fairuz-resource:r#page=2 "a map${after}`,
      `[p. 1](fairuz-resource:r#page=2 “the students’ (or f'(x)) map${after}`,
      `[p. 1](fairuz-resource:r#page=2 "a map" is one (not a "set") and more.`,
      `[p. 1](fairuz-resource:r#page=2 'a map), then [p. 1](fairuz-resource:r#page=bad "a") ('so')`,
    ]) {
      // The link opens its page, and the words are text.
      expect(citedTextInAddress(noEnd)).toBe(noEnd.replace(/#page=2 /, '#page=2) '));
    }
    // Words without quote marks of their own.
    for (const words of ['A list is … of numbers)', '\\\\"A list\\\\") so', '— "A list")']) {
      expect(citedTextInAddress(`[p. 1](fairuz-resource:r#page=2 ${words}`)).toBe(
        `[p. 1](fairuz-resource:r#page=2) ${words}`,
      );
    }
    // Nor when nothing ends them.
    for (const rest of [`. ${next}`, '.\n\nThe "end")', `${' word'.repeat(300)} "end")`]) {
      const open = `[p. 1](fairuz-resource:r#page=2 "A list${rest}`;
      expect(citedTextInAddress(open)).toBe(
        open.replace(next, end).replace('#page=2 ', '#page=2) '),
      );
    }
  });

  it('can always be written again', () => {
    const cited = parseCitationHref('fairuz-resource:a\ud800#page=1&text=b\ud800');
    expect(() => citationLink('p. 1', cited!.resourceId!, 1, cited!.text)).not.toThrow();
  });

  it('are read in no time, whatever they look like', () => {
    const started = performance.now();
    for (const piece of [
      '[p. 1](fairuz-resource:r#page=2 "a” [',
      '[p. 1](fairuz-resource:r#page=2 "(a") ',
      `[p. 1](fairuz-resource:r#page=${'2'.repeat(500)}`,
      '](fairuz-resource:#page=1 "',
      '"" ) ( ',
      ' '.repeat(50),
      `"${' '.repeat(50)}`,
    ]) {
      citedTextInAddress(`[p. 1](fairuz-resource:r#page=2 "${piece.repeat(1000)}`);
    }
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('leave everything else alone', () => {
    const link = '[p. 1](fairuz-resource:r#page=2 "a list")';
    for (const markdown of [
      `Write \`${link}\`.`,
      `\`\`\`\n${link}\n\`\`\``,
      '[site](https://example.com "a list")',
      '[p. 1](fairuz-resource:r "no page")',
      '[p. 1](fairuz-resource:r#page=2) and "a list")',
    ]) {
      expect(citedTextInAddress(markdown)).toBe(markdown);
    }
    expect(citedTextInAddress(`${link} and ${link}`)).toBe(
      '[p. 1](fairuz-resource:r#page=2&text=a%20list) and [p. 1](fairuz-resource:r#page=2&text=a%20list)',
    );
  });

  it('name it whole, or by its first and last words', () => {
    expect(citedPassage('A list is ordered')).toEqual({ firstWords: 'A list is ordered' });
    const ends = { firstWords: 'A list is', lastWords: 'of numbers' };
    expect(citedPassage('A list is … of numbers')).toEqual(ends);
    expect(citedPassage('A list is... of numbers')).toEqual(ends);
    expect(citedPassage('A list is…of numbers')).toEqual(ends);
    expect(citedPassage('A list is [...] of numbers')).toEqual(ends);
    expect(citedPassage('A list is (…) of numbers')).toEqual(ends);
    expect(citedPassage('函数是一种…唯一的元素')).toEqual({
      firstWords: '函数是一种',
      lastWords: '唯一的元素',
    });
    expect(citedPassage('… A list is … ordered … of numbers …')).toEqual(ends);
    expect(citedPassage('Let 1, 2, …, n be')).toEqual({ firstWords: 'Let 1, 2, …, n be' });
    expect(citedPassage('')).toBeNull();
    expect(citedPassage(' … ')).toBeNull();
    const long = citedPassage(Array.from({ length: 200 }, (_, i) => `word${i}`).join(' '));
    expect(long?.firstWords).toMatch(/^word0 .* word\d+$/);
    expect(long?.lastWords).toMatch(/^word\d+ .* word199$/);
  });
});

describe('attachments', () => {
  const capture = { kind: 'capture', id: 'crop 1' } as const;
  const quiz = { kind: 'quiz', id: 'art_1' } as const;

  it('are a scheme of their own, so none is taken for a mention', () => {
    expect(attachmentHref(capture)).toBe('fairuz-attachment:capture/crop%201');
    expect(parseAttachmentHref(attachmentHref(capture))).toEqual(capture);
    expect(parseAttachmentHref('fairuz-ref:pdf/r1')).toBeNull();
    expect(parseAttachmentHref('fairuz-attachment:pdf/r1')).toBeNull();
    expect(parseMentionHref(attachmentHref(capture))).toBeNull();
  });

  it('keep their place through the editor, whatever their label holds', () => {
    const md = serializeProseMirrorToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Is ' },
            { type: 'attachment', attrs: { ...quiz, label: 'f on [0, 1]' } },
            { type: 'text', text: ' about ' },
            { type: 'attachment', attrs: { ...capture, label: 'p. 10' } },
            { type: 'text', text: '?' },
          ],
        },
      ],
    });
    expect(extractAttachmentRefs(md)).toEqual([quiz, capture]);
    expect(chatTitleFromMessage(md)).toBe('Is f on [0, 1] about p. 10?');
    expect(attachmentsAsLabels(`${md} \`${md}\``)).toContain('about p. 10? `Is [');
    expect(withoutAttachments(`[p. 10](${attachmentHref(capture)}) `)).toBe('');
    const both = `[p. 10](${attachmentHref(capture)}) [A [b]](fairuz-ref:note/n1)`;
    expect(withoutItems(`${both} `)).toBe('');
    expect(withoutItems(`${both} and \`[c](fairuz-ref:note/n1)\``)).toBe(
      'and `[c](fairuz-ref:note/n1)`',
    );
  });

  it('are found between backticks the learner typed, and not inside code', () => {
    const typed = serializeProseMirrorToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'What is ` in ' },
            { type: 'attachment', attrs: { ...capture, label: 'p. 10' } },
            { type: 'text', text: ' and ` after it?' },
          ],
        },
      ],
    });
    expect(extractAttachmentRefs(typed)).toEqual([capture]);

    const link = `[p. 10](${attachmentHref(capture)})`;
    const found = (md: string) => extractAttachmentRefs(md).length;
    expect(found(`\`${link}\``)).toBe(0);
    expect(found(`\`\`a \` ${link}\`\``)).toBe(0);
    expect(found(`\\\\\`${link}\``)).toBe(0);
    expect(found(`\`\`\`\n${link}\n\`\`\``)).toBe(0);
    // Nothing closes these, so they are backticks and not code.
    expect(found(`a \` b ${link}`)).toBe(1);
    expect(found(`a \`\` b ${link} \` c`)).toBe(1);
    expect(found(`a \` b\n\n${link} \` c`)).toBe(1);
    expect(extractMentionRefs('\\` [Board](fairuz-ref:plugin_item/wb1) \\`')).toHaveLength(1);
  });

  it('hold the words of a reply they quote', () => {
    const text = 'Every list *(also* $u_1, \\dots$)\n\ncan be [extended](x) #1';
    const quote = { kind: 'quote', id: 'msg_1', text } as const;
    const href = attachmentHref(quote);
    expect(href).toMatch(/^fairuz-attachment:quote\/msg_1#text=[^()\s]+$/);
    expect(parseAttachmentHref(href)).toEqual(quote);
    const md = serializeProseMirrorToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'attachment', attrs: { ...quote, label: '“Every list”' } },
            { type: 'text', text: ' why?' },
          ],
        },
      ],
    });
    expect(extractAttachmentRefs(md)).toEqual([quote]);
    expect(attachmentsAsLabels(md)).toBe('“Every list” why?');
    expect(attachmentsAsWords(md)).toBe(`“${text}” why?`);
    // Two quotes of one reply are two attachments.
    const other = `[b](${attachmentHref({ ...quote, text: 'Another part' })})`;
    expect(extractAttachmentRefs(`${md} ${other}`)).toHaveLength(2);
    // Cut in the middle of a character, and without any words.
    expect(parseAttachmentHref(attachmentHref({ ...quote, text: 'a😀'.slice(0, 2) }))?.text).toBe(
      'a',
    );
    expect(parseAttachmentHref('fairuz-attachment:quote/msg_1')).toBeNull();
    // Which place it is, when the same words come earlier too.
    const second = { ...quote, itemId: '2' };
    expect(parseAttachmentHref(attachmentHref(second))).toEqual(second);
    expect(extractAttachmentRefs(`${md} [c](${attachmentHref(second)})`)).toEqual([quote, second]);
  });

  it('name the question of a quiz they are about', () => {
    const question = { ...quiz, itemId: 'q (2)' };
    const link = `[Why?](${attachmentHref(question)})`;
    expect(extractAttachmentRefs(`${link} and [All](${attachmentHref(quiz)}) and ${link}`)).toEqual(
      [question, quiz],
    );
    expect(standsFor(question, question)).toBe(true);
    expect(standsFor(question, { ...quiz, itemId: 'q1' })).toBe(false);
    // Without a question it stands for whatever the message says about the quiz.
    expect(standsFor(quiz, question)).toBe(true);
    expect(standsFor(quiz, { ...question, id: 'art_2' })).toBe(false);
  });
});
