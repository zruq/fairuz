/**
 * Tells the page that it may offer to delete everything. The main process appends it to the renderer's
 * `process.argv`. Without imports, like `system-languages.ts`, for the sandboxed preload.
 */
export const CAN_DELETE_ARGUMENT = '--fairuz-can-delete-everything';
