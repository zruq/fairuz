# Study aids

A study aid is a text file that tells the tutor what to do: read a chapter together, ask practice questions, hold a practice exam. In the code it is called a Skill.

To make one, run Fairuz from the code (`pnpm dev`) and put a file in a folder here. Type `/` in the message box, and it is there. It is read again whenever you save it, so you can go on writing while the app runs. Without the code, you can put a study aid into [a plugin](../plugins/README.md).

## Which file does what

The files right in this folder are started by Fairuz itself: when a project is new (`set-up-project`), at a step of a plan (`work-step-by-step`) and from the page about a project (`about-project`). All others can be picked, or asked for in somebody's own words. The names of the folders do nothing else. Study aids of plugins are in `plugins/*/aids`.

## How to write one

A recipe is one of several texts that a model has before it at the same moment. Say each thing once, where it is needed. Paths are in `apps/server/src`.

| What | Where |
| :-- | :-- |
| What holds in every chat, such as how to explain or when to flag a mistake | the system prompt (`providers/how-to-explain.ts`, `providers/manager.ts`) |
| What goes in a field, and what holds for every quiz | the description of the tool, such as `save_quiz` |
| Finding out what they want, looking, asking, reading | the text that Fairuz adds to a quiz and to what plugins make (`skills/skill-recipe.ts`). A `thread` recipe says it itself |
| What only matters at one moment | what Fairuz says at that moment, or what a tool answers |
| What it is for, what makes a good one, what becomes of it | **the recipe** |

- **Say what a good one is, and what only we can know.** Leave out what a model does by itself. “Balanced” and “realistic” tell it nothing.
- **Few wishes.** Each one more makes it less likely that all of them hold. First take out, then say it better, and only then add.
- **Number steps only when their order matters,** and put them in the order in which they are done.
- **What must hold is code, not words:** refuse it, put it right or supply it.
- **Examples get copied.** Give none, or two that have nothing in common.
- **Say whom it is not for.** Think of the reader of a hard old book, the student with an exam and the reader of a novel. Who reads for pleasure gets no tasks.
- **Leave the thinking to the learner.** They say it first, and put it right themselves. Who has never seen it done is shown one first. Questions about a text are simply answered.
- **Say how it ends** and what can come next.
- **Don't name a language to answer in.** Fairuz tells the tutor which one, in every chat.
- **Try it before and after with a real model,** five times where it is close. Try a case it was not written for, a run without the new sentence, and the smallest model it has to work with.

## The file

It begins with a head between two lines of `---`. Below that is the recipe, in English and in Markdown.

```yaml
---
id: diagnostic-quiz
name: Diagnostic Quiz
description: A short quiz on the main topics, without help, to see what they know already. Its result comes back to you.
primitive: assessment
mode: diagnostic
pack: technical
chipLabel: Check what I know
message: Quiz me to see what I know.
schemaVersion: 1
fr:
  name: Quiz diagnostique
  description: Un court quiz sur les sujets principaux, sans aide, pour voir ce que vous savez.
  chipLabel: Tester mes connaissances
  message: Fais-moi un quiz pour voir ce que je sais.
ar:
  name: اختبار تحديد المستوى
  description: اختبار قصير حول المواضيع الرئيسية، دون مساعدة، لترى ما تعرفه.
  chipLabel: اختبر ما أعرفه
  message: اختبرني لنرى ما أعرفه.
---
```

| Field | What it is |
| :-- | :-- |
| `id` | A name of its own, in small letters with `-`. It is saved with chats and quizzes, so it never changes |
| `name`, `description` | For the tutor, in English. When somebody asks in their own words, it finds the study aid by these. So say what comes of it, and in which words people ask for it |
| `primitive` | `thread` for a conversation: the recipe is all of it. `assessment` for a quiz: Fairuz adds how to find out what they want, that the pages are read first, and how it is saved, so leave that out |
| `mode` | For a quiz: `practice` with hints and help, `timed` as in an exam, `diagnostic` to see what they know |
| `pack` | The name of the folder. `core` is for those that Fairuz starts itself |
| `chipLabel` | What it is called in the menus |
| `message` | What goes out in the chat when somebody picks it, in their words. The tutor also knows the study aid by it. Without it, the label goes out |
| `schemaVersion` | `1` |
| `fr`, `ar` | The same words in French and Arabic. What is missing shows in English. Those that come with Fairuz need `chipLabel` and `message` in both, and also `name` and `description`, which nothing shows yet. A test looks for them |

What each field may be is in `SkillFrontmatterSchema` ([`packages/contracts/src/primitives.ts`](../packages/contracts/src/primitives.ts)).
