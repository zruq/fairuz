import desktopPackage from '../../desktop/package.json' with { type: 'json' };

/** Fairuz's one version number: `apps/desktop/package.json`, inlined when the server is bundled. */
export const APP_VERSION: string = desktopPackage.version;
