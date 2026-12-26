/**
 * Where the site is: a Worker at Cloudflare that has nothing but the files of `dist`, and no code of
 * its own. Cloudflare builds it from `main` and puts it there. Without this file it would make a new
 * site under another name.
 *
 * At Cloudflare, Web Analytics has to be off for the domain: the privacy page says that nobody is
 * counted.
 */
export default {
  worker: {
    name: 'fairuz-site',
    compatibilityDate: '2026-12-25',
    domains: ['fairuz.app'],
    // `main` has no fixed address at `workers.dev`. The branch `staging` gets one, and so does every
    // single version, under a number. Search engines are asked to leave them out.
    workersDev: false,
    previewUrls: true,
    assets: {
      htmlHandling: 'force-trailing-slash',
      notFoundHandling: '404-page',
    },
  },
};
