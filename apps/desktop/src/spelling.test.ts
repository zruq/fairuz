import { describe, expect, it, vi } from 'vite-plus/test';
import { checkSpelling, dictionaries, dictionariesFor } from './spelling.ts';

/** Of Electron 45 (2026-12-25), but for a few that have only one. */
const AVAILABLE =
  'ca,de,de-DE,en,en-AU,en-CA,en-GB,en-GB-oxendict,en-US,es,es-419,es-ES,es-MX,fr,fr-FR,it,it-IT,pt,pt-BR,pt-PT,ru'.split(
    ',',
  );

function session() {
  return {
    availableSpellCheckerLanguages: AVAILABLE,
    setSpellCheckerEnabled: vi.fn(),
    setSpellCheckerLanguages: vi.fn(),
  };
}

describe('the languages of the spelling', () => {
  it('offers each dictionary once, with regions only where they spell differently', () => {
    expect(dictionaries(AVAILABLE)).toEqual(
      'ca,de,en-AU,en-CA,en-GB,en-US,es,fr,it,pt-BR,pt-PT,ru'.split(','),
    );
  });

  it('finds those of the computer', () => {
    const offered = dictionaries(AVAILABLE);
    expect(dictionariesFor(['fr-MA', 'en-GB'], offered)).toEqual(['fr', 'en-GB']);
    expect(dictionariesFor(['de_AT', 'en', 'pt'], offered)).toEqual(['de', 'en-US', 'pt-BR']);
    expect(dictionariesFor(['es-MX', 'es-ES'], offered)).toEqual(['es']);
    // There is none for Arabic.
    expect(dictionariesFor(['ar-MA'], offered)).toEqual([]);
  });

  it('checks what was chosen, else the languages of the computer, else nothing', () => {
    const chosen = session();
    checkSpelling(chosen, ['it', 'gone'], ['fr']);
    expect(chosen.setSpellCheckerLanguages).toHaveBeenCalledWith(['it']);

    const computer = session();
    checkSpelling(computer, null, ['fr-FR']);
    expect(computer.setSpellCheckerLanguages).toHaveBeenCalledWith(['fr']);

    for (const [spelling, languages] of [
      [[], ['fr']],
      [null, ['ar']],
    ] as const) {
      const off = session();
      checkSpelling(off, spelling as string[] | null, languages);
      expect(off.setSpellCheckerEnabled).toHaveBeenCalledWith(false);
      expect(off.setSpellCheckerLanguages).not.toHaveBeenCalled();
    }
  });
});
