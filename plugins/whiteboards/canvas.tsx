import {
  Excalidraw,
  FONT_FAMILY,
  hashElementsVersion,
  MainMenu,
  WelcomeScreen,
} from '@excalidraw/excalidraw';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';
import { type ItemData, useTheme, useWords } from 'fairuz';
import { type ReactNode, useMemo, useRef } from 'react';
import { isDrawing } from './describe';
import { drawingOf } from './drawing';
import './board.css';

/**
 * Excalidraw's language for each UI language. Its packs ship inside the package and load as lazy
 * bundle chunks (no network). Excalidraw also writes `<html lang dir>` from this language, so it
 * must match the UI language or a mounted board would flip the whole app's direction.
 */
const EXCALIDRAW_LANG_CODES: Record<string, string> = { en: 'en', fr: 'fr-FR', ar: 'ar-SA' };

/** Defaults for a fresh board: clean (not sketchy) lines and a plain font. */
const FRESH_APP_STATE = {
  currentItemRoughness: 0,
  currentItemFontFamily: FONT_FAMILY.Nunito,
  currentItemStrokeWidth: 1,
};

/** Excalidraw, the way Fairuz uses it everywhere: in tabs, in notes and in quiz answers. */
export function Canvas({
  data,
  readOnly = false,
  controls,
  isExpanded = false,
  isAnswer = false,
  scrollToContent = false,
  onApi,
  onReady,
  onChange,
  onSelect,
}: {
  /** The saved drawing, or null for one never drawn on. Read once. */
  data: ItemData | null;
  readOnly?: boolean;
  /** Set in a note, where there is less room: buttons for the top corner. */
  controls?: ReactNode;
  isExpanded?: boolean;
  /** They came to draw one thing: the pen is ready, and there is only what goes with it. */
  isAnswer?: boolean;
  /** Brings the drawing into view, wherever it was left. */
  scrollToContent?: boolean;
  onApi: (api: ExcalidrawImperativeAPI) => void;
  /** Once the saved drawing is on the canvas. */
  onReady?: () => void;
  /** `read` stays right after the canvas is gone. */
  onChange: (read: () => ItemData) => void;
  onSelect?: (count: number) => void;
}) {
  const { language } = useWords();
  const theme = useTheme();
  const isInNote = controls !== undefined;
  const seen = useRef<string | null>(null);
  const selected = useRef(0);
  // The canvas has the drawing from here on; another one gets a canvas of its own.
  const initialData = useMemo(() => {
    // Excalidraw would show for good that it loads it. This way the board says that it stopped.
    if (data !== null && !isDrawing(data)) throw new TypeError('This is no drawing.');
    return {
      ...data,
      // A saved drawing does not say how the next stroke looks.
      appState: { ...FRESH_APP_STATE, ...(data?.appState as Partial<AppState> | undefined) },
      scrollToContent: data !== null && scrollToContent,
    };
  }, []);

  return (
    <div
      className={`fairuz-board h-full w-full ${isInNote ? 'fairuz-board-in-note' : ''} ${isExpanded ? 'is-expanded' : ''} ${isAnswer ? 'is-answer' : ''}`}
    >
      <Excalidraw
        initialData={initialData}
        theme={theme}
        langCode={EXCALIDRAW_LANG_CODES[language] ?? 'en'}
        aiEnabled={false}
        autoFocus={isInNote}
        viewModeEnabled={readOnly}
        handleKeyboardGlobally={false}
        renderTopRightUI={isInNote ? () => <>{controls}</> : undefined}
        UIOptions={{
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            export: false,
            toggleTheme: null,
          },
          ...(isInNote ? { tools: { image: false } } : {}),
        }}
        excalidrawAPI={(api) => {
          onApi(api);
          // A board never drawn on opens with the pen ready (once the canvas has mounted).
          if ((!data || isAnswer) && !readOnly) {
            window.setTimeout(() => api.setActiveTool({ type: 'freedraw' }), 0);
          }
        }}
        onChange={(elements, appState, files) => {
          const count = Object.keys(appState.selectedElementIds).length;
          if (count !== selected.current) {
            selected.current = count;
            onSelect?.(count);
          }
          // Moving the pointer and scrolling come here too.
          const version = `${hashElementsVersion(elements)}:${Object.keys(files).length}:${appState.viewBackgroundColor}`;
          if (version === seen.current) return;
          const isFirst = seen.current === null;
          seen.current = version;
          if (isFirst) onReady?.();
          else if (!readOnly) onChange(() => drawingOf(elements, appState, files));
        }}
      >
        {isInNote ? null : (
          <>
            <MainMenu>
              <MainMenu.DefaultItems.SaveAsImage />
              <MainMenu.DefaultItems.SearchMenu />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.Separator />
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.Help />
            </MainMenu>
            <WelcomeScreen>
              <WelcomeScreen.Hints.ToolbarHint />
              <WelcomeScreen.Hints.MenuHint />
              <WelcomeScreen.Hints.HelpHint />
            </WelcomeScreen>
          </>
        )}
      </Excalidraw>
    </div>
  );
}
