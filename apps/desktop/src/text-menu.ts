import type { TextCommand, TextMenu } from '@fairuz/contracts';
import type { ContextMenuParams, WebContents } from 'electron';
import { isAllowedExternalUrl } from './bootstrap.ts';

/**
 * What a right click on text, a link or a picture can do. With none of them it only says where it
 * was, for what plugins do with the word there: the window knows whether there is anything to show.
 * Null in the frames of files, which open no menus of the app.
 */
export function textMenuAt(
  params: Pick<
    ContextMenuParams,
    | 'dictionarySuggestions'
    | 'editFlags'
    | 'frame'
    | 'hasImageContents'
    | 'isEditable'
    | 'linkURL'
    | 'mediaType'
    | 'menuSourceType'
    | 'misspelledWord'
    | 'selectionText'
    | 'srcURL'
    | 'x'
    | 'y'
  >,
  page: Pick<WebContents, 'mainFrame' | 'getZoomFactor'>,
): TextMenu | null {
  const { editFlags, isEditable: isField, misspelledWord: word } = params;
  if (params.frame !== page.mainFrame) return null;
  const link = isAllowedExternalUrl(params.linkURL) ? params.linkURL : null;
  const isPicture = params.mediaType === 'image' && params.hasImageContents;
  const picture = (isPicture && params.srcURL) || null;
  const hasWords = params.selectionText.trim() !== '';
  const can: TextCommand[] = [];
  if (isField && editFlags.canCut) can.push('cut');
  if (editFlags.canCopy && (isField || hasWords)) can.push('copy');
  if (isField && editFlags.canPaste) can.push('paste');
  if (isField && editFlags.canSelectAll) can.push('selectAll');
  const zoom = page.getZoomFactor();
  return {
    misspelling: isField && word ? { word, suggestions: params.dictionarySuggestions } : null,
    link,
    picture,
    isField,
    can,
    x: params.x / zoom,
    y: params.y / zoom,
    isByKeyboard: params.menuSourceType === 'keyboard',
  };
}
