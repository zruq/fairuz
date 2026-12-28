# Take part

Thank you for looking in here. You don't have to write code to help: a report of what went wrong is worth a lot, and so is a wrong word that you found in your language.

## Where to begin

From small to large:

1. **A study aid** is one text file that tells the tutor what to do. No code, and you see the effect at once. [How they are written](skills/README.md)
2. **A plugin** adds something of its own: a page, a button, something to save, a tool for the tutor. It is a folder that you keep yourself, so nobody has to agree to it. [How to make one](plugins/README.md)
3. **The app itself.** For more than a small fix, please [open an issue](https://github.com/zruq/fairuz/issues) first and say what you want to do. I look after Fairuz on my own, and don't want you to work on something that I can't take.

**A new language** is welcome as a pull request, and it doesn't have to be complete. [How to add one](#add-a-language)

You may write code with an AI. Let it read [`AGENTS.md`](AGENTS.md) first, and read yourself what it wrote before you send it.

## Run it

You need [Node.js](https://nodejs.org) 26.15.1 or later and [pnpm](https://pnpm.io) 10.

```sh
git clone https://github.com/zruq/fairuz.git
cd fairuz
pnpm install
pnpm dev --user-data-dir="$HOME/fairuz-try"
```

The folder holds the data of this copy, so you can delete it whenever you like. It can't be in `/tmp`.

For the tutor you need one of the four AI tools on your computer. What you ask counts toward your own account. Without one you can still read, take notes and draw.

[`docs/architecture.md`](docs/architecture.md) shows you around in the code.

## Before you open a pull request

```sh
pnpm check
pnpm test
pnpm i18n:check
```

- `pnpm check` looks at format, lint and types. `pnpm exec vp check --fix` repairs what it can.
- `pnpm test` runs all tests, which takes a while. For one file: `pnpm exec vp test <path>`. No test calls a real AI.
- `pnpm i18n:check` fails when a text of the window is missing in the catalogs. Run `pnpm i18n:extract`, then fill in the French and the Arabic. If you don't speak one of them, leave it empty and say so in the pull request. One test fails then, and I'll help with the words.

One pull request does one thing. Say in it what changes for the people who use Fairuz, and how you tried it. For something that can be seen, add a picture.

By sending it, you agree that it is published under the [MIT license](LICENSE).

## Add a language

What isn't translated yet shows in English, so you can send a part and go on later. Open the pull request early, as a draft, so that nobody else starts on the same language.

For Spanish, which is `es`:

1. Add `'es'` to `UiLocaleSchema` in `packages/contracts/src/rpc.ts`, and to `locales` in `apps/web/lingui.config.ts`.
2. Run `pnpm i18n:extract`. It makes `apps/web/src/locales/es.po`, with all the words of the app.
3. Load that file in `apps/web/src/i18n/i18n.ts`, and add `'es'` to the list in `apps/web/src/components/settings/general-settings.tsx`.
4. Run `pnpm check`. It names the two places that are still missing the language.
5. Translate in `es.po`, by hand or with a program such as [Poedit](https://poedit.net). The lines above a text say where it stands and what to look out for. Choose your language in the settings of Fairuz to see it there.

When every text is translated, add `'es'` to `TARGET_LOCALES` in `apps/web/src/i18n/catalogs.test.ts`, and the tests look after it from then on.

The plugins, the study aids and the website have words of their own. They can come later. Open an issue when you get there, because the code isn't ready for more languages everywhere.

A wrong word in a language that is there: correct it in its `.po` file, and send the pull request.

You're not at GitHub? Write to <hello@fairuz.app>.

## Something else

- **A weakness in security:** please not as an issue. See [`SECURITY.md`](SECURITY.md).
- **Anything else:** <hello@fairuz.app>
