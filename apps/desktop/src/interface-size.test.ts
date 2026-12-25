import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  changedSize,
  interfaceSizeOf,
  setInterfaceSize,
  sizeMenuItems,
  trafficLightsAt,
} from './interface-size.ts';

function windowAt(factor: number) {
  return {
    webContents: {
      getZoomFactor: () => factor,
      setZoomFactor: vi.fn(),
      send: vi.fn(),
    },
    setTitleBarOverlay: vi.fn(),
    setWindowButtonPosition: vi.fn(),
  };
}

describe('the size of the interface', () => {
  it('goes through the sizes of Settings, up to the last', () => {
    expect(changedSize(1, 1)).toBe(1.1);
    expect(changedSize(1, -1)).toBe(0.9);
    expect(changedSize(1.5, 1)).toBe(1.5);
    expect(changedSize(0.8, -1)).toBe(0.8);
    expect(changedSize(1.25, 0)).toBe(1);
  });

  it('takes any other factor for the closest one', () => {
    expect(interfaceSizeOf(windowAt(0.8333))).toBe(0.8);
    expect(interfaceSizeOf(windowAt(1.2))).toBe(1.25);
    expect(interfaceSizeOf(windowAt(4))).toBe(1.5);
  });

  it('keeps the buttons of the window as high as the header, and tells the page', () => {
    const window = windowAt(1);
    setInterfaceSize(window, 1.5, false);
    expect(window.webContents.setZoomFactor).toHaveBeenCalledWith(1.5);
    expect(window.setTitleBarOverlay).toHaveBeenCalledWith({ height: 72 });
    expect(window.setWindowButtonPosition).not.toHaveBeenCalled();
    expect(window.webContents.send).toHaveBeenCalledWith('fairuz:interface-size', 1.5);

    const mac = windowAt(1);
    setInterfaceSize(mac, 1.25, true);
    expect(mac.setWindowButtonPosition).toHaveBeenCalledWith({ x: 16, y: 22 });
    expect(mac.setTitleBarOverlay).not.toHaveBeenCalled();
    expect(trafficLightsAt(1)).toEqual({ x: 16, y: 16 });
  });

  it('has a key for it without Shift, and those of the number pad', () => {
    const change = vi.fn();
    const items = sizeMenuItems(change);
    const press = (accelerator: string) => {
      const { click } = items.find((one) => one.accelerator === accelerator)!;
      (click as unknown as () => void)();
      return change.mock.lastCall?.[0] as number;
    };
    expect(press('CmdOrCtrl+Plus')).toBe(1);
    expect(press('CmdOrCtrl+=')).toBe(1);
    expect(press('CmdOrCtrl+numadd')).toBe(1);
    expect(press('CmdOrCtrl+-')).toBe(-1);
    expect(press('CmdOrCtrl+0')).toBe(0);
    // One line each, on a Mac, where the menu shows.
    const shown = items.filter(({ visible }: MenuItemConstructorOptions) => visible);
    expect(shown.map(({ label }) => label)).toEqual(['Actual Size', 'Zoom In', 'Zoom Out']);
  });
});
