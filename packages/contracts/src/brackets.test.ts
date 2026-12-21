import { describe, expect, it } from 'vite-plus/test';
import { turnBrackets } from './brackets.ts';

const BROWSER = 'Skia/PDF m156';
const OFFICE = 'LibreOffice 26.8.4.1 (X86_64)';

describe('turnBrackets', () => {
  it('turns back what PDFium turned, in PDFs that say what each bracket is read as', () => {
    for (const producer of [BROWSER, OFFICE]) {
      const read = (text: string) => turnBrackets(text, producer);
      expect(read('نص )بين قوسين( هنا وكلمة »أخرى« بعدها.')).toBe(
        'نص (بين قوسين) هنا وكلمة «أخرى» بعدها.',
      );
      expect(read(')هذا السطر كله(')).toBe('(هذا السطر كله)');
      expect(read('القرن 19 مـ )القرن 13 هـ(، ثم')).toBe('القرن 19 مـ (القرن 13 هـ)، ثم');
      expect(read('קוראים )כאן( היום ]1[')).toBe('קוראים (כאן) היום [1]');
    }
  });

  it('keeps which way an interval opens, and which number is larger', () => {
    const read = (text: string) => turnBrackets(text, BROWSER);
    expect(read('المجال [0, 1] مفتوح، والمجال ]0, 1[ مغلق')).toBe(
      'المجال ]0, 1[ مفتوح، والمجال [0, 1] مغلق',
    );
    expect(read('س ≥ 10 و ع > 20')).toBe('س ≤ 10 و ع < 20');
  });

  it('leaves those that follow Latin letters, which PDFium did not turn', () => {
    const read = (text: string) => turnBrackets(text, BROWSER);
    expect(read('كلمة )Deoxyribonucleic acid) ثم')).toBe('كلمة (Deoxyribonucleic acid) ثم');
    expect(read('إذا كان x > 3 فإن')).toBe('إذا كان x > 3 فإن');
    expect(read('(See f(x) and g(y).\nثم )نص(')).toBe('(See f(x) and g(y).\nثم (نص)');
  });

  it('leaves the text of other PDFs as it is', () => {
    for (const producer of ['', 'pdfTeX-1.40.25', 'Microsoft® Word for Microsoft 365', 'PDFium']) {
      for (const text of ['المجال ]0, 1[ مفتوح', 'المجال ]0, +∞[ مفتوح', 'نص )بين قوسين( هنا']) {
        expect(turnBrackets(text, producer)).toBe(text);
      }
    }
    expect(turnBrackets(')odd( ]0, 1[', BROWSER)).toBe(')odd( ]0, 1[');
  });
});
