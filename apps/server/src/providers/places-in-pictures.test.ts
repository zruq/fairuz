import { describe, expect, it } from 'vite-plus/test';
import { setup } from '../testing/scripted-chat.ts';
import { listStudyTools } from '../testing/stand-in.ts';
import { AgyAcpProviderAdapter } from './agy-acp-adapter.ts';
import { OpenCodeProviderAdapter } from './opencode-adapter.ts';
import { PIXELS, placesCountedBy, toldSize } from './places-in-pictures.ts';

const sizeFor = (model: string | undefined, width: number, height: number) => {
  const size = placesCountedBy(model).sizeOf({ width, height });
  return [size.width, size.height];
};

describe('how a model counts places in a picture', () => {
  it.each(['gemini-4-neon-high', 'google/gemini-3.5-flash', 'openrouter/google/gemini-3-pro'])(
    'is from 0 to 1000 for %s, whatever the picture',
    (model) => {
      expect(placesCountedBy(model).in).toBe('thousandths');
      expect(sizeFor(model, 1191, 1684)).toEqual([1000, 1000]);
    },
  );

  // The sizes that Anthropic names for these pictures.
  it.each([
    [1075, 1520, 924, 1307],
    [1920, 1080, 1456, 819],
    [2000, 1500, 1269, 952],
    [1000, 1000, 1000, 1000],
  ])('is of the smaller picture that an older Claude gets of %i × %i', (width, height, ...seen) => {
    for (const model of [
      'claude-sonnet-4-6',
      'claude-haiku-4-5-20251001',
      'claude-opus-4-20250514',
      'claude-3-5-sonnet-20241022',
      'anthropic/claude-opus-4.6',
    ]) {
      expect(sizeFor(model, width, height)).toEqual(seen);
    }
  });

  it.each([
    'claude-opus-5-6',
    'claude-haiku-5-5',
    'claude-opus-4-7',
    'anthropic/claude-opus-4.10',
    'claude',
  ])('is of the picture as it is for %s, up to 4784 squares', (model) => {
    expect(sizeFor(model, 1414, 2000)).toEqual([1414, 2000]);
    expect(sizeFor(model, 3840, 2160)).toEqual([2576, 1449]);
    expect(sizeFor(model, 2000, 2000)[0]).toBeLessThan(2000);
  });

  it('is of what the older models of OpenAI get', () => {
    for (const model of [
      'openai/gpt-4o',
      'gpt-4o-mini',
      'gpt-4.1',
      'gpt-5.1-codex',
      'openai/gpt-5',
    ]) {
      expect(sizeFor(model, 1191, 1684)).toEqual([768, 1086]);
    }
    expect(sizeFor('gpt-5.4-mini', 2000, 2000)).toEqual([1600, 1600]);
  });

  it.each([
    undefined,
    'gpt-5.6-sol',
    'gpt-6-astra',
    'gpt-5.5',
    'gpt-4.1-mini',
    'gpt-5-mini',
    'ollama/llava',
  ])('is in pixels of what was sent for %s', (model) =>
    expect(placesCountedBy(model)).toBe(PIXELS),
  );

  it('comes with a size only where that says something', () => {
    const picture = { width: 1075, height: 1520 };
    expect(toldSize(PIXELS, picture)).toEqual(picture);
    expect(toldSize(placesCountedBy('claude-sonnet-4-6'), picture)).toEqual({
      width: 924,
      height: 1307,
    });
    expect(toldSize(placesCountedBy('gemini-4-neon'), picture)).toBeNull();
    expect(toldSize(null, picture)).toBeNull();
  });
});

describe('the places that a chat asks for', () => {
  it('are of the model that runs, also where one app has those of several companies', () => {
    const agy = new AgyAcpProviderAdapter({});
    const inAgy = [undefined, 'gemini-4-neon-high', 'claude-opus-5-6-thinking'];
    expect(inAgy.map((id) => agy.countsPlaces(id).in)).toEqual([
      'thousandths',
      'thousandths',
      'pixels',
    ]);
    const openCode = new OpenCodeProviderAdapter({});
    const inOpenCode = ['google/gemini-4-neon', 'ollama/llava'];
    expect(inOpenCode.map((id) => openCode.countsPlaces(id).in)).toEqual(['thousandths', 'pixels']);
  });

  it('go with the message and into the tool', async () => {
    const heard: Array<{ places: string | undefined; tool: string }> = [];
    const { send } = await setup({
      adapter: {
        countsPlaces: () => placesCountedBy('gemini'),
        startTurn: (request) => {
          const run = async () => {
            if (request.lane !== 'textGeneration') {
              const tools = await listStudyTools(request);
              const tool = JSON.stringify(tools.find(({ name }) => name === 'draw_on_page'));
              heard.push({ places: request.places?.in, tool });
            }
            return { finalText: 'There.', stopReason: 'end_turn' };
          };
          const cancel = () => Promise.resolve();
          return Promise.resolve({ turnId: request.turnId, done: run(), cancel });
        },
      },
    });
    await send('Where is it?');
    expect(heard).toEqual([
      { places: 'thousandths', tool: expect.stringContaining('[ymin, xmin, ymax, xmax]') },
    ]);
  });
});
