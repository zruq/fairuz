# How Fairuz runs an AI

Fairuz has no AI of its own. It runs a program that the person has on their computer and is signed in to: Claude Code, Codex, Antigravity or OpenCode. This is how each is run, what it can do, and what we found out about it that no code shows.

What was measured has the version and the date beside it. These programs change every week, so check it again before you rely on it. The code is in `apps/server/src/providers`, and paths here are from there.

- [The four](#the-four)
- [What holds for all](#what-holds-for-all)
- [Claude Code](#claude-code)
- [Codex](#codex)
- [Antigravity](#antigravity)
- [OpenCode](#opencode)
- [When a limit is reached](#when-a-limit-is-reached)
- [What was never tried](#what-was-never-tried)

## The four

| | Claude Code | Codex | Antigravity | OpenCode |
| :-- | :-- | :-- | :-- | :-- |
| In the window it is called | Claude | ChatGPT | Gemini | OpenCode |
| Command | `claude` | `codex` | `agy` | `opencode` |
| Started as | `claude -p` with JSON in and out | `codex app-server` | `agy acp` | `opencode acp` |
| Adapter | `claude-code-adapter.ts` | `codex-app-server-adapter.ts` | `agy-acp-adapter.ts` | `opencode-adapter.ts`, `opencode-config.ts` |
| Sees pictures | yes | yes | yes | if the model does |
| Searches the web | yes | yes, in stored pages | yes | yes, with a search service |
| Draws on a picture | yes | yes | yes | if the model sees it |
| Our tools at the start | all, in full | not measured | only their names | all, in full |
| Fairuz can install it | yes | yes | yes | not on Windows |
| Fairuz can start the sign-in | yes | yes | yes | no, it asks questions in a terminal |

People use their own account, under its terms: [Anthropic](https://www.anthropic.com/legal/consumer-terms), [OpenAI](https://openai.com/policies/terms-of-use/), [Google](https://antigravity.google/terms), [OpenCode](https://opencode.ai/legal/terms-of-service).

"Draws on a picture" means that the tutor says where something is in it, and Fairuz draws there. How well a model does that was only measured for Claude Opus 5.6 and Sonnet 5.6, which found 31 and 30 of 33 things on 15 pages (2026-12-26). With every model, the tutor gets to see what it drew before anybody else does, and can put it right once.

**When to draw** stands with the tool (`tools/draw-tools.ts`), and also in the system prompt (`how-to-explain.ts`), since not every AI is shown what stands with a tool. Told only that a drawing shows where something is, the tutor put rings and arrows on a mistake and explained it in words, also for people who want to be shown things. Told that it can add to a figure what lets somebody see why, it did so in 8 of 10 replies about homework, and before in 2 of 10. Asked something with a short answer, it drew in 3 of 8 replies, and before in 4 of 8, each time for somebody who had written that they want to be shown things (Claude Code 2.1.358 with its default model, 2026-12-28). That is few, so it shows a direction and no rate.

## What holds for all

**One process for each reply.** It starts in the folder of the project, gets the message, and ends when the reply is there. The next one goes on with the session that the program kept. When that session is gone, a new one gets the chat so far from us.

**Nothing of the person's own setup** comes along, as far as that can be switched off: no hooks, no plugins, no other MCP servers. What each may do is in [security.md](security.md#the-ai).

**Finding the program** (`cli-env.ts`, `login-path.ts`). An app that is started from an icon doesn't get the `PATH` of the terminal. So Fairuz asks the person's shell for it once, and also looks where the companies' installers put their programs. When the program that comes first is broken and the one from the installer works, it takes that one.

**A clean environment.** Everything that was set for Fairuz itself is taken out. `ELECTRON_RUN_AS_NODE`, for one, would turn every Electron app that the AI tool opens into plain Node.

**Looking whether it is ready** must have no effect: it asks for the version and for the sign-in, and never opens a session. For OpenCode there is no such question, so Fairuz asks for its models.

**Models and efforts** come from the program itself. Fairuz keeps no list of them.

**Installing and signing in** (`setup-service.ts`) run the company's own script and command, after a click. The script is downloaded first and run then. In the usual `curl … | bash`, a failed download gives the shell nothing to do, which counts as success.

**Uninstalling a tool.** The scripts leave nothing under **Apps** in the settings of Windows, so people don't find what they got. Fairuz notes each tool that it installed itself, unless there was a copy in that place before, and forgets it at the next start once the tool is gone. Only for those the settings have **Uninstall** (`uninstall-cli.ts`), and our uninstaller for Windows asks about each of them (`apps/desktop/resources/installer.nsh`). A Mac, Linux and the Microsoft Store have no uninstaller of ours, so there it has to be done before Fairuz goes. **Delete everything** in the settings uninstalls them as well, unless somebody unticks that.

Only the program is removed. Chats, settings and the sign-in stay in the folder of the company, because other apps may use them too, and so does what the scripts put into the `PATH`. Where the files are comes from [Claude's own page](https://code.claude.com/docs/en/setup#uninstall-claude-code), and for the others from their install scripts (2026-12-28).

**Stopping** ends the program and everything it started. On Linux and macOS a small guard process does that even when the server crashes. A sign-in is the exception: only the command itself is ended, because it may have opened the browser.

**Places in a picture** are counted by each model in its own way (`places-in-pictures.ts`), and a drawing is off when Fairuz takes one for another. Most count in pixels. [Gemini](https://aistudio.google.com/docs/image-understanding#object-detection) counts from 0 to 1000, and says how far down before how far across. Some models get a picture made smaller, and their pixels are of that one: [Claude](https://platform.claude.com/docs/en/build-with-claude/vision-coordinates) before 4.7, and [GPT](https://developers.openai.com/api/docs/guides/images-vision#model-sizing-behavior) 5.4, 5.1, 5, 4.1 and 4o. This is from the companies' own pages, as of 2026-12-27. A model that they say nothing about counts in pixels of what it was sent.

**Reading what it prints** is done without strictness. A field or a kind of message that we don't know is passed over, so that an update doesn't break a reply.

**A slow tool** is a trap in each of them, because our helpers can read for minutes. After 15 seconds without an answer, our MCP server begins to send signs of life, and each program is told to wait 450 seconds where it can be told. What each does otherwise is below.

**Text before a tool call can get lost.** What recent Claude models write before they use a tool comes as text only when it is a sentence or two. Anything longer comes as a [progress update](https://platform.claude.com/docs/en/build-with-claude/thinking/progress-updates), which Fairuz doesn't show. In 20 of 25 replies that asked something, the explanation was gone (2026-12-26). So the tutor is told to use its tools first and to write afterwards.

## Claude Code

- **The system prompt** takes the place of its own, which is about 33,000 tokens long and made for writing code (2.1.353, 2026-12-21). It goes in as a file, because a command on Windows can't have several lines. That file is in the folder for temporary files, where only the person can read it, and is removed after the reply.
- **`--bare` can't be used.** It leaves out the person's setup, but their sign-in too. So each part is switched off by itself.
- **It waits** for its input to be closed after the last message, so Fairuz closes it.
- **A slow tool:** without signs of life it gives up after 60 seconds, and with them after 300, unless the settings of the MCP server say otherwise (2.1.355, 2026-12-22).
- **A long answer of a tool** goes into a file that the tutor can't open. The limit is 50,000 characters or 25,000 tokens, and our tools say that theirs may be longer (2.1.355, 2026-12-22).
- **Our tools** take about 27,000 tokens (2.1.358, 2026-12-25). It would show only their names if its own tool for finding tools were on.
- **The model is always named.** Without that, a session that goes on keeps the one it had, and a new one takes `ANTHROPIC_MODEL` from the environment (2.1.358, 2026-12-25).
- **When a reply fails,** it also prints the error as if the AI had said it. Fairuz takes that out.

## Codex

- **Its sandbox `read-only` protects nothing from being read.** A shell in it can still read the whole disk, so the shell is switched off (0.179.0, 2026-12-21).
- **The person's MCP servers** can only be switched off by name. So their settings are read before each reply, and when that fails, the reply does too.
- **One tool can't be taken away:** `spawn_agent`, which starts a second agent. It has the same limits as the first (0.179.0).
- **The person's own `~/.codex/AGENTS.md` still counts,** and so do rules that an administrator set.
- **Descriptions of tools get lost** when the schema of the input is larger than 5,000 bytes. A setting raises that limit from 0.158.0 on, and Fairuz sets it to 16,384. Read in the source of 0.180.0.
- **Pictures** arrive as they were sent, up to 6000 pixels, from 0.170.0 on. Older versions make large ones smaller. Read in the source of 0.180.0.
- **A free account works.** One got an answer from GPT-6 Luna, which had read a page of the file (2026-12-29). OpenAI says that [all plans include Codex](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan), while its [prices](https://learn.chatgpt.com/docs/pricing) name the command line only from Plus on.
- **Installing** downloads about 200 MB. The script stops the first download after 300 seconds and begins again from somewhere else, so on a slow line part of it is downloaded twice (0.179.0, 2026-12-21).

## Antigravity

- **The mode has to be set.** By itself it is in the mode `auto`, which may read files outside the project. Fairuz sets `default` in every session, before the message (1.6.1, 2026-12-19).
- **`/tmp` is open in its sandbox,** also for writing. So Fairuz refuses to keep anything there (1.6.1, 2026-12-19).
- **It still offers the AI its own shell,** and we know of no way to take that away. Fairuz refuses each command. In 92 sessions Gemini tried 6, and 4 of those were to work through the long result of a tool, which `agy` saves to a file (up to 1.6.7, 2026-12-31). So the system prompt says to open that file, or to work through the result in our Python, which has it as well.
- **A refused command ends the reply,** without a word: `agy` cancels its turn, as it did all 6 times. So when something was refused and nothing was written after it, Fairuz tells it once, in the same session, to go on. It did when we tried (1.6.7, 2026-12-31). That is one more message on the person's account. `agy` also tells Gemini not to get around the refusal with other tools, so ours says that it may use our Python.
- **`agy acp` takes no settings of ours.** It uses the person's own file. When something risky is on in there, Settings say so.
- **A session that goes on keeps its first system prompt.** What changed since then, such as the notes for the tutor, goes along with the message.
- **It shows the AI only the names of our tools,** about 15,000 tokens in all. It opens a file for each one it wants to know more about. All of them in full would be about 34,000 (1.6.4, 2026-12-25). So when to use a tool has to stand in the system prompt as well.
- **A slow tool:** it gives up after 180 seconds, signs of life or not, and [a session can't change that](https://github.com/google-antigravity/antigravity-cli/issues/2548) (1.6.4, 2026-12-26). So helpers get 150 seconds there, and less to do in one call.
- **The name of a tool counts.** A tool with an input called `url`, `path` or `command` looks to our own rules like a way to the web or the disk, and is refused. A test fails for such a tool.
- **The effort is part of the model's name,** as in `…-high`.
- **It searches the web without asking,** also in the mode `default` (1.6.4, 2026-12-27). [Others found](https://github.com/AlexSandilands/aboard/pull/195) no setting that stops it (1.5.19). So a search is shown in the chat even when a helper made it. It says what it searched for and not what it found, and the links in its replies lead over an address of Google.
- **It opened no page** in the three messages that tried (1.6.4, 2026-12-27). Asked to open one, it said that it has no tool for that. When it searched for an address, nothing came back that only the page itself could have said. Others did get a page that way, in 1.5.19. Its [own page on permissions](https://antigravity.google/docs/permissions) says that it asks before it opens one, and then Fairuz refuses.

## OpenCode

It reaches services that people have a key for, and models on their own computer. The oldest version that works is 2.2.7: before it, our tools don't reach the model. What is here was tried with 2.2.7 to 2.6.7 on Linux, on 2026-12-26.

- **It is made of parts that are switched on by name.** Ours begin with "all off". So a part that a later version adds stays off until somebody has looked at it, and a setting does nothing when the part that reads it is off.
- **Our settings** go in through a variable of the environment, on top of the person's own. Nothing of theirs is changed. What we leave out is taken from theirs, so ours have to be complete.
- **It fills in `{file:…}` and `{env:…}`** wherever they stand in its settings. A note with such words in it would bring a file into the chat. So the system prompt is a file, and what is in a file is left as it is.
- **There is no default model.** Without one it takes the model of whichever session was last, which can be of another service. So every message names one. The first time, Fairuz picks one and saves it as the choice.
- **Ready means that it has a model.** When it has none, it says so only after about 5 seconds.
- **It sums up a long chat** near the limit of the model. The person can have set another model for that, also of another service, which would then get everything. Fairuz makes it use the model of the chat. It also writes summaries ahead, which would cost the whole chat twice for each message, so that is off (2.6.7).
- **It tries again** for 90 seconds when a service is busy, and for an hour when it can't reach it. Fairuz ends the reply 20 seconds after the first failure.
- **Its own free models** are left out. Some learn from what they are sent, and that can be whole books.
- **Ollama** gives a model only 4,000 tokens on a computer with little video memory, and [says itself](https://docs.ollama.com/context-length) that agents need 64,000. What doesn't fit is left out without a word. So Fairuz tells people to raise it.
- **A message that begins with `/`** would be a command, so it gets a line in front of it.
- **Its web search** needs three of its parts and a permission. The part that opens pages stays off. A search service does the searching: the one in the person's settings, else one they have connected, else Exa, which works without a key. Fairuz always names one. Otherwise OpenCode would ask, and the answer would count in the person's own OpenCode too. If they were asked there before, Fairuz can't see what they picked. If they switched searching off there, it is off here as well (2.2.7 and 2.6.7, 2026-12-27).
- **At its very first start,** a second OpenCode that starts at the same moment can fail (2.2.7 and 2.6.7, 2026-12-27). So its settings are asked for one after the other.
- **It doesn't say which models see pictures.** One that sees none is told so instead of getting them.
- **Chats show up in OpenCode too,** since its sessions are in the person's own database.
- **One model that left things out:** behind OpenRouter, a DeepSeek model sent an empty object 34 times, where the fields were only named in the description. With every field in the schema, it sent all of them (2026-12-26). So our schemas name every field.

## When a limit is reached

Every account has limits, and people should hear when they can go on. Each program says it in another way:

| | How it says so | When it is over |
| :-- | :-- | :-- |
| **Claude Code** 2.1.358 | An event `rate_limit_event` with the status `rejected`, then a failed result | In that event |
| **Codex** 0.179.0 | The error `usageLimitExceeded` | In `account/rateLimits/updated`, just before |
| **OpenCode** 2.6.7 | The name of the error, such as `provider.quota` | How long to wait, if the service says it |
| **Antigravity** 1.6.4 | Only in words, as the last line of a reply that seems to end well: "⚠ Individual quota reached. … Resets in 8m46s." | In those words |

Antigravity's was seen in two real chats (2026-12-26). The others are from documentation and source code. No limit was used up to try them.

`agy-limits.ts` knows Antigravity's line by its exact beginning. If it is ever worded differently, people will see it as part of the answer.

## What was never tried

- **Codex** with an account that is signed in, for web search, for helpers, and for the account's name.
- **OpenCode** with a real service or a real model on somebody's computer. A stand-in answered in its place, also for the web search.
- **Drawing on a picture** with any model but Claude Opus 5.6 and Sonnet 5.6. How the others count is from their companies' pages.
- **OpenCode** on macOS and on Windows.
- **Ending a program after a crash** on Windows.

If you can try one of these, please say what happened.
