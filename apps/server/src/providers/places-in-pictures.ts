interface Size {
  width: number;
  height: number;
}

/** How a model says where something is in a picture, so that the tutor can draw round it. */
export interface PlaceCounting {
  /** In pixels, x before y. Or, as Gemini, from 0 to 1000 on each side, and y before x. */
  in: 'pixels' | 'thousandths';
  /** How large a picture is in that. */
  sizeOf: (picture: Size) => Size;
}

/** What a picture is made smaller for before the model sees it: its pixels are of the smaller one. */
interface Limits {
  longSide: number;
  shortSide?: number;
  /** How many squares of `patch` pixels it may take to cover it. */
  patch: number;
  patches: number;
}

function within({ longSide, shortSide = Infinity, patch, patches }: Limits): PlaceCounting {
  return {
    in: 'pixels',
    sizeOf: (picture) => {
      const longest = Math.max(picture.width, picture.height);
      const scaled = (side: number, long: number) =>
        Math.max(1, Math.round((side * long) / longest));
      for (let long = longest; ; long--) {
        const size = { width: scaled(picture.width, long), height: scaled(picture.height, long) };
        const [across, down] = [Math.ceil(size.width / patch), Math.ceil(size.height / patch)];
        const fits =
          Math.max(across, down) * patch <= longSide &&
          Math.min(size.width, size.height) <= shortSide &&
          across * down <= patches;
        if (fits || long <= 1) return size;
      }
    },
  };
}

/** In pixels of the picture as it was sent. */
export const PIXELS: PlaceCounting = {
  in: 'pixels',
  sizeOf: ({ width, height }) => ({ width, height }),
};

/** https://aistudio.google.com/docs/image-understanding#object-detection (as of 2026-12-27) */
const THOUSANDTHS: PlaceCounting = {
  in: 'thousandths',
  sizeOf: () => ({ width: 1000, height: 1000 }),
};

/** https://platform.claude.com/docs/en/build-with-claude/vision-coordinates (as of 2026-12-27) */
const CLAUDE = within({ longSide: 2576, patch: 28, patches: 4784 });
const CLAUDE_BEFORE_4_7 = within({ longSide: 1568, patch: 28, patches: 1568 });

/** https://developers.openai.com/api/docs/guides/images-vision#model-sizing-behavior (as of 2026-12-27) */
const GPT_5_4 = within({ longSide: 2048, patch: 32, patches: 2500 });
const GPT_IN_TILES = within({ longSide: 2048, shortSide: 768, patch: 32, patches: Infinity });

/**
 * By the name of a model, whoever runs it, and only where its company says so. All others count in
 * pixels of what they were sent.
 */
export function placesCountedBy(model = ''): PlaceCounting {
  const name = model.toLowerCase();
  if (name.includes('gemini')) return THOUSANDTHS;
  if (name.includes('claude')) {
    const [, major, minor = '0'] =
      /claude-(?:[a-z]+-)?(\d+)(?:[-.](\d{1,2})(?!\d))?/.exec(name) ?? [];
    // An alias has no number, and stands for a new one.
    const isOld = Number(major) < 4 || (major === '4' && Number(minor) < 7);
    return isOld ? CLAUDE_BEFORE_4_7 : CLAUDE;
  }
  if (/gpt-5[.-]4(?!\d)/.test(name)) return GPT_5_4;
  if (/gpt-(?:4o|(?:4[.-]1|5(?:[.-]1)?)(?![.\d]|-\d|-mini|-nano))/.test(name)) return GPT_IN_TILES;
  return PIXELS;
}

/** The size to tell a model that a picture has. Null where that says nothing about places. */
export const toldSize = (places: PlaceCounting | null, picture: Size): Size | null =>
  places?.in === 'pixels' ? places.sizeOf(picture) : null;
