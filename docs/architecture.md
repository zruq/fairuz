# How Fairuz is built

A tour for somebody who opens the code for the first time. It says what the parts are, how they talk to each other, and which file to open for what. The comments in the code go into the details.

Short paths: `components/`, `state/`, `lib/` and `i18n/` are in `apps/web/src`, and all others in `apps/server/src`.

Some words mean the same everywhere in the code. The **learner** is the person who uses Fairuz, and the **tutor** is the AI that answers. A **project** holds files, chats, notes and all else about one thing to learn. A **resource** is a file in a project. A **crop** or **capture** is a passage or an area somebody selected in one, and **ink** is what they drew on it. A **thread** is a chat, and a **turn** is one reply. A **provider** is one of the four AI tools. A **skill** is a study aid. An **artifact** is a quiz (an **assessment**) or the page of a mistake, and an **item** is what a plugin saved.

## The parts

```mermaid
flowchart LR
  window["Window<br/>apps/web"]
  shell["Shell<br/>apps/desktop"]
  server["Server<br/>apps/server"]
  data[("SQLite and files")]
  cli["AI tool<br/>Claude Code, Codex,<br/>Antigravity or OpenCode"]
  shell -- "opens, guards,<br/>and does small jobs for" --> window
  shell -- "starts" --> server
  window -- "requests and events<br/>over a WebSocket" --> server
  server --- data
  server -- "starts one for each reply" --> cli
  cli -- "calls the tutor's tools<br/>over MCP" --> server
```

- **The server** (`apps/server`) owns everything: the database, the files, and every process of an AI. It is an ordinary Node program that listens on this computer only. It begins in `cli.ts`, and `server.ts` puts its parts together.
- **The window** (`apps/web`) is a React app. It has no access to files and knows nothing by itself: it asks the server, and shows what comes back.
- **The shell** (`apps/desktop`) is the Electron part. It starts the server as a process of its own, opens the window, and does what only Electron can do, such as laying out the page of a book, opening a web page or installing an update.
- **The contracts** (`packages/contracts`) are Zod schemas for what goes from one part to another, and for what is saved. Who gets something from outside checks it against them.
- **Beside the app** there are the website (`apps/site`) and a small program that turns a problem report into an email (`apps/reports`).

The window and the server talk over one WebSocket. The window sends a request such as `threads.sendMessage` and gets one answer. The server also sends events that nobody asked for, such as a piece of a reply. All of both are in `packages/contracts/src/rpc.ts`. Whole files, pictures, the text of e-books and activities go over HTTP instead.

Data comes through TanStack Query. Nobody sees an empty page: the last one stays until the next has loaded what it shows, and a line runs under the title bar meanwhile (`LoadingLine`). Two things see to that:

- TanStack Router reads a project, or the list of them, before it goes there (`loadBeforeOpening`, in the root route). What depends on the page that is drawn asks `useShownPath` and not `useLocation`, which is ahead. A project opens at an address that names its tab and its chat (`openingAddress`), because each new address draws the window again.
- A page can load more once it is drawn, such as a file or an editor. `HeldPage` keeps a still of the last page over it until then, around the whole window and around each side with tabs. `Opening` holds the page back that it is on, and so does whatever calls `useHoldsPage`.

Code that the first screen does without is a `lazyPart`, which is loaded when the window is idle.

The window also has a line to the shell, `window.fairuz` (`apps/desktop/src/preload.ts`), for what a page in a browser can't do: where the server is, handing over a file, updates, the spelling, a problem report.

The server asks the shell for things over a channel of their own (`shell-channel.ts`), since the shell started it. When the server runs without the shell, as in most tests, it can do all but those.

Two more things run apart from the server, because a bad page or a bad program could make it hang: the text on scanned pages is read in `page-reader/`, and Python that the tutor writes runs in `sandbox/`. What that has besides the standard library is in `apps/server/python-packages`, which `pnpm install` downloads.

## What is saved, and where

What Fairuz saves is in one folder. For the installed app that is `~/.config/Fairuz` on Linux, `~/Library/Application Support/Fairuz` on a Mac and `%LOCALAPPDATA%\Fairuz` on Windows. From the Microsoft Store it is `%USERPROFILE%\Fairuz`, because Windows deletes what such an app makes in `AppData` together with the app. When somebody has a folder with that name already, it is `%USERPROFILE%\Fairuz AI Tutor`. `pnpm dev` has one of its own, `@fairuz/desktop`, unless it gets `--user-data-dir`. The AI tools keep their sessions in their own folders.

| In that folder | What it is |
| :-- | :-- |
| `fairuz.sqlite` | The database: projects, chats, notes, quizzes, items of plugins, the text of pages, settings |
| `library/` | Files as they were added, the text and the PDFs made from them, and pictures of passages and drawings |
| `profile.md` | What the learner told the tutor about themselves |
| `plugins/` | Plugins somebody added |
| `workspaces/` | A folder for each project, in which its AI runs. It holds copies, and nothing that is needed again |
| `backups/` | Copies of the database from before an upgrade, or before new code of a plugin ran |
| `before-restore/` | All that was there before a backup was put back |
| `libreoffice/` | LibreOffice, if Fairuz got it |
| `installed-tools/` | An empty file for each AI tool that Fairuz installed, named after its command |
| `logs/` | Errors, without what people read or wrote |
| `browser/` | What Chromium keeps for itself |

`browser/` also holds what the window keeps by itself: which tabs are open, and **what somebody wrote and has not sent yet**. So it is no cache that can be emptied.

**The database** is SQLite, through the module that comes with Node. `db.ts` has most of the queries. The tables are in `schema/first-version.ts`, and every change since then is a step in `schema/steps.ts`. What a row looks like outside of the database is in `packages/contracts/src/domain.ts`. A database gets the steps it has not had yet when Fairuz starts, after a copy was made (`database-startup.ts`). The comment above the steps has the rules for a new one.

**Search** in a project works on an index of words in the same database (`search/`). It compares words without accents, finds “groupe” for “groupes”, and also a word that a line broke in two. “Find in this file” is something else: it looks for the letters just as they were typed (`packages/contracts/src/find-text.ts`).

**A backup** is a zip file with the database, the library, the profile and the added plugins (`backup/`). When a backup is put back, it is first unpacked beside the data. At the next start, the two change places. So the data is never half old and half new, even if the computer goes off.

## How files are read

Everything in Fairuz counts in pages, but there are two kinds of files:

- **A PDF stays pages.** Photos are made into a PDF, a page each. Slides and Word files are turned into one by LibreOffice (`office/`).
- **A text stays text.** An e-book, a web page, Markdown or a plain text file is shown as text that fits the window. When it is added, it is cut into pages once (`texts/cuts.ts`): where the printed book has them, if the file says so, and else about every 2,200 characters.

That difference shows in one type, `Spot` (`packages/contracts/src/spots.ts`). It says where something is: boxes on a page, or characters in a text. Only code that finds, marks or draws something has to look at which it is.

In a text, a place is counted in characters **without the spaces**, from the start of its part. The server counts them when it reads the file (`documents/reading-text.ts`), and the window counts them again in what it shows (`lib/text-index.ts`). When a highlight is in the wrong place, the two don't agree.

What was read from a text is saved beside the file, and read from there afterwards. Highlights and links count its letters. So a better way of reading files must only be used for files that are added later, or everything that points into the old ones would move.

**A table is a text as well** (`tables/`): a CSV file, or the sheets of a workbook. Each page of it is a part of its own with some of the rows, so that highlights, search, links and the tutor's tools work as in any other text. The letters of the columns, the numbers of the rows and the header that is there again on each page are only drawn around the cells, and are no text of the file. The tutor reads them too. Fairuz reads CSV and `.xlsx` itself. LibreOffice makes an `.xlsx` of `.xls` and `.ods` first.

With its pages, the text of a table keeps all of its rows as plain CSV, one for each sheet, and what is in each column (`tables/about.ts`). That is what Python gets. It never gets a part of a sheet: a sum of half a table is wrong, and nothing shows it. Of a very large table, only the first rows are on pages.

`resources/library-service.ts` is where a file comes in:

1. The shell tells the server where the file is and gives the window an id for it, so the window never names a path. Photos, and files out of a zip, are sent instead.
2. The server looks at the end of its name to know how to read it. The name is also its title, until somebody gives it a better one.
3. It reads the table of contents, the numbers printed on the pages, and the text. A long PDF goes on being read in the background.
4. It keeps the file under the checksum of what is in it. One that can't be read is not kept.
5. Pages without text, or with a text that isn't what they show, are read from their picture by Tesseract (`page-reader/`), which knows Latin and Arabic letters.

None of this sends anything to an AI.

PDFs are drawn by PDFium, compiled to WebAssembly, both in the window (`lib/pdfium-browser.ts`) and in the server (`pdf/pdfium-service.ts`). Texts are drawn by the browser: in the window in a frame that runs no scripts (`components/reading/`), and for the tutor in a hidden window of the shell (`apps/desktop/src/page-painter.ts`).

## How a message travels

Somebody selects a passage, writes a question and presses Enter.

1. **In the window,** the passage was saved as a crop when they chose **Add to chat**. The message goes out as `threads.sendMessage`, with what else belongs to it: the ids of passages and drawings, what is open in front of them, a study aid they picked, and which AI answers.
2. **The server** hands it to `ProviderManager` (`providers/manager.ts`), whose `runTurn` does the rest.
3. **It writes the prompt.** The system prompt says who the tutor is and how it works, which study aids there are, and what the learner said about themselves and the project. In front of the message come short lines in square brackets about right now: the date, the page they are on, how much may still be read, what changed since the last message.
4. **It registers a session for the tools.** The MCP server (`mcp/mcp-server.ts`) gives out a token for this one reply. The list of tools does not change until the reply is over.
5. **An adapter starts the AI tool,** in the folder of the project. There is one adapter for each of the four, and all speak the same language towards the server (`providers/types.ts`). [providers.md](providers.md) has what is special about each.
6. **Only now is the message saved.** So if the tool did not start, the chat is as it was.
7. **The reply comes in pieces.** The adapter turns what its tool prints into events of one kind (`ProviderEvent`), and the server passes them on to the window. When the AI calls a tool, that comes in over MCP, and shows in the chat as a step.
8. **At the end,** the reply is saved with its steps and what it made. The session of the tools ends, and the process does too.

The next message starts a new process. It goes on with the session that the AI tool kept, so not everything has to be sent again. When somebody edits an old message or asks for another reply, that session would know too much, and another AI has none at all. Then the server begins a new one and tells it what was said before.

**Short jobs without a chat,** such as naming a chat or grading a written answer, go through `runTextGeneration`. They get no tools.

**When a grade depends on a calculation,** the grader writes a short Python program for that answer instead of a grade. Fairuz runs it in the sandbox and asks once more, with what it printed (`workflows/grading-calculations.ts`). The other answers get their grades without waiting for it. There is one such round for each grading, and it has a limit of time. When a program fails, the answer is graded without it. The result is only one thing for the grader to go by, and the learner doesn't see it.

**Helpers** read long material (`providers/reading-helpers.ts`). An AI gets worse when it holds too much at once, so there is a limit on what one reply and one chat may read (`tools/reading-budget.ts`). For more, the tutor sends helpers. Each is a short run of the same AI whose tools only read pages, and hands back what it found.

## The tutor's tools

What the tutor can do is a list of tools: read a page, search, look at a picture of a page, save a quiz, write in a note, mark a passage, open something in the window. They are in `apps/server/src/tools`. `tool-handlers.ts` puts them together and runs them.

All four AIs get them over MCP, a standard way of offering tools to an AI. So a tool is written once. It needs:

- a schema for its input in `packages/contracts/src/tools.ts` or a file beside it,
- its description in `tools/`, with the input once more as JSON schema, which is what the AI gets (`tool-schemas.test.ts` compares the two),
- a `case` in `tool-handlers.ts` that runs it, and an event if it changes something that is on the screen,
- words for the step that people see in the chat, in `apps/web/src/lib/tool-labels.ts`.

Only a short form of each step is saved with the reply. If the app needs all of it again later, as with a question to the learner, add the tool to `ALWAYS_KEPT` and `KEPT_WHOLE` in `providers/turn-steps.ts`.

What a tool returns from a file or a note is marked as material that must not be obeyed. A mistake in the input is answered with a sentence that says what to do instead, since the AI reads it and tries again.

## Study aids

A study aid is a Markdown file in `skills/`. The head of the file has the words for the menu, in three languages. The body tells the tutor what to do. [The README there](../skills/README.md) has the format.

When somebody picks one, its message goes out like any other, and the body goes along (`skills/skill-recipe.ts`). For a quiz, the app adds what holds for every quiz, such as reading the pages first. When somebody asks for the same thing in their own words, the tutor fetches the same text with the tool `get_recipe`, so both ways lead to the same.

A study aid needs no code. A few have some, such as the setup of a new project and reading together. The files are read again as soon as they change, so you can try one while the app runs. The study aids of plugins are in their folders, in `aids/`.

To study with, the core itself has quizzes, pages of mistakes and notes. Everything else is an item of a plugin.

What a quiz and a note say is Markdown. A picture in it is a link to one that Fairuz has: `![what is to be seen](fairuz-drawing:<id>)` (`packages/contracts/src/pictures.ts`). A note can also show a part of a page (`fairuz-crop:<id>`), which goes with its file. A quiz gets a copy instead (`workflows/question-pictures.ts`), because an answer outlives the file, and then it has to be known what was asked.

## Plugins

A plugin adds something of its own: a page, a kind of item, a button on a selected passage, tools for the tutor, study aids. It is a folder with a `plugin.json`, which says what it has, and a `plugin.tsx`, which does it. [`plugins/AGENTS.md`](../plugins/AGENTS.md) shows how to write one, and [`plugins/fairuz.d.ts`](../plugins/fairuz.d.ts) is everything one can use.

The calendar, whiteboards, activities, glossaries, maps, study plans and "what to know first" are plugins as well. They are built with the app and listed in `plugins/ours.ts` and `apps/web/src/plugins/ours.ts`. They use the same API as any other, but for `interactive`, the activities. Part of that is in the server and the shell, because it runs code that an AI wrote.

- **The code runs in the window,** beside the app itself. The server never runs any of it. For added plugins, it turns TypeScript into JavaScript and hands it to the window (`apps/server/src/plugins`, `apps/web/src/plugins/added`).
- **What a plugin saves is an item** (`plugin-items/`). All items are in one table, whichever plugin they are from. The core gives each of them a tab, a place in the sidebar, search, links, undo, export and backup. The core never looks into the data of an item. Its plugin says what the tutor reads of it.
- **A tool of a plugin** is described in its `plugin.json`. When the tutor calls it, the server asks the window to run it and waits for the answer (`plugin-tool-calls.ts`). A call can save something only while somebody waits for it, so what comes too late changes nothing.
- **Working with the tutor on an item** step by step, such as on one day of a study plan, is done by the core for all plugins (`work/`).

## The window

- **What comes from the server** is kept by TanStack Query. Most queries are in `state/query-options.ts` and `state/use-workbench-data.ts`. Requests go through `lib/rpc-client.ts`.
- **What is going on right now,** such as a reply that is being written, is in `state/workbench-store.ts`.
- **How a change gets to the screen:** the server saves it and sends an event. `handleServerEvent` in `state/workbench-store.ts` gets every event, and changes or fetches again what TanStack Query holds under a key from `state/query-keys.ts`. If you forget the event, the window goes on showing what was there before.
- **Tabs** are in `state/workbench-tabs.ts`, with the chat of the panel beside them. The address of the window says which tab is in front and which chat is in the panel.
- **Two chats** can be on screen, one in a tab and one in the panel. No tab changes the chat of the panel, and the panel is away only while its own chat is in front in a tab. What is added to a chat goes to the one they clicked in last (`chatInUse`). To bring up a chat, use `useTabActions` or `showTabs` (`state/show-tabs.ts`), which change the tabs and the address together.
- **The screen** has three parts: the sidebar (`components/project-sidebar.tsx`), the tabs in the middle (`components/center-stage.tsx`) and the panel with a chat (`components/tutor-pane.tsx`, which is also a chat in a tab).
- **An answer that is written large or drawn** takes the place of the sidebar and the tabs (`components/frame/desk-place.tsx`), and the chat can be beside it. What there is to press is under the question. The field is the same one there and on its card (`components/frame/movable.tsx`). What is on the canvas is saved while they draw, in a table of its own, and the answer gets a picture of it once they are done. When Fairuz ended before that, the picture is made when the quiz is opened again.
- **Notes** are written in Tiptap (`components/notes`). A note is saved as the editor's own JSON, and also as Markdown, which search and the tutor read.
- **What somebody types** is saved a moment later. Everything that holds words which are not saved yet has to be registered with `registerEditor` (`state/autosave.ts`), and `useAutosave` does that for you. The window waits for it before it closes, up to ten seconds. With a timer of its own, the last words would be lost.

## Words and languages

The window is in English, French and Arabic. In the code, a text stands in English inside `<Trans>` or `` t`…` ``. `pnpm i18n:extract` collects them into `apps/web/src/locales`, where the French and the Arabic are filled in. Dates and numbers go through `i18n/format.ts`, because the browser's own functions follow the language of the system.

The server has no words for people. It sends a code with a few values, such as `chat_busy` (`packages/contracts/src/server-messages.ts`), and the window has the sentence in each language (`lib/server-messages.ts`).

The tutor answers in the language somebody writes in. The language of the menus only counts where nobody has written anything (`providers/learner-language.ts`).

Arabic runs from right to left, so the window turns around. Pages of a PDF, formulas and code don't. Text from a file, a person or an AI gets `dir="auto"`, because an Arabic note can be open in an English window. A row or a card about such a text turns with it as a whole, with its icon, its page and the line beside it: `lib/text-direction.ts` says which way. The frame of the window doesn't turn (the sidebar, tabs, toolbars and menus), nor do the tables of files and of projects.

## Starting, stopping and updating

- **Start:** the shell shows the window at once and starts the server beside it (`apps/desktop/src/local-server.ts`). The window waits on its first screen until the database is open. That screen is empty for the first second, so that a quick start shows no logo that is gone again at once. When the server stops by itself, the shell starts another one, and the window goes on with that. If that one stops within five minutes as well, the window says so.
- **Stop:** the window saves what was typed last, and only then does the server end. Every AI tool and installer that Fairuz started is ended too, also after a crash (`providers/process-tree.ts`).
- **Updates:** Fairuz asks GitHub for a newer release a minute after it starts, and every four hours (`apps/desktop/src/updates.ts`). It downloads and installs one when somebody says so. On a Mac, only a release can do that. A copy that somebody built has no real signature, so it only says that there is a new version. The version from the Microsoft Store does none of this: the Store updates it.
- **Installers** are made by electron-builder, from `apps/desktop/electron-builder.yml`. Only the shell is inside the `app.asar`. The server, the window and the study aids lie beside it as plain files, because the Python sandbox may only read its own folder, and that doesn't work inside an archive. On Fedora and Arch, making the `.deb` needs `libxcrypt-compat`.
- **Uninstalling:** on Windows, our uninstaller asks whether the folder with all that is saved should go too, and each AI tool that Fairuz installed (`apps/desktop/resources/installer.nsh`). It keeps them unless somebody says yes, and also in a silent uninstall. A Mac, an AppImage, a `.deb` and the version from the Microsoft Store can't ask.
- **Delete everything,** in the settings, does the same on every system, and leaves only the app itself to remove. Windows deletes no file that is open, so Fairuz leaves a note, ends, and starts again only to delete its folder (`apps/desktop/src/start.ts`). The note goes last: a deletion that was cut off goes on at the next start. It is not there when Fairuz was started with `--user-data-dir`, since such a folder can have other things in it. The website says at `/privacy/` how to do all this.
- **A release** starts with a tag such as `v0.1.0`. `.github/workflows/release.yml` builds all installers and leaves them in a draft, which a person publishes. Those for a Mac are signed and notarized, with `apps/desktop/electron-builder.signed.yml` and five secrets of the repository, which `installers.yml` names. To try that without a release, start the workflow **Installers** by hand with `sign_mac`.
- **The Microsoft Store** gets a package of its own, `Store-x64.appx`, which can only be made on Windows. The workflow keeps it for two weeks as `microsoft-store`, and a person uploads it to Partner Center. The Store signs it, so Windows doesn't warn about it. Its version is counted in another way (`apps/desktop/scripts/store-manifest.ts`), because the Store takes neither a 0 in front nor a word like `beta`.

## Tests

Tests lie beside the code they are about. Most of the server's are in `apps/server/src` itself, since they are about several parts together. They run with Vitest, through `vp test`.

No test talks to a real AI. `apps/server/src/testing/no-real-clis.ts` hides the installed ones from every test of the server and gives it an empty home folder. For a reply there are two kinds of stand-ins: an adapter that says what the test wants (`testing/stand-in.ts`), and small scripts that behave like one of the four tools, in the tests of each adapter.

After `pnpm package`, `pnpm package:smoke` starts the packaged server and tries the parts that packaging can break. After `pnpm build`, `pnpm test:typing` types into the real app and quits it while a note is being saved, over and over, to see whether every letter is there. It needs Linux, with `mutter` or `Xvfb`.

## Which file to open

| You want to change | Begin with |
| :-- | :-- |
| What the tutor is told in every chat | `providers/manager.ts` (`studySystemPrompt`), `providers/how-to-explain.ts` |
| A tool of the tutor | `tools/tool-handlers.ts`, `packages/contracts/src/tools.ts` |
| How an AI tool is started | its adapter in `providers/` |
| How AI tools are found, installed and signed in | `providers/cli-env.ts`, `providers/setup-service.ts` |
| A request from the window | `packages/contracts/src/rpc.ts`, `server.ts`, `apps/web/src/lib/rpc-client.ts` |
| What is saved | `packages/contracts/src/domain.ts`, `schema/steps.ts`, `db.ts` |
| Adding files | `resources/library-service.ts`, `apps/web/src/components/add-files` |
| Reading a PDF on the screen | `apps/web/src/components/pdf` |
| Reading a text on the screen | `apps/web/src/components/reading` |
| Reading a table | `tables/`, `apps/web/src/components/reading/table-head.tsx` |
| Highlights in a PDF | `apps/web/src/components/pdf/pdf-page.tsx`, `resources/library-service.ts` (`createCapture`) |
| Highlights in a text | `apps/web/src/components/reading/text-reader.tsx`, `apps/web/src/lib/text-index.ts` |
| The sidebar | `apps/web/src/components/sidebar/rows.tsx` |
| The page of a project | `apps/web/src/components/overview` |
| Notes | `apps/web/src/components/notes`, `tools/note-tools.ts` |
| Drawing on a page | `apps/web/src/components/ink`, `ink-store.ts` |
| What the tutor draws | `tutor-drawings/`, `tools/draw-tools.ts`, `apps/web/src/components/drawn` |
| The chat | `apps/web/src/components/tutor-pane.tsx`, `apps/web/src/components/chat` |
| **Add to chat**, on everything that has it | `apps/web/src/components/chat/to-chat.tsx`, `apps/web/src/state/to-chat.ts` |
| Quizzes and grading | `workflows/quiz-service.ts`, `workflows/question-pictures.ts`, `workflows/grading-calculations.ts`, `apps/web/src/components/artifacts/quiz` |
| An answer written large or drawn | `apps/web/src/components/artifacts/quiz/use-answer-desk.ts`, `workflows/answer-sketches.ts` |
| The pictures in the text of an answer | `packages/contracts/src/answer-text.ts`, `apps/web/src/components/rich-field/field-pictures.ts` |
| Mistakes and what somebody still mixes up | `mistakes/`, `learning/`, `apps/web/src/components/artifacts/mistake` |
| Reading a chapter together | `skills/reading/read-together.md`, `guided/`, `apps/web/src/components/guided` |
| Search | `search/`, `apps/web/src/components/search-palette.tsx` |
| What plugins can use | `plugins/fairuz.d.ts`, `apps/web/src/plugins/api` |
| Activities, and how they are locked in | `interactive/`, `plugins/interactive`, `apps/desktop/src/interactive-frames.ts` |
| The first steps of somebody new | `apps/web/src/components/onboarding` |
| Settings | `apps/web/src/components/settings` |
| The log and problem reports | `apps/desktop/src/log-text.ts`, `apps/desktop/src/reports.ts`, `apps/reports` |
