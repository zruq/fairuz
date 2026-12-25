import { type InterfaceSize, interfaceSizeNear, stepInterfaceSize } from '@fairuz/contracts';
import type { BrowserWindow, MenuItemConstructorOptions, WebContents } from 'electron';

/** Matches the renderer header (`h-12`). */
export const TITLE_BAR_HEIGHT = 48;
/** Of the three buttons on a Mac. */
const TRAFFIC_LIGHTS = { x: 16, height: 16 };

type SizedWindow = Pick<BrowserWindow, 'setTitleBarOverlay' | 'setWindowButtonPosition'> & {
  webContents: Pick<WebContents, 'getZoomFactor' | 'setZoomFactor' | 'send'>;
};

/** Where those buttons stand: in the middle of the header, whatever its height. */
export const trafficLightsAt = (size: InterfaceSize) => ({
  x: TRAFFIC_LIGHTS.x,
  y: Math.round((TITLE_BAR_HEIGHT * size - TRAFFIC_LIGHTS.height) / 2),
});

/** The browser keeps it for the page, also until the next start. */
export const interfaceSizeOf = (window: SizedWindow): InterfaceSize =>
  interfaceSizeNear(window.webContents.getZoomFactor());

export function setInterfaceSize(window: SizedWindow, size: InterfaceSize, isMac: boolean): void {
  window.webContents.setZoomFactor(size);
  // The system draws the buttons of the window over the header, and does not zoom them.
  if (isMac) window.setWindowButtonPosition(trafficLightsAt(size));
  else window.setTitleBarOverlay({ height: Math.round(TITLE_BAR_HEIGHT * size) });
  window.webContents.send('fairuz:interface-size', size);
}

/** 1 for larger, -1 for smaller, 0 for the usual size. */
export type SizeChange = 1 | -1 | 0;

export const changedSize = (size: InterfaceSize, change: SizeChange): InterfaceSize =>
  change === 0 ? 1 : stepInterfaceSize(size, change);

/**
 * Electron's own items for this go through other sizes, and leave out the key that has the plus on
 * it, which most people press without Shift.
 */
export function sizeMenuItems(change: (by: SizeChange) => void): MenuItemConstructorOptions[] {
  const item = (label: string, by: SizeChange, key: string, more: string[]) =>
    [key, ...more].map((name, at) => ({
      label,
      accelerator: `CmdOrCtrl+${name}`,
      visible: at === 0,
      click: () => change(by),
    }));
  return [
    ...item('Actual Size', 0, '0', ['num0']),
    ...item('Zoom In', 1, 'Plus', ['=', 'numadd']),
    ...item('Zoom Out', -1, '-', ['numsub']),
  ];
}
