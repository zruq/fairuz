import { describe, expect, it } from 'vite-plus/test';
import { directionOfFile, directionOfText } from './text-direction.ts';

describe('the direction of a text', () => {
  it('is that of most of its letters, not of the first', () => {
    expect(directionOfText('قال الفيلسوف')).toBe('rtl');
    expect(directionOfText('PDF: ملف فيه كل الدروس')).toBe('rtl');
    expect(directionOfText('كتاب is Arabic for “book”')).toBe('ltr');
  });

  it('leaves formulas, code and where a link leads out', () => {
    const cited = 'الفيلسوف ([p. 26](fairuz-resource:res_0f5dba9ced1e#page=26))';
    expect(directionOfText(cited)).toBe('rtl');
    expect(directionOfText('القيمة $\\lambda_{\\text{maximum}}$ موجبة')).toBe('rtl');
    expect(directionOfText('الأمر `git commit --amend --no-edit` يغير')).toBe('rtl');
  });

  it('is not known without letters', () => {
    expect(directionOfText('')).toBeUndefined();
    expect(directionOfText('12 + 30, $x$')).toBeUndefined();
  });

  it('comes from the file where it is known, else from its words', () => {
    expect(directionOfFile({ scriptDirection: 'ltr' }, 'إن العاقل')).toBe('ltr');
    expect(directionOfFile({ scriptDirection: 'unknown' }, 'إن العاقل')).toBe('rtl');
    expect(directionOfFile({ scriptDirection: 'mixed' }, 'The wise')).toBe('ltr');
    expect(directionOfFile({ scriptDirection: 'unknown' }, '')).toBeUndefined();
  });
});
