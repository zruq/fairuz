import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseServerMessage } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { turnErrorNotice } from './providers/turn-notice.ts';
import { SkillLoader } from './skills/skill-loader.ts';
import { toServerMessage, userError } from './user-error.ts';

describe('errors people see', () => {
  it('sends the code of a planned error and keeps its English message', () => {
    const err = userError('page_out_of_range', { pageNum: 9, pageCount: 3 }, 'No page 9');
    expect(err.message).toBe('No page 9');
    expect(toServerMessage(err)).toEqual({
      code: 'page_out_of_range',
      params: { pageNum: 9, pageCount: 3 },
      message: 'No page 9',
    });
  });

  it('keeps the text of an unplanned error as technical detail', () => {
    expect(toServerMessage(new Error('SQLITE_BUSY'))).toMatchObject({
      code: 'internal_error',
      detail: 'SQLITE_BUSY',
    });
    expect(toServerMessage(new Error(''))).toMatchObject({ code: 'internal_error' });
  });

  it('describes a failed turn with a known code and the provider’s own words', () => {
    const notice = turnErrorNotice('provider_error', 'Claude', 'overloaded');
    expect(parseServerMessage(notice)).not.toBeNull();
    expect(notice.detail).toBe('overloaded');
  });
});

describe('bundled Skills', () => {
  it('have French and Arabic text for everything the interface shows', () => {
    const skillsDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../skills');
    const loader = new SkillLoader({ skillsDir, watch: false });
    const { skills } = loader.list();
    expect(skills.length).toBeGreaterThanOrEqual(7);
    for (const { frontmatter, pack } of skills) {
      for (const translation of [frontmatter.fr, frontmatter.ar]) {
        expect(translation?.name, frontmatter.id).toBeTruthy();
        expect(translation?.description, frontmatter.id).toBeTruthy();
        expect(Boolean(translation?.chipLabel), frontmatter.id).toBe(
          Boolean(frontmatter.chipLabel),
        );
        expect(Boolean(translation?.message), frontmatter.id).toBe(Boolean(frontmatter.message));
      }
      expect(frontmatter.ar?.name).toMatch(/\p{Script=Arabic}/u);
      // What the learner can pick goes out as words of theirs.
      expect(Boolean(frontmatter.message), frontmatter.id).toBe(pack !== 'core');
    }
    loader.close();
  });
});
