// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { changeMap } from './tools';

type Sent = Parameters<typeof changeMap>[1];
const sent = (some: Partial<Sent>): Sent => ({
  ideas: [],
  links: [],
  removeIdeas: [],
  removeLinks: [],
  upTo: undefined,
  upToFile: undefined,
  ...some,
});
const NEW = { ideas: [], links: [] };
const at = (page: number) => [{ page, resourceId: 'book' }];

const { map: MAP } = changeMap(
  NEW,
  sent({
    ideas: [
      { name: 'Operator', gist: 'A map from a space to itself.', sources: at(133) },
      { name: 'Eigenvalue', gist: 'How much it stretches.', sources: at(134) },
      { name: 'Eigenvector', gist: 'What it stretches.', sources: at(135) },
    ],
    links: [
      { from: 'Operator', to: 'Eigenvalue', says: 'can have an' },
      {
        from: 'eigenvalue',
        to: 'Eigenvector',
        says: 'belongs to a nonzero',
        ask: 'Why nonzero?',
      },
    ],
  }),
);
const linksOf = ({ ideas, links }: typeof MAP) => {
  const name = (id: string) => ideas.find((idea) => idea.id === id)?.name;
  return links.map(({ from, to, says }) => `${name(from)} ${says} ${name(to)}`);
};

describe('making one', () => {
  it('links ideas by their names', () => {
    expect(linksOf(MAP)).toEqual([
      'Operator can have an Eigenvalue',
      'Eigenvalue belongs to a nonzero Eigenvector',
    ]);
    expect(new Set(MAP.ideas.map(({ id }) => id)).size).toBe(3);
  });

  it('takes the only file there is where none is named', () => {
    const idea = { name: 'A', gist: 'One.', sources: [{ page: 3 }] };
    const { map } = changeMap(NEW, sent({ ideas: [idea] }), 'only');
    expect(map.ideas[0]!.places).toEqual([{ fileId: 'only', page: 3 }]);
  });

  it('keeps two that are written differently, and one that is sent twice once', () => {
    const idea = (name: string) => ({ name, gist: `It is ${name}.` });
    const names = [
      'C',
      'C++',
      '$l^p$ spaces',
      '$L^p$ spaces',
      'Damage',
      'Damages',
      'Turkey',
      'turkey',
    ];
    const { map } = changeMap(
      NEW,
      sent({
        ideas: [...names, 'Damage'].map(idea),
        links: [{ from: 'C', to: 'C++', says: 'grew into' }],
      }),
    );
    expect(map.ideas.map(({ name }) => name)).toEqual(names);
    expect(linksOf(map)).toEqual(['C grew into C++']);
  });

  it('takes sources as models write them, and says which name no page', () => {
    const idea = (name: string, sources: unknown[]) => ({ name, gist: 'It.', sources });
    const { map, sent: news } = changeMap(
      NEW,
      sent({
        ideas: [
          idea('A', ['p. 134']),
          idea('B', [null, { pageNum: '3' }]),
          idea('C', [{ resourceId: 'book', passage: 'Such words' }]),
        ],
      }),
    );
    expect(map.ideas.map(({ places }) => places.map(({ page }) => page))).toEqual([[134], [3], []]);
    expect(news.map(({ hasLost }) => hasLost)).toEqual([false, false, true]);
  });

  it('says what is not on it, and what is there', () => {
    const lost = sent({ links: [{ from: 'Eigenspace', to: 'Operator', says: 'is kept by an' }] });
    expect(() => changeMap(MAP, lost)).toThrow(
      /no idea "Eigenspace" on this map\. The ideas are .*"Eigenvector"/,
    );
  });
});

describe('keeping one up to date', () => {
  it('adds to it and leaves the rest', () => {
    const change = changeMap(
      MAP,
      sent({
        ideas: [{ name: 'Eigenspace', gist: 'All of them for one eigenvalue.', sources: at(164) }],
        links: [{ from: 'Eigenvalue', to: 'Eigenspace', says: 'has its' }],
      }),
    );
    expect(change).toMatchObject({
      added: ['Eigenspace'],
      changed: [],
      removed: [],
      linksAdded: 1,
    });
    expect(change.map.ideas.slice(0, 3)).toEqual(MAP.ideas);
    expect(change.map.links.slice(0, 2)).toEqual(MAP.links);
  });

  it('keeps what is not sent of an idea, also when it gets another name', () => {
    const { map, added, changed } = changeMap(
      MAP,
      sent({ ideas: [{ name: 'Characteristic value', was: 'Eigenvalue', topic: 'Eigenvalue' }] }),
    );
    expect([added, changed]).toEqual([[], ['Characteristic value']]);
    expect(map.ideas[1]).toEqual({
      ...MAP.ideas[1],
      name: 'Characteristic value',
      topic: 'Eigenvalue',
    });
    expect(linksOf(map)[0]).toBe('Operator can have an Characteristic value');
  });

  it('keeps finding what they did on an idea that gets another name', () => {
    const rename = { ideas: [{ name: 'Characteristic value', was: 'Eigenvalue' }] };
    const { map } = changeMap(MAP, sent(rename));
    expect(map.ideas[1]!.topic).toBe('Eigenvalue');
    const once = { ideas: [{ name: 'Proper value', was: 'Characteristic value' }] };
    expect(changeMap(map, sent(once)).map.ideas[1]!.topic).toBe('Eigenvalue');
    // A link can have either name in the same call.
    const link = { from: 'Eigenvalue', to: 'Characteristic value', says: 'is a' };
    expect(() => changeMap(MAP, sent({ ...rename, links: [link] }))).toThrow(/to itself/);
  });

  it('takes no name for another one that is only like it', () => {
    const plural = { name: 'Eigenvalues', gist: 'Many of them.' };
    expect(() => changeMap(MAP, sent({ ideas: [plural] }))).toThrow(/may be "Eigenvalue"/);
    const { map, changed } = changeMap(
      MAP,
      sent({ ideas: [{ name: 'EIGENVALUE', gist: 'How much.' }] }),
    );
    expect(changed).toEqual(['Eigenvalue']);
    expect(map.ideas[1]).toMatchObject({ name: 'Eigenvalue', gist: 'How much.' });
    const twice = { ideas: [{ name: 'Operator', was: 'Eigenvalue' }] };
    expect(() => changeMap(MAP, sent(twice))).toThrow(/on the map already/);
    // Not once that one goes in the same call.
    expect(changeMap(MAP, sent({ ...twice, removeIdeas: ['Operator'] })).map.ideas).toHaveLength(2);
  });

  it('never takes a link for that of an idea which is only like the one that is meant', () => {
    const court = (from: string) => ({ from, to: 'Court', says: 'is decided by the' });
    const { map: like } = changeMap(
      NEW,
      sent({
        ideas: ['Damage', 'Damages', 'Court'].map((name) => ({ name, gist: 'It.' })),
        links: [court('Damage'), court('Damages')],
      }),
    );
    const ends = { from: 'Damages', to: 'Court' };
    const gone = changeMap(like, sent({ removeIdeas: ['Damages'], removeLinks: [ends] }));
    expect(linksOf(gone.map)).toEqual(['Damage is decided by the Court']);
    // By the name it had before the call.
    const renamed = changeMap(
      like,
      sent({
        ideas: [{ name: 'Compensation', was: 'Damages' }],
        links: [{ ...ends, says: 'is owed after a' }],
      }),
    );
    expect(linksOf(renamed.map)).toEqual([
      'Damage is decided by the Court',
      'Compensation is owed after a Court',
    ]);
    const lost = { removeIdeas: ['Damages'], links: [court('Damages')] };
    expect(() => changeMap(like, sent(lost))).toThrow(/taken out in the same call/);
  });

  it('asks which one is meant, rather than change one that is like it', () => {
    const { map: like } = changeMap(
      NEW,
      sent({
        ideas: ['Damage', 'Court'].map((name) => ({ name, gist: 'It.' })),
        links: [{ from: 'Damage', to: 'Court', says: 'is decided by the' }],
      }),
    );
    const ends = { from: 'Damages', to: 'Court' };
    const meant = /no idea "Damages" .* may be "Damage": then send that name/;
    expect(() => changeMap(like, sent({ removeIdeas: ['Damages'] }))).toThrow(meant);
    expect(() => changeMap(like, sent({ removeLinks: [ends] }))).toThrow(meant);
    expect(() => changeMap(like, sent({ links: [{ ...ends, says: 'goes to' }] }))).toThrow(meant);
    const renamed = { name: 'Compensation', was: 'Damages', gist: 'What is paid.' };
    expect(() => changeMap(like, sent({ ideas: [renamed] }))).toThrow(meant);
  });

  it('tells two apart that only differ in capitals, also by a name from before', () => {
    const { map: two } = changeMap(
      NEW,
      sent({
        ideas: ['Turkey', 'turkey', 'NATO'].map((name) => ({ name, gist: 'It.' })),
        links: ['Turkey', 'turkey'].map((from) => ({ from, to: 'NATO', says: 'is known to' })),
      }),
    );
    const ends = { from: 'Turkey', to: 'NATO' };
    const gone = changeMap(two, sent({ removeIdeas: ['Turkey'], removeLinks: [ends] }));
    expect(linksOf(gone.map)).toEqual(['turkey is known to NATO']);
    const renamed = changeMap(
      two,
      sent({
        ideas: [{ name: 'Türkiye', was: 'Turkey' }],
        links: [{ ...ends, says: 'is a member of' }],
      }),
    );
    expect(linksOf(renamed.map)).toEqual([
      'Türkiye is a member of NATO',
      'turkey is known to NATO',
    ]);
  });

  it('minds neither apostrophes nor dashes, which models mix in one call', () => {
    const ideas = ['Euler’s formula', 'Cauchy–Schwarz', '“Good”'].map((name) => ({
      name,
      gist: 'It.',
    }));
    const links = [
      { from: "Euler's formula", to: 'Cauchy-Schwarz', says: 'is shown with' },
      { from: '"Good"', to: 'Cauchy‑Schwarz', says: 'is what one calls' },
    ];
    const { map } = changeMap(NEW, sent({ ideas, links }));
    expect(linksOf(map)).toHaveLength(2);
    // Sent twice, it is one idea all the same.
    const twice = [...ideas, { name: "Euler's formula", gist: 'It, said better.' }];
    const { map: one } = changeMap(NEW, sent({ ideas: twice, links }));
    expect(one.ideas.map(({ name, gist }) => [name, gist])).toEqual([
      ['Euler’s formula', 'It, said better.'],
      ['Cauchy–Schwarz', 'It.'],
      ['“Good”', 'It.'],
    ]);
  });

  it('keeps a new idea apart from one that is renamed in the same call', () => {
    const { map: one } = changeMap(NEW, sent({ ideas: [{ name: 'Sein', gist: 'To be.' }] }));
    const both = [
      { name: 'being', gist: 'Anything that is.' },
      { name: 'Being', was: 'Sein' },
    ];
    for (const ideas of [both, both.toReversed()]) {
      const { map } = changeMap(one, sent({ ideas }));
      expect(map.ideas.map(({ name, gist }) => [name, gist])).toEqual([
        ['Being', 'To be.'],
        ['being', 'Anything that is.'],
      ]);
    }
    // A wrong old name changes nothing, whatever the new one is.
    const wrong = { name: 'Operator', was: 'Eigenvalues', gist: 'Something else.' };
    expect(() => changeMap(MAP, sent({ ideas: [wrong] }))).toThrow(/may be "Eigenvalue"/);
  });

  it('takes links out by the names from before the call', () => {
    const { map: two } = changeMap(
      NEW,
      sent({
        ideas: ['Force', 'Weight', 'Mass'].map((name) => ({ name, gist: 'It.' })),
        links: ['Force', 'Weight'].map((from) => ({ from, to: 'Mass', says: 'grows with' })),
      }),
    );
    const { map } = changeMap(
      two,
      sent({
        removeIdeas: ['Force'],
        ideas: [{ name: 'Force', was: 'Weight' }],
        removeLinks: [{ from: 'Force', to: 'Mass' }],
      }),
    );
    expect(linksOf(map)).toEqual(['Force grows with Mass']);
  });

  it('gives a new idea the name that another one gives up, in either order', () => {
    const both = [
      { name: 'Eigenvalue', gist: 'Something new.' },
      { name: 'Characteristic value', was: 'Eigenvalue' },
    ];
    for (const ideas of [both, both.toReversed()]) {
      const { map } = changeMap(MAP, sent({ ideas }));
      expect(map.ideas.map(({ name }) => name)).toEqual([
        'Operator',
        'Characteristic value',
        'Eigenvector',
        'Eigenvalue',
      ]);
      expect(map.ideas[1]!.gist).toBe('How much it stretches.');
    }
  });

  it('lets ideas take each other’s names', () => {
    const swap = [
      { name: 'Eigenvector', was: 'Eigenvalue' },
      { name: 'Eigenvalue', was: 'Eigenvector' },
    ];
    const { map } = changeMap(MAP, sent({ ideas: swap }));
    expect(map.ideas.map(({ name, topic }) => [name, topic])).toEqual([
      ['Operator', undefined],
      ['Eigenvector', 'Eigenvalue'],
      ['Eigenvalue', 'Eigenvector'],
    ]);
    const chain = [
      { name: 'Eigenvector', was: 'Eigenvalue' },
      { name: 'Vector', was: 'Eigenvector' },
    ];
    expect(changeMap(MAP, sent({ ideas: chain })).map.ideas.map(({ name }) => name)).toEqual([
      'Operator',
      'Eigenvector',
      'Vector',
    ]);
    const same = [
      { name: 'One', was: 'Eigenvalue' },
      { name: 'One', was: 'Eigenvector' },
    ];
    expect(() => changeMap(MAP, sent({ ideas: same }))).toThrow(/"One"/);
  });

  it('forgives a call that says a thing twice', () => {
    const { map } = changeMap(
      MAP,
      sent({
        removeIdeas: ['Eigenvector'],
        removeLinks: [{ from: 'Eigenvalue', to: 'Eigenvector' }],
        ideas: [{ name: 'Basis', was: 'Basis', gist: 'What spans.' }],
        links: [{ from: 'Basis', to: 'Operator', says: 'turns into numbers an' }],
      }),
    );
    expect(map.ideas.map(({ name }) => name)).toEqual(['Operator', 'Eigenvalue', 'Basis']);
    const { notThere } = changeMap(
      MAP,
      sent({ removeLinks: [{ from: 'Operator', to: 'Eigenvector' }] }),
    );
    expect(notThere).toEqual(['Operator – Eigenvector']);
  });

  it('never gives an idea the id of one that was there', () => {
    const { map } = changeMap(MAP, sent({ removeIdeas: ['Eigenvector'] }));
    const again = changeMap(map, sent({ ideas: [{ name: 'Basis', gist: 'What spans.' }] })).map;
    expect(MAP.ideas.map(({ id }) => id)).not.toContain(again.ideas.at(-1)!.id);
  });

  it('puts another link in the place of one, and keeps its question while it goes the same way', () => {
    const says = (from: string, to: string) =>
      changeMap(MAP, sent({ links: [{ from, to, says: 'goes with' }] })).map.links;
    expect(says('Eigenvalue', 'Eigenvector')[1]).toMatchObject({
      says: 'goes with',
      ask: 'Why nonzero?',
    });
    const turned = says('Eigenvector', 'Eigenvalue');
    expect(turned).toHaveLength(2);
    expect(turned[1]).not.toHaveProperty('ask');
  });

  it('takes an idea out with its links, and a link alone', () => {
    const gone = changeMap(MAP, sent({ removeIdeas: ['eigenvalue'] }));
    expect(gone.removed).toEqual(['Eigenvalue']);
    expect(gone.map.links).toEqual([]);
    const cut = sent({ removeLinks: [{ from: 'Eigenvalue', to: 'Operator' }] });
    expect(linksOf(changeMap(MAP, cut).map)).toEqual([
      'Eigenvalue belongs to a nonzero Eigenvector',
    ]);
  });

  it('refuses what would leave nothing, or is half said', () => {
    const all = MAP.ideas.map(({ name }) => name);
    expect(() => changeMap(MAP, sent({ removeIdeas: all }))).toThrow(/leave nothing/);
    expect(() => changeMap(MAP, sent({ removeIdeas: ['Basis'] }))).toThrow(
      /There is no idea "Basis"/,
    );
    expect(() => changeMap(MAP, sent({ ideas: [{ name: 'Basis' }] }))).toThrow(/needs a `gist`/);
    expect(() => changeMap(MAP, sent({ ideas: [{ name: 'B', was: 'Basis' }] }))).toThrow(/"Basis"/);
    const half = sent({ links: [{ from: 'Operator', to: 'Eigenvector' }] });
    expect(() => changeMap(MAP, half)).toThrow(/needs `says`/);
  });
});

describe('a story', () => {
  const fahmi = { name: 'Fahmi', gist: 'A student.', sources: at(20) };
  const { map } = changeMap(NEW, sent({ ideas: [fahmi], upTo: 60 }));
  const maryam = (page: number, source: unknown = at(page)[0]) => ({
    ideas: [{ name: 'Maryam', gist: 'The neighbours’ daughter.', sources: at(page) }],
    links: [{ from: 'Fahmi', to: 'Maryam', says: 'is in love with', source }],
  });

  it('has nothing from after the page they are on', () => {
    expect(map.upTo).toEqual({ fileId: 'book', page: 60 });
    expect(() => changeMap(map, sent(maryam(61)))).toThrow(/up to page 60.*"Maryam"/);
    const later = maryam(60, { page: 90, resourceId: 'book' });
    expect(() => changeMap(map, sent(later))).toThrow(/"Fahmi – Maryam"/);
  });

  it('has nothing that says not where it is from', () => {
    const death = { name: 'The death', gist: 'What nobody should know yet.' };
    expect(() => changeMap(map, sent({ ideas: [death] }))).toThrow(/have none: "The death"/);
    expect(() => changeMap(map, sent(maryam(60, null)))).toThrow(/have none: "Fahmi – Maryam"/);
    const lost = { ...death, sources: [{ passage: 'He fell' }] };
    expect(() => changeMap(map, sent({ ideas: [lost] }))).toThrow(/have none/);
  });

  it('counts the pages of one file', () => {
    const earlier = {
      name: 'Amina',
      gist: 'His mother.',
      sources: [{ page: 300, resourceId: '1' }],
    };
    expect(changeMap(map, sent({ ideas: [earlier] })).map.ideas).toHaveLength(2);
  });

  it('goes on when they have read on', () => {
    const { map: next } = changeMap(map, sent({ ...maryam(61), upTo: 80 }));
    expect(next.upTo).toEqual({ fileId: 'book', page: 80 });
    expect(next.ideas).toHaveLength(2);
  });
});
