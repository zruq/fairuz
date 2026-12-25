import { PLUGIN_SCHEME } from '@fairuz/contracts';

/** The address of a file of an added plugin, which the desktop shell serves. */
export const pluginAddress = (id: string, file: string) =>
  `${PLUGIN_SCHEME}://${id}/${file.split('/').map(encodeURIComponent).join('/')}`;
