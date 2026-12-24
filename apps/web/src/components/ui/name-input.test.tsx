// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { ItemContextMenu } from './item-menu.tsx';
import { NameInput } from './name-input.tsx';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('keeps its right click from the menu of the row it stands in', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onDone = vi.fn();
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () =>
    root.render(
      <ItemContextMenu
        row={<div />}
        onRename={() => undefined}
        onDelete={() => undefined}
        renameLabel="Rename"
        deleteLabel="Delete"
        finalFocus={() => true}
      >
        <span>row</span>
        <NameInput
          name="wordl"
          label="Name"
          maxLength={80}
          inputRef={createRef()}
          onDone={onDone}
          className=""
        />
      </ItemContextMenu>,
    ),
  );
  const rightClick = async (selector: string) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    await act(async () => void document.querySelector(selector)!.dispatchEvent(event));
    return event.defaultPrevented;
  };
  // The shell hears only of a click that nobody took.
  expect(await rightClick('input')).toBe(false);
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  expect(await rightClick('span')).toBe(true);
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  await act(async () => root.unmount());
});
