import type { Session } from 'electron';

/** What the app's own page uses: copying and pasting, and saving a board's drawing as a picture. */
const FOR_THE_PAGE: ReadonlySet<string> = new Set(['clipboard-read', 'clipboard-sanitized-write']);

/**
 * Allowed whoever asks. A video on a board fills the screen from a frame, and Electron cannot say
 * that a picture is being saved from the page; both only happen after the learner's own click.
 */
const FOR_ANY_FRAME: ReadonlySet<string> = new Set(['fullscreen', 'fileSystem']);

export function isPermitted(permission: string, isMainFrame: boolean): boolean {
  return FOR_ANY_FRAME.has(permission) || (isMainFrame && FOR_THE_PAGE.has(permission));
}

/** Refuses the window all it does not need: the microphone, the camera, the location and so on. */
export function limitPermissions(
  session: Pick<Session, 'setPermissionRequestHandler' | 'setPermissionCheckHandler'>,
): void {
  session.setPermissionRequestHandler((_contents, permission, answer, { isMainFrame }) =>
    answer(isPermitted(permission, isMainFrame)),
  );
  session.setPermissionCheckHandler((_contents, permission, _origin, { isMainFrame }) =>
    isPermitted(permission, isMainFrame),
  );
}
