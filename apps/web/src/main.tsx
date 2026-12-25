import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { copyFormulasAsTex } from './lib/copy-formulas.ts';
import { logErrors } from './lib/log-errors.ts';
import { applyLocalePreference, readCachedLocalePreference } from './lib/locale.ts';
import { applyThemePreference, readCachedThemePreference } from './lib/theme.ts';
import { saveAllEditors } from './state/autosave.ts';
import { followOpenedFiles } from './state/opened-files.ts';
import { followCrash, keepReport } from './state/report.ts';
import { saveAndClose } from './state/save-before-close.ts';
import { followTextMenu } from './state/text-menu.ts';
import { eraseUnusedDrawings } from './state/unused-drawings.ts';
import { followUpdates } from './state/update-state.ts';
import './styles/app.css';

if (window.fairuz?.reports) logErrors(window.fairuz.reports);
applyThemePreference(readCachedThemePreference());
// Before the first render, so the first paint already has the right language and direction.
applyLocalePreference(readCachedLocalePreference());
window.fairuz?.onBeforeClose(saveAndClose);
if (window.fairuz?.updates) followUpdates(window.fairuz.updates);
if (window.fairuz?.openedFiles) followOpenedFiles(window.fairuz.openedFiles);
if (window.fairuz?.textMenu) followTextMenu(window.fairuz.textMenu);
copyFormulasAsTex();
void followCrash();
keepReport();
eraseUnusedDrawings();
// A reload from the menu does not wait, but usually still gets the last edits out.
window.addEventListener('beforeunload', () => void saveAllEditors());

const rootEl = document.getElementById('root');
if (!rootEl) {
  // Developer-facing; never reaches users, so it is not translated.
  throw new Error('Root container #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
