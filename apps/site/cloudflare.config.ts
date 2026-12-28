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
    // Only `main` is built there, and nothing has a fixed address at `workers.dev`. A version put there
    // by hand (`deploy:preview`) gets one, and search engines are asked to leave it out.
    workersDev: false,
    previewUrls: true,
    assets: {
      htmlHandling: 'force-trailing-slash',
      notFoundHandling: '404-page',
    },
  },
};
