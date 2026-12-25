import { describe, expect, it } from 'vite-plus/test';
import {
  isContentEditableTarget,
  isRichFieldEditorTarget,
  isTextInputTarget,
  shouldComposerHandleTransfer,
  shouldSubmitOnKeyDown,
} from './composer-keys.ts';

describe('shouldSubmitOnKeyDown', () => {
  it('submits on Enter and skips Shift+Enter when submitOnEnter is true', () => {
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false },
        true,
      ),
    ).toBe(true);
    expect(
      shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: true, ctrlKey: false, metaKey: false }, true),
    ).toBe(false);
    expect(
      shouldSubmitOnKeyDown({ key: 'a', shiftKey: false, ctrlKey: false, metaKey: false }, true),
    ).toBe(false);
  });

  it('requires Ctrl+Enter or Cmd+Enter when submitOnEnter is false (assessments)', () => {
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false },
        false,
      ),
    ).toBe(false);
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: true, ctrlKey: false, metaKey: false },
        false,
      ),
    ).toBe(false);
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: true, metaKey: false },
        false,
      ),
    ).toBe(true);
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: true },
        false,
      ),
    ).toBe(true);
  });

  it('never submits during IME composition (Arabic / CJK)', () => {
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, isComposing: true },
        true,
      ),
    ).toBe(false);
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, keyCode: 229 },
        true,
      ),
    ).toBe(false);
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: true, metaKey: false, isComposing: true },
        false,
      ),
    ).toBe(false);
    expect(
      shouldSubmitOnKeyDown(
        { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: true, keyCode: 229 },
        false,
      ),
    ).toBe(false);
  });
});

describe('editable target guards', () => {
  it('recognizes contenteditable elements directly and via ancestor lookup', () => {
    expect(isContentEditableTarget({ isContentEditable: true })).toBe(true);
    expect(
      isContentEditableTarget({
        isContentEditable: false,
        closest: (sel: string) => (sel.includes('contenteditable') ? {} : null),
      }),
    ).toBe(true);
    expect(
      isContentEditableTarget({
        isContentEditable: false,
        closest: () => null,
      }),
    ).toBe(false);
    expect(isContentEditableTarget(null)).toBe(false);
  });

  it('recognizes form controls and contenteditable targets as typing surfaces', () => {
    expect(isTextInputTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isTextInputTarget({ tagName: 'textarea' })).toBe(true);
    expect(isTextInputTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTextInputTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(
      isTextInputTarget({
        tagName: 'SPAN',
        isContentEditable: false,
        closest: (sel: string) => (sel.includes('contenteditable') ? {} : null),
      }),
    ).toBe(true);
    expect(
      isTextInputTarget({ tagName: 'DIV', isContentEditable: false, closest: () => null }),
    ).toBe(false);
    expect(isTextInputTarget(undefined)).toBe(false);
  });
});

describe('shouldComposerHandleTransfer', () => {
  const insideEditor = {
    closest: (sel: string) => (sel === '.fairuz-field-editor' ? {} : null),
  };
  const insideTextNode = { parentElement: insideEditor };
  const outsideFooter = { closest: () => null };

  it('detects targets inside RichField editor including text nodes', () => {
    expect(isRichFieldEditorTarget(insideEditor)).toBe(true);
    expect(isRichFieldEditorTarget(insideTextNode)).toBe(true);
    expect(isRichFieldEditorTarget(outsideFooter)).toBe(false);
    expect(isRichFieldEditorTarget(null)).toBe(false);
  });

  it('skips wrapper handling when already defaultPrevented', () => {
    expect(
      shouldComposerHandleTransfer({
        richText: false,
        defaultPrevented: true,
        target: outsideFooter,
      }),
    ).toBe(false);
    expect(
      shouldComposerHandleTransfer({
        richText: true,
        defaultPrevented: true,
        target: outsideFooter,
      }),
    ).toBe(false);
  });

  it('routes events inside the rich editor solely to RichField (single-path)', () => {
    expect(
      shouldComposerHandleTransfer({
        richText: true,
        defaultPrevented: false,
        target: insideEditor,
      }),
    ).toBe(false);
    expect(
      shouldComposerHandleTransfer({
        richText: true,
        defaultPrevented: false,
        target: insideTextNode,
      }),
    ).toBe(false);
  });

  it('lets the wrapper handle drops outside the editor and in plain textarea mode', () => {
    expect(
      shouldComposerHandleTransfer({
        richText: true,
        defaultPrevented: false,
        target: outsideFooter,
      }),
    ).toBe(true);
    expect(
      shouldComposerHandleTransfer({
        richText: false,
        defaultPrevented: false,
        target: insideEditor,
      }),
    ).toBe(true);
  });
});
