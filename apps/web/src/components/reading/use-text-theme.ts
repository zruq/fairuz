import { useMemo } from 'react';
import type { TextTheme } from '@fairuz/contracts';
import { useThemePreference } from '../../state/use-theme-preference.ts';

/** The families that text in a frame can be shown in. */
const FAMILIES = /Literata|Onest|Noto (?:Sans|Naskh) Arabic/;

/** The window's own fonts, for a document that has none of its styles. */
export function fontFaces(): string {
  const rules: string[] = [];
  for (const sheet of document.styleSheets) {
    for (const rule of ownRules(sheet)) {
      if (!(rule instanceof CSSFontFaceRule) || !FAMILIES.test(rule.cssText)) continue;
      const base = sheet.href ?? document.baseURI;
      rules.push(
        rule.cssText.replace(
          /url\("?([^")]+)"?\)/g,
          (_, address: string) => `url("${new URL(address, base).href}")`,
        ),
      );
    }
  }
  return rules.join('\n');
}

/** None of a stylesheet from elsewhere, such as a plugin's: the browser refuses to have it read. */
function ownRules(sheet: CSSStyleSheet): Iterable<CSSRule> {
  try {
    const isOwn = sheet.href === null || new URL(sheet.href).origin === window.location.origin;
    return isOwn ? sheet.cssRules : [];
  } catch {
    return [];
  }
}

/** What a frame needs to look like the rest of the window. */
export function useTextTheme(): TextTheme {
  const { resolved } = useThemePreference();
  return useMemo(() => {
    const styles = getComputedStyle(document.documentElement);
    const value = (name: string) => styles.getPropertyValue(name).trim();
    return {
      dark: resolved === 'dark',
      text: value('--color-stone-900'),
      link: value('--color-indigo-600'),
      line: value('--color-stone-300'),
      serif: value('--font-reading'),
      sans: value('--font-sans'),
      fontFaces: fontFaces(),
    };
  }, [resolved]);
}
