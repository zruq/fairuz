// Compiled by @lingui/vite-plugin: importing a `.po` catalog yields its compiled messages.
declare module '*.po' {
  export const messages: import('@lingui/core').Messages;
}
