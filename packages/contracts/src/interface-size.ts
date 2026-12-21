/**
 * How large everything in the window is, as a factor. Chosen in Settings and with the keys of the
 * menu, which go through the same ones. The shell has them applied and kept by the browser.
 */
export const INTERFACE_SIZES = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;
export type InterfaceSize = (typeof INTERFACE_SIZES)[number];

/** The one closest to any other factor. */
export function interfaceSizeNear(factor: number): InterfaceSize {
  return INTERFACE_SIZES.reduce((best, size) =>
    Math.abs(size - factor) < Math.abs(best - factor) ? size : best,
  );
}

/** One larger or smaller, up to the last. */
export function stepInterfaceSize(size: InterfaceSize, direction: 1 | -1): InterfaceSize {
  return INTERFACE_SIZES[INTERFACE_SIZES.indexOf(size) + direction] ?? size;
}
