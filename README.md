<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand/lockup-on-dark.svg">
  <img src="design/brand/lockup.svg" alt="Fairuz" height="56">
</picture>

**Read and learn with an AI tutor beside you.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/readme/app-dark.png">
  <img src="design/readme/app-light.png" alt="The window of Fairuz. On the left is a page of Newton’s Opticks, with a drawing of light that goes through a prism. On the right is a chat about that drawing, with links to other pages of the book.">
</picture>

Open a book, a paper or a whole course in Fairuz. When you don’t understand a line, select it and ask. When it is a figure, draw a box around it, or click it in an e-book. The answer stays beside the page, with links to the places it comes from.

Fairuz is free and open source, for Windows, Mac and Linux. The AI is the one you already have: Gemini, Claude or ChatGPT. Through [OpenCode](https://opencode.ai), it can also be a model on your own computer, or one that you have an API key for.

**[Download Fairuz](https://fairuz.app)**

## What it does

- **It explains** a passage, a figure, a formula, or a photo of your own work.
- **It reads along.** A chapter comes in parts that end where an idea ends, each with something to look out for. In a novel, it is told not to say what comes later.
- **It asks you questions,** made from your own pages. You can get a hint before you get the answer.
- **It makes plans.** Say when the exam is and how much time you have, and each day gets its part.
- **It keeps things together.** Notes, highlights, drawings on the page, whiteboards, maps and glossaries stay with the text they are about.

You can open PDFs, e-books, scans, photos, slides, Word files, web pages, plain text, and tables from Excel or in CSV, in any language, from left to right or from right to left. The menus are in English, French and Arabic.

Slides, Word files and older tables (`.xls`, `.ods`) need LibreOffice, which Fairuz offers to get for you. In a scan you can select and search words in Latin and Arabic letters, and in any other script you draw a box around them.

There is no version for phones, and copy-protected books don’t open. And like any AI, the tutor is sometimes wrong, and then it sounds as sure as when it is right. So follow the links.

## Get it

| Your system | The file |
| :-- | :-- |
| Windows 10 or 11 | From the [Microsoft Store](https://apps.microsoft.com/detail/9PFX9DD6MGHR), or the `.exe` |
| macOS 13 or later | `.dmg`, with `arm64` for a chip from Apple and `x64` for one from Intel |
| Ubuntu, Debian, Mint | `.deb`, then `sudo apt install ./Fairuz-linux-amd64.deb` |
| Any other Linux | `.AppImage`. Make it executable, then open it |

On Linux, you need a processor from Intel or AMD. The files are on [fairuz.app](https://fairuz.app) and under [Releases](https://github.com/zruq/fairuz/releases). The first time, your computer asks or warns you:

- **Windows** says nothing if you take Fairuz from the Microsoft Store. For the `.exe`, it says that it protected your PC, because I haven’t paid for a certificate. Choose **More info**, then **Run anyway**. If there is no such button, Smart App Control is on. Take the one from the Store then, or turn that off in the Windows Security app, which turns it off for every app.
- **macOS** asks whether you want to open an app from the internet. Choose **Open**. Fairuz is signed and notarized there.
- **Ubuntu 24.04 or later:** take the `.deb`. The AppImage opens there too, but without the sandbox that protects you from harmful files.

To see that a file was really built from this code, run `gh attestation verify <file> --repo zruq/fairuz` with the [GitHub CLI](https://cli.github.com).

The first time you use Fairuz, it asks which AI you have and helps you sign in. Gemini works with a Google account of your own if you are 18 or older, and ChatGPT with a free account too. Claude needs a paid plan. [Which one to choose](https://fairuz.app/get-started/)

## Where your files go

They stay on your computer, and so do your notes and chats. There is no account, and no server that keeps anything of yours.

When you make a project or ask something, what is needed for it goes to the AI you chose: pages of your files, and sometimes your notes, highlights, earlier chats and quiz answers, or which pages you had open and for how long. The terms of your account there apply. [Everything that goes out](https://fairuz.app/privacy/)

You can save the notes and chats of a project as Markdown, or everything you have as one backup file.

## Build it yourself

You need [Node.js](https://nodejs.org) 26.15.1 or later and [pnpm](https://pnpm.io) 12.

```sh
git clone https://github.com/zruq/fairuz.git
cd fairuz
pnpm install
pnpm dev
```

That opens the app and follows your changes. What you do in it is kept apart from a Fairuz that you installed. `pnpm package` makes the installers for your system, in `apps/desktop/release/`.

It is all TypeScript: Electron, React, a local Node server and SQLite. [`docs/architecture.md`](docs/architecture.md) shows you around, [`docs/security.md`](docs/security.md) says what Fairuz protects you from, and [`docs/providers.md`](docs/providers.md) how it runs each AI.

## Take part

- **Something is wrong or missing?** [Open an issue](https://github.com/zruq/fairuz/issues) or write to <hello@fairuz.app>. For a weakness in security, see [`SECURITY.md`](SECURITY.md).
- **Make a plugin.** You don’t have to know how to program: [your coding agent can write it](plugins/README.md).
- **Add a study aid.** That is [a text file](skills/README.md) which tells the tutor what to do.
- **Write code, or add a language.** [`CONTRIBUTING.md`](CONTRIBUTING.md) says how to begin.

## License

[MIT](LICENSE), for the code. What the website shows and plays has its own: [pictures](apps/site/src/pictures/CREDITS.md), [sounds](apps/site/src/sounds/CREDITS.md) and [fonts](apps/site/src/fonts/README.md).

Claude, ChatGPT, Gemini and OpenCode, their names and their logos, belong to the companies behind them, which have nothing to do with Fairuz.
