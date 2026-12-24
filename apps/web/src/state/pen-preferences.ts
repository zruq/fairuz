import { INK_COLORS, INK_SIZES, type InkColor } from '@fairuz/contracts';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** How many inks stand in the toolbar. */
const AT_HAND = 4;
const USUAL = {
  atHand: ['black', 'blue', 'red', 'green'] as readonly InkColor[],
  color: 'black' as InkColor,
  size: INK_SIZES[1] as number,
  hasPen: false,
};

interface PenPreferences {
  /** The inks in the toolbar. */
  atHand: readonly InkColor[];
  /** The one that draws, which is always at hand. */
  color: InkColor;
  size: number;
  /** A pen was used on this computer. Until then a finger draws, and from then on it scrolls. */
  hasPen: boolean;
  /** One that is not at hand takes the place of the one that draws. */
  pick: (color: InkColor) => void;
  setSize: (size: number) => void;
}

function read(saved: unknown): Pick<PenPreferences, keyof typeof USUAL> {
  const { atHand, color, size, hasPen } = (saved ?? {}) as Partial<PenPreferences>;
  const inks = Array.isArray(atHand)
    ? [...new Set(atHand.filter((ink) => INK_COLORS.includes(ink)))]
    : [];
  const known = inks.length === AT_HAND ? inks : USUAL.atHand;
  return {
    atHand: known,
    color: color && known.includes(color) ? color : known[0]!,
    size: INK_SIZES.find((one) => one === size) ?? USUAL.size,
    hasPen: hasPen === true,
  };
}

export const usePenPreferences = create<PenPreferences>()(
  persist(
    (set) => ({
      ...USUAL,
      pick: (color) =>
        set((s) => ({
          color,
          atHand: s.atHand.includes(color)
            ? s.atHand
            : s.atHand.map((ink) => (ink === s.color ? color : ink)),
        })),
      setSize: (size) => set({ size }),
    }),
    {
      name: 'fairuz.pen',
      storage: createJSONStorage(() => window.localStorage),
      partialize: ({ atHand, color, size, hasPen }) => ({ atHand, color, size, hasPen }),
      merge: (persisted, current) => ({ ...current, ...read(persisted) }),
    },
  ),
);
