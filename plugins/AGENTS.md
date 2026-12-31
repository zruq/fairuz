# A plugin for Fairuz

Fairuz is a desktop app for reading and learning with an AI tutor beside the text. A plugin is a folder with these files, and somebody who uses Fairuz wants you to write or change one. It runs inside the window of the app, in React 19 and a current Chromium, and what it saves is theirs.

- `plugin.json`: its id, its words, and what it has. Fairuz reads it without running any code.
- `plugin.tsx`: the code. It gives one object, `export default definePlugin({ … })`.
- `fairuz.d.ts`: everything a plugin can use, with a comment for each. **Read all of it before you write code.** Fairuz puts it there and replaces it when it is updated, so change nothing in there.
- `errors.txt`: what is wrong right now, or that nothing is. Fairuz writes it.

## A new one

1. **Ask the person for the folder of plugins,** unless you are in it: in Fairuz, **Settings → Plugins → Open folder** shows it. Each plugin is a folder in there.
2. Make a folder named like the id of the plugin, such as `reading-log`, and begin with [the files below](#a-whole-plugin). Put your id wherever they say `new-plugin`, the same with `_` where they say `new_plugin`, and your name for “New plugin”. An id is in small letters, digits and `-`, begins with a letter, and not with `fairuz-`.
3. Read the API. It is at <https://raw.githubusercontent.com/zruq/fairuz/main/plugins/fairuz.d.ts> until Fairuz has put its own in the folder.
4. **Tell the person to turn it on** in **Settings → Plugins**, then to click its name and choose **Allow changes to its files** in the menu `⋯` there. Without that, Fairuz turns the plugin off whenever you save, and asks them again. You can do neither for them. When Fairuz says that the plugin can't be used, ask them for the text on that page: until it is on, `errors.txt` does not look at the code.

## How to work on it

1. Change the files. There is no build step and no `npm install`: Fairuz turns TypeScript and JSX into JavaScript itself. It does not check types.
2. **Read `errors.txt` a few seconds after you saved.** It has what keeps the plugin from loading, with file and line: what is wrong in `plugin.json`, code that can't be read, and imports of what is not there. Its last line says when Fairuz looked, which version of Fairuz, and whether the files you saved run already. If that time is before you saved, Fairuz is not running, or has not looked yet. Once the plugin was turned on, but without **Allow changes to its files**, it only looks when somebody opens **Settings → Plugins**, and when the window starts.
3. A button **Reload “…”** with the name of the plugin appears at the top of the window of Fairuz. You can't press it: tell the person that you are done, that they have to press it, and what to try.
4. What goes wrong while the plugin runs is added to `errors.txt` too, with what was being drawn, so read it again after they tried it. **It knows nothing about code that nobody has run yet:** “Nothing wrong” does not mean that a button works that nobody pressed.

You can check the types if you have Node: `npm install --no-save typescript @types/react @types/react-dom` in the folder, then `npx tsc`. Fairuz takes no notice of `node_modules` and `tsconfig.json`. This is the `tsconfig.json` for it:

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "lib": ["ES2024", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": []
  },
  "include": ["**/*.ts", "**/*.tsx"]
}
```

You can import `fairuz`, [`fairuz/next`](#what-may-still-change), `react`, `react-dom`, and files of the folder (`./list`, `./words.json`, `./icon.svg`, `./plugin.css`). A library has to be one file in the folder. A finished CommonJS bundle works when its name ends in `.cjs`.

## A whole plugin

This one works as it is, and is [in the repository](https://github.com/zruq/fairuz/blob/main/plugins/new-plugin) as well: lists that the person writes, adds to while reading, and that the tutor can read and add to.

`plugin.json`

```json
{
  "id": "new-plugin",
  "version": "1.0.0",
  "api": 1,
  "name": { "en": "New plugin" },
  "about": { "en": "Lists of what you want to keep of a text." },
  "picture": "picture.svg",
  "icon": "icon.svg",
  "items": {
    "list": {
      "name": { "en": "List", "fr": "Liste", "ar": "قائمة" },
      "plural": { "en": "Lists", "fr": "Listes", "ar": "قوائم" },
      "create": { "en": "New list", "fr": "Nouvelle liste", "ar": "قائمة جديدة" },
      "counted": {
        "en": { "one": "{count} list", "other": "{count} lists" },
        "fr": { "one": "{count} liste", "other": "{count} listes" },
        "ar": {
          "one": "قائمة واحدة",
          "two": "قائمتان",
          "few": "{count} قوائم",
          "other": "{count} قائمة"
        }
      },
      "icon": "icon.svg"
    }
  },
  "selection": {
    "add": {
      "label": { "en": "Add to list", "fr": "Ajouter à la liste", "ar": "إضافة إلى القائمة" },
      "done": { "en": "Added", "fr": "Ajouté", "ar": "أُضيف" },
      "icon": "icon.svg"
    }
  },
  "tools": [
    {
      "name": "new_plugin_add",
      "label": {
        "en": "Added to your list",
        "fr": "Ajouté à votre liste",
        "ar": "أضاف إلى قائمتك"
      },
      "description": "Add lines to a list of the learner's, when they ask for that. Say which with title. Without one they go to the list changed last, or to a new one when there is none.",
      "input": {
        "type": "object",
        "properties": {
          "lines": {
            "type": "array",
            "description": "One short text for each, in the learner's language",
            "items": { "type": "string" }
          },
          "title": {
            "type": "string",
            "description": "Name of a list; made when there is none"
          }
        },
        "required": ["lines"]
      }
    }
  ]
}
```

`plugin.tsx`

```tsx
import {
  Button,
  changeItem,
  definePlugin,
  type ItemViewProps,
  TextField,
  type Translated,
  useWords,
} from 'fairuz';
import { type FormEvent, useState } from 'react';
import './plugin.css';

/** What a list saves. */
interface List {
  lines: string[];
}

const linesOf = (list: List | null) => list?.lines ?? [];

export default definePlugin({
  items: {
    list: {
      version: 1,
      View: ListView,
      // What the tutor reads of it.
      toMarkdown: ({ lines }: List) => lines.map((line) => `- ${line}`).join('\n'),
      isEmpty: ({ lines }: List) => lines.length === 0,
    },
  },
  // The button beside a passage that is selected in a file.
  selection: {
    add: {
      run: async ({ text, projectId }) => {
        await changeItem<List>({ kind: 'list', projectId, latest: true }, (list) => ({
          lines: [...linesOf(list), text],
        }));
      },
    },
  },
  // What the tutor can do. It is told what this returns, or what it throws.
  tools: {
    new_plugin_add: async ({ lines, title }: { lines: string[]; title?: string }, core) => {
      const which = title ? { title } : { latest: true as const };
      const list = await core.change<List>({ kind: 'list', ...which }, (before) => ({
        lines: [...linesOf(before), ...lines],
      }));
      return `Added ${lines.length} lines to “${list.title}”.`;
    },
  },
});

const words = {
  line: { en: 'New line', fr: 'Nouvelle ligne', ar: 'سطر جديد' },
  add: { en: 'Add', fr: 'Ajouter', ar: 'أضف' },
  remove: { en: 'Delete', fr: 'Supprimer', ar: 'احذف' },
} satisfies Record<string, Translated>;

/** What is half typed, by list: a view ends whenever another tab comes to the front. */
const drafts = new Map<string, string>();

/** A list in its tab. */
function ListView({ item, data, readOnly, onChange }: ItemViewProps<List>) {
  const { say } = useWords();
  const [lines, setLines] = useState(linesOf(data));
  const [draft, setDraft] = useState(drafts.get(item.id) ?? '');

  const type = (text: string) => {
    drafts.set(item.id, text);
    setDraft(text);
  };
  const change = (next: string[]) => {
    setLines(next);
    onChange(() => ({ lines: next }));
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    change([...lines, draft.trim()]);
    type('');
  };

  return (
    <div className="new-plugin-list">
      {readOnly ? null : (
        <form onSubmit={add}>
          <TextField
            label={say(words.line)}
            placeholder={say(words.line)}
            value={draft}
            onChange={type}
          />
          <Button type="submit" variant="primary" icon="add" disabled={!draft.trim()}>
            {say(words.add)}
          </Button>
        </form>
      )}
      <ul>
        {lines.map((line, i) => (
          // Two lines can be the same, and nothing else tells them apart.
          <li key={i} dir="auto">
            <span>{line}</span>
            {readOnly ? null : (
              <Button
                variant="ghost"
                icon="delete"
                aria-label={say(words.remove)}
                title={say(words.remove)}
                onClick={() => change(lines.filter((_, at) => at !== i))}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
```

`icon.svg`

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round"><path d="M2.75 4h.01M2.75 8h.01M2.75 12h.01M6 4h7.25M6 8h7.25M6 12h7.25"/></svg>
```

`picture.svg`

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300">
  <!-- For Settings. No words in it, and colours for both themes. -->
  <style>
    .ground { fill: #ece9f4 }
    .paper { fill: #fff }
    .line { fill: #cfc9e2 }
    .mark { fill: #6f63b8 }
    @media (prefers-color-scheme: dark) {
      .ground { fill: #2a2739 }
      .paper { fill: #3a364d }
      .line { fill: #5f5a7a }
      .mark { fill: #aaa1ec }
    }
  </style>
  <rect class="ground" width="480" height="300"/>
  <rect class="paper" x="120" y="44" width="240" height="212" rx="20"/>
  <g class="mark">
    <circle cx="160" cy="96" r="9"/>
    <circle cx="160" cy="150" r="9"/>
    <circle cx="160" cy="204" r="9"/>
  </g>
  <g class="line">
    <rect x="186" y="89" width="134" height="14" rx="7"/>
    <rect x="186" y="143" width="100" height="14" rx="7"/>
    <rect x="186" y="197" width="118" height="14" rx="7"/>
  </g>
</svg>
```

`plugin.css`

```css
.new-plugin-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 40rem;
  margin-inline: auto;
  padding: 1.5rem;
  font-size: var(--fairuz-size);
  color: var(--fairuz-text);
}
.new-plugin-list form,
.new-plugin-list li {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
}
.new-plugin-list input {
  flex: 1;
}
```

## plugin.json

| | |
| :-- | :-- |
| `id` | The name of the folder. **Never change it:** what the plugin saved belongs to it. Fairuz keeps `chart`, `dictionary`, `pomodoro`, `worth-keeping` and all that begin with `fairuz-` for plugins of its own |
| `version` | Yours, such as `1.2.0`. Raise it when you give the plugin to others, who are asked again then. For the person who writes it nothing depends on it |
| `api` | Always `1` |
| `fairuz` | The oldest Fairuz it works with, such as `0.1.0`. `errors.txt` says which one you have. Needed once somebody else gets the plugin: an older Fairuz then asks them to update it, instead of saying that the plugin can't be used |
| `name` | Up to 40 characters |
| `about` | What it adds, in one line of up to 100 characters, for Settings: “Cards from what you read, to go over again when it is time.” Say what they get, not how it works |
| `picture` | An SVG for Settings, with `viewBox="0 0 480 300"`. It is drawn 220 to 320 pixels wide, so show one thing, large: what the plugin makes, or what one does with it. **No words and no digits in it,** since there is one picture for every language. Nothing that only reads from left to right. Put the colours for the dark theme in the file, as in [the one above](#a-whole-plugin), and leave some room at the edges. **At most 50,000 characters,** as for an icon: with a longer one the plugin can't be used, so simplify what a drawing program exports. Without a picture there is the icon |
| `author` | Who made it, up to 80 characters. Somebody who adds it sees that before they turn it on |
| `icon` | An SVG for the button of the page. Only its shape is used, in the colour of the words beside it. It is drawn 14 to 16 pixels wide, so keep it simple: a square `viewBox` such as `0 0 16 16`, with lines about 1.5 of them wide. Settings shows it larger where there is no `picture` |
| `items` | [What it saves in projects](#items) |
| `selection` | Buttons for a passage they selected in a file: `label`, `icon`, and for one with `run` also `done`, shown for a moment after it. `alsoIn` is a list of where else it is, such as `["menu"]`: `menu` for the menu of a right click on words in chats, notes and saved work, `replies` for the bar over selected words of a reply in a chat. Name only the places where it makes sense, since there is little room. `file`, `page` and `pageName` are `null` there, so its code takes an `AnyPassage` and asks for `file` first |
| `drawing` | The name of the one in `items` that they draw in, if there is one. Fairuz then offers it where an answer can be drawn. Its view opens there as in a note that is shown over the whole window, with `next.isAnswer`. It needs `toImage`: the answer shows that picture, and the tutor grades by it |
| `aids` | [Study aids](#aids): what they ask the tutor for with a click, with a recipe for it |
| `tools` | What the tutor can do. `name` begins with the id, with `_` for `-`, and never changes. `label` says in the chat what the tutor did. `description` is for the tutor, in English: when to use it and what it does. `input` is JSON Schema with `type`, `description`, `enum`, `properties`, `required`, `items` and limits such as `maxItems`. For a tool without any it is `{ "type": "object", "properties": {} }`. **Every object inside it names its fields in `properties`:** with some models, one that does not only ever arrives empty. For names you can't know, take a list of `{ name, value }`. All of `input` has 8,000 bytes at most. The answer is cut after 8,000 characters; a tool that has to say more gives `answerMaxChars`, up to 100,000 |
| `instructions` | Up to 600 characters for the tutor, in English, sent with every message while the plugin is on. Leave it out when the descriptions of the tools are enough. What is about things that are there already goes in `instructions` of one of `items` |

`id`, `version`, `api` and `name` are needed, and the rest can be left out. Everything in `items`, `selection` and `tools` has its code in `plugin.tsx` under the same name, and the other way round. A page, a widget and what is in the header are only in `plugin.tsx`.

Words are given by language: `{ "en": "List", "fr": "Liste", "ar": "قائمة" }`. English is needed and stands in for the others.

### Items

By a name of your choice, such as `list` above. **It never changes once something was saved with it.** Before that, rename it to what the plugin is about.

`name`, `plural`, `create`, `counted` and `icon` are needed. A new one is called by its `name` until they give it another. `counted` has a form for each plural form of the language, as `Intl.PluralRules` names them; the ones that are missing use `other`. These can be left out:

```json
{
  "about": { "en": "What you want to keep of a text." },
  "openers": [{ "message": { "en": "Which of these belong together?" } }],
  "askForNew": { "message": { "en": "Make me a list of the terms in this chapter" } },
  "readable": true,
  "instructions": "Add to one of them by yourself when a word comes up that belongs there.",
  "inNote": {
    "label": { "en": "List" },
    "hint": { "en": "Insert a list" },
    "keywords": "items bullets",
    "caption": { "en": "List" },
    "minWidth": 320
  }
}
```

- `about` is one sentence on the page they would be on, while there are none.
- `openers` are up to three things to say to the tutor while one is open. They stand as buttons in a new chat, and a click sends them as the person's words.
- `askForNew` has the button for a new one send this to the tutor, who makes it with a tool of the plugin, instead of making an empty one.
- `readable` says that what `toMarkdown` gives reads well for people too, and not only for the tutor. The item is then found by its words in search, and its menu `⋯` has **Copy to a note** and **Copy**. Leave it out when that would give an answer away, such as the backs of cards.
- `instructions` is for the tutor, in English, up to 500 characters: what to do with them by itself, such as keep them up to date with one of the plugin's tools. It goes with every message in a project that has one, after their names, and with none in the others. Leave it out for what they only change when somebody asks.
- Beside a `message` there can be an `aid`, to start a study aid with it: one of the plugin's own by its name in `aids`, or one of the tutor's: `practice-drill`, `timed-practice` or `diagnostic-quiz`.
- `inNote` lets one be put in a note, with `/`: what the menu calls it and says about it, what else they may type to find it, what one without a caption is called, and the width in pixels it needs.

### Aids

A study aid is something they ask the tutor for with a click, such as “Make me a timeline”. The tutor gets a recipe with it, and also when they ask for it in their own words. It stands in the menus behind `+` and `/`, in search, and with `onPassage` beside a passage they selected, which goes along.

```json
{
  "aids": {
    "make": {
      "label": { "en": "List of terms" },
      "message": { "en": "Make me a list of the terms in this." },
      "description": "A list of the terms of a chapter or a paper, to tick off or to look up.",
      "recipe": "aids/make.md",
      "makes": "list",
      "onPassage": true
    }
  }
}
```

- `label` is in the menus, and `message` goes out in the chat, in their words.
- **The name of an aid, `make` in this example, never changes** once somebody used it. It is saved with chats and quizzes, which would lose their recipe.
- **`description` decides whether the tutor finds the aid** when somebody asks without picking it. Say in English what comes of it and in which words people ask for it. The 200 characters it can have are enough for that.
- `recipe` is a Markdown file in a folder such as `aids`, up to 20,000 characters, in English. **It says what makes a good one,** and what goes wrong most often: how much is enough, what to leave out, what to do with a special case. Fairuz adds the rest: that the tutor finds out what they want, asks once, reads the pages first when it is about their files, and which tools it has for it.
- `makes` is what comes of it. **The name of one of `items`:** the tutor makes it with the tools of the plugin, so there has to be one that does. **It has to be able to make a new one with a name,** as `title` does in the tool above. With only `latest: true`, what they ask for in one chat ends up in what was made in another. Say in the recipe what gets one of its own, such as each text, and what it is called. `own-data`: the same for what the plugin keeps for itself. `quiz`: Fairuz saves and shows it itself, as one to practise with. The recipe can name another `mode`: `timed` or `diagnostic`. `chat`: nothing is made, and the recipe is all the tutor is told. Then it also has to say how to begin.

## What to keep to

- **Change what is saved with care.** People have data in the format of the version before. When a change makes old data wrong, raise `version` of the item and give `upgrade`.
- **Call `onChange` at once for everything they do in a view,** and with nothing they did not do. Fairuz saves it in a pause, or every few seconds while there is none, also when the view is gone.
- **Expect an item to change while it is open:** by the tutor, and by `changeItem` of your own, such as from a button beside a passage. The view starts again with the new data then, so keeping the data in `useState` as above is right. Only give `show` when that would throw something away that can't be kept, such as what a drawing library holds.
- **`hasCover: true` on a kind of item** gives its tab the cover of ink that the glossaries, plans and quizzes of Fairuz have, for something people read or work through. Its name is on it, and what you put in `header` and `subtitle`. A reply that made one has a row under it that opens it. Leave it out for what needs all the room there is, such as a board. **For something longer than a window, add `scrolls: true`:** the whole tab scrolls then, and `header` stays at the top. Don't make the view scroll as well.
- **Give the handle of `onReady` a `find`** when the view has a search field, so that `Ctrl+F` goes there.
- **A tool that takes long says so:** `"doing"` beside its `"label"` is what the chat shows until it is done, such as “Making a list” before “Made a list”.
- **Expect a view to end at any time.** It does when another tab comes to the front, when its note is closed, and when something else changes the item. What went through `onChange` is kept. What is only in `useState` is gone: a line that is half typed, or where they are in a quiz. Keep that in a `Map` outside the component, by `item.id`, as `drafts` above. It is there until the window of Fairuz is loaded again.
- **An `<iframe>` in a view can start from the beginning when its tab is moved** to the other side of the window: the browser then loads it again, although the view itself goes on. So have the page in it send what is worth keeping, and hand that to `onChange` at once.
- **Saving can fail.** `changeItem`, `changeOwnData` and `core.change` reject then. Empty a field and close a popup only after it worked.
- **What the plugin keeps for itself, the tutor sees only through a tool.** It reads items by itself, but not what `useOwnData` has. So give it a tool that looks there, and say in its `description`, or in `instructions`, when that is worth it. That is better than text that goes along with every message.
- **A tool does one thing and says what it did,** in a sentence for the tutor. When it can't, throw an `Error` that says what to do instead, also from inside `core.change`: nothing is changed then. **In a tool, change things only with `core.change` and `core.changeOwnData`.** `changeItem` and the `changeOwnData` you import are for what the person does: a change of the tutor's made with them can't be undone.
- **What a tool made is not opened by itself:** the tutor links to it. When it should be on the screen at once, say so in the tool's `description`: “When it is made, show it with open_item.” Do that only for what they asked for in order to use it right away. In what the tool answers it has no effect.
- **What comes from a file leads back to it.** Save `file.id`, `page` and `text` of a passage, and show a `PageLink`: with the text as its `passage`, it is shown there. The tutor knows both as well, so let its tool take them, next to what it adds:

  ```json
  {
    "resourceId": {
      "type": "string",
      "description": "The resourceId of the file it is from"
    },
    "page": {
      "type": "integer",
      "description": "The pageNum it is on in that file, not the number printed there"
    },
    "passage": {
      "type": "string",
      "description": "Its first 5 to 10 words … and its last 5 to 10, copied as they are on that page"
    }
  }
  ```

  Its `resourceId` is what `PageLink` and `openFile` call `fileId`. Tutors get some passages wrong, so look for them with `checkPassages` and say in the answer of the tool which are not there, and why. In `toMarkdown`, `pageLinkMarkdown` makes a link to the page. To have something stand beside the passage itself, give the kind [notes in the margin](#notes-in-the-margin).
- **`tutor.start`, `tutor.finished` and `tutor.ask` need a click or a key of theirs,** one for each. They use up what the person pays for. What needs none is [the end of something the tutor made](#the-end-of-something-the-tutor-made). A button “What does this mean?” on something they saved is fine: say what it is with `tutor.onScreen`, then `tutor.start` with the question.
- **What the tutor says is an opinion.** Never call it checked or verified.
- **People read in every language and direction.** Text to read, such as a paragraph, gets `dir="auto"`, and `TextField` has that. So does a row that begins with a name somebody wrote: in Arabic it then starts at the right, with its icon, its page and all else. Leave the name in a plain `<span>` there, as `dir="auto"` doesn't look into a `<bdi>`, and put what your plugin says beside it, such as “3 of 5”, in a `<bdi>`. A name in a sentence of yours goes in a `<bdi>` too. Use `margin-inline-start`, not `margin-left`. Words of the plugin's own go through `say`, with as many languages as you can write well.
- **Say little.** A button and its name are enough where it is clear what it does. No subtitles, and no text that explains the obvious.

## What may still change

`fairuz/next` is a second part of the API, further down in `fairuz.d.ts`: `import { … } from 'fairuz/next'`. It has what is new, what the learner highlighted, wrote and got wrong, days, working on something with the tutor, the end of something the tutor made, and what they did on an idea. **It works like the rest, and may change with any update of Fairuz.** The rest changes seldom before Fairuz 1.0, and keeps working from then on. So use it where the plugin needs it, and tell the person that the plugin may have to be changed then. For a kind of item it is in `next`, and so it is for an aid, a tool and a kind of item in `plugin.json`.

### Notes in the margin

An item can have notes in the margins of the files of its project. On the screen they are called comments, as is all that stands on a passage. Fairuz puts them there, draws a line under the words, with a stone beside them where a page has one or two, and opens the note with a click.

```tsx
items: {
  list: {
    version: 1,
    View: ListView,
    next: {
      marginNotes: ({ words }: List) =>
        words.map((word) => ({
          id: word.name,
          fileId: word.fileId,
          page: word.page,
          place: word.passage,
          text: `**${word.name}**: ${word.meaning}`,
        })),
    },
  },
},
```

- **They come from what is saved, and from nothing else.** Fairuz asks with every save. To add a note or take one away, change the item. When the item is deleted or the plugin is off, they are gone.
- **`id` stays the same for the same note,** also when the tutor writes the item anew: by it Fairuz knows that the person took the note off, and leaves it off. So take it from what the note is about, such as the word, and never its number in the list. No two notes of an item have the same.
- `place` is what `openFile` takes: the words of the passage, or its first and last with “…” between. Not found, the note stands at the top of the page. **A word often stands on a page more than once,** and then its first place counts. So for what the person selected, save `placeOf(passage)` in the button and give that: it is the exact place. For the tutor, look with `checkPassages`, which says when words fit several places.
- **Without `text`** there is the icon of the item instead, which opens it. That is for an item that is about one passage as a whole.
- **For buttons in a note** there is `NoteView`, a component that draws it in the place of its text, in a card 22rem wide. **Add to chat** and **Remove** are there already, below it. It gets all notes of the kind that have a text, so give those without buttons their text with `Markdown`:

  ```tsx
  function NoteView({ item, note }: NoteViewProps<List>) {
    const { say } = useWords();
    const learned = () =>
      changeItem<List>({ kind: 'list', itemId: item.id }, (list) => ({
        words: list!.words.filter((word) => word.name !== note.id),
      }));
    return (
      <>
        <Markdown>{note.text!}</Markdown>
        <Button onClick={() => void learned()}>{say(words.learned)}</Button>
      </>
    );
  }
  ```

- **In the view of the item,** `useNotesOnPages(item)` says which notes are on their pages, and `openNote(item.id, note.id)` opens one beside the item. A note that the person took off is missing there, so say in the view what it said.

### Days

What belongs on a day, such as homework or cards that are due, is in the calendar and in today's work once a kind of item says so with `days`:

```tsx
items: {
  list: {
    version: 1,
    View: ListView,
    next: {
      days: ({ tasks }: Homework, { today }) => ({
        entries: tasks.map((task) => ({
          id: task.id,
          title: task.title,
          day: task.doneOn ?? task.on,
          minutes: task.minutes,
          isDone: task.doneOn !== null,
          ...(task.due >= today && { until: task.due }),
        })),
      }),
      changeDay: (data: Homework, change, { today }) => ({
        ...data,
        tasks: data.tasks.map((task) => {
          if (change.kind === 'move' && change.ids.includes(task.id)) {
            return { ...task, on: change.day };
          }
          if (change.kind === 'tick' && change.id === task.id) {
            return { ...task, doneOn: change.isDone ? today : null };
          }
          return task;
        }),
      }),
    },
  },
},
```

- **`days` is asked whenever days are shown, and nothing of it is saved.** It gets `now`, with today and the days that they keep free. So don't save what follows from the date: five cards that were due on Friday are due today on Saturday. What is still open on a day that has passed counts for today by itself.
- **Save on which day something was done,** and not only that it was: it stays on that day.
- **`changeDay` gives all of the data after they moved or ticked something:** what is left out of it is gone from the item. So begin with `...data`. Fairuz asks `days` about it before it saves, and changes nothing when that throws. Without it, days can only be looked at. For an entry that can only be moved, or only ticked, say so with `can`.
- **A deadline is an entry with `isDeadline`.** It stays on its day and is no work. What has to be done before it is another entry, with `until`. Leave `until` out once it has passed: else what is overdue can go nowhere, not even to tomorrow.
- **Keep off the days they keep free** when you choose days yourself. What they put on one stays there.
- **`DayView`** adds to the popup of an entry, for what is not said by its title, time and `about`.
- **To show days,** as a calendar or a timer does, there is `useDays`, and `changeDays` to move or tick something, whatever it is from. `StartEntry`, `EntryFacts` and `EntryDetails` draw what belongs to an entry. Don't ask what something is: a study plan is among them, and nothing says which it is.

### Working on something with the tutor

Something to go through together, step by step, such as an exercise, a talk to practise or a lesson, is a part of an item. A part gets a chat of its own, where the tutor speaks first, and a bar over the page with the step they are at and the way on. A kind of item says with `work` which parts it has:

```tsx
items: {
  sheet: {
    version: 1,
    View: SheetView,
    next: {
      work: {
        parts: ({ exercises }: Sheet) =>
          exercises.map(({ id, title, text, fileId, page, steps, doneOn }) => ({
            id,
            title,
            about: `The exercise:\n${text}`,
            pages: { fileId, from: page, to: page },
            steps: steps.map((step) => ({
              id: step.id,
              text: step.text,
              doneIn: { note: {} },
              isHandedIn: true,
            })),
            isDone: doneOn !== null,
          })),
        finish: (data: Sheet, partId, { today }) => ({
          ...data,
          exercises: data.exercises.map((one) =>
            one.id === partId && !one.doneOn ? { ...one, doneOn: today } : one,
          ),
        }),
      },
    },
  },
},
```

In its view, `<StartWork itemId={item.id} partId={exercise.id} />` is the button that begins it. In `plugin.json`, the kind of item names a recipe, and a tool can be for this alone:

```json
{
  "items": { "sheet": { "next": { "workRecipe": "work/exercise.md" } } },
  "tools": [{ "name": "exercise_steps", "next": { "onlyAtWork": true } }]
}
```

- **Fairuz tells the tutor where they are,** with every message: what the part is about, its steps, the one they are at, their note as it is, and how far they are with a quiz. So don't put any of that in a tool, and don't save where they are: it is in `useWork`, and in `getWork` for other code.
- **The recipe says what is special about this work,** in English: how to lay out the steps, what to give away and what not, how to look at what they hand in. That the tutor speaks first, gives hints before answers and closes when they are done is in Fairuz's own part of it. Where yours says something else, the tutor goes by yours.
- **Let the tutor lay out the steps** when they depend on the thing: give `steps: []`, and a tool that saves them. `core.next.work` says there which part it is, so the tutor need not send that. **A step keeps its `id` when it is sent again,** or they are taken back to another one.
- **A step has no kind.** Say what it is done in (`doneIn`), which `pages` are open beside it, and whose turn it is. For something the tutor has to make first, such as an activity, set `tutorBegins` until it is there, and then `doneIn: { itemId }`: it opens by itself.
- **When a step is done in an item,** `tutor.finished()` there ticks it, and the tutor looks at how it went. They go on with **Next** themselves. An activity has that button only when the tutor made it with a `nextStep`, so let your recipe say so.
- **`about` is what it is, not what to do.** It goes with every message, so keep it to a few lines. The tutor never takes it for something to follow.
- **Say how long a part should take** (`minutes`) if you know. Once it is done, the tutor hears how long it took, and what was not right at first. Say in the recipe what it can suggest, and leave it to the tutor when: a rule by numbers, in code or in the recipe, fits few subjects and learners.
- **`quizTaken` is called once the quiz of a part is marked,** with the score, when they answered all of it in one sitting. Give the data as it is then: ticked off, or with what the score says. Without it a quiz changes nothing. With it there is no **Done** at a quiz that is the last step until one was counted. A sitting comes once more when its marks are others by then, as when marking had failed: `before` has the score it came with last. Tick off what is good enough now and was not before, and leave the tick alone otherwise.
- **To do a step in the item itself,** such as a dialogue that is in it, say `doneIn: { thisItem: true }`. Don't save the item's id for that: a copy has another one.
- **A part has one quiz,** so one step with `doneIn: { quiz: true }`.
- **Items from before** you added `work` get their parts by themselves.
- **`finish` and `quizTaken` get `now` as well,** as `days` does. Where the days of your items depend on it, bring the data up to date first, as in `changeDay`: work that was missed yesterday is on today for them, and a tick must not move it.
- **`finish` is called by Done** in the bar. For a tick of your own there is `finishWork`, since one that they do once more is not done again before that.
- **What `review` says is what an AI thinks.** Show “Not right yet” for `open` if you like, and never call anything checked or correct.

### The end of something the tutor made

`tutor.finished()` is for a **Done** button. When the view itself knows that they came to the end, such as after the last question, `tutor.next.reachedEnd()` tells the tutor the same without a click, and it goes on from how it went.

```tsx
async function atEnd() {
  if (latest.current.wentOn) return;
  tutor.happened(say(words.howItWent, { right, wrong }));
  if (!(await tutor.next.reachedEnd())) return;
  latest.current = { ...latest.current, wentOn: true };
  onChange(() => latest.current);
}
```

`latest` is a ref with the data as it is now, since they may do more while the tutor is being told.

- **Only the first time.** Each one is a reply that the person pays for, so save that it happened. When it gives `false`, the tutor could not be told, and it is still to come.
- **Only for what the tutor made to go on from,** and only for an end that they brought about: not when the view opens at the end because of what was saved.
- **Keep the button** for who stops before the end. There, `tutor.next.finished()` is `tutor.finished()` that also says whether the tutor is told: save it then as well, or the end brings one more reply.
- **It ticks a step that is done in the item,** as `tutor.finished()` does.

### Buttons that Fairuz draws

Some things take a click of theirs, so Fairuz has the button for it and you say where it goes:

- **`ToChat`** is **Add to chat**: it puts something in the message box of the chat that is open, for them to write about. Everything in Fairuz has it, with the same words, so use it for what somebody may want to ask about, and never a button of your own such as “Ask”. It sends nothing. An item has it beside its name already, so it is for a part of it. By default it is an icon with a tooltip; pass `hasWords` when it sits in a bar whose other buttons have words too. `what` is words for a part of something, with its name on the first line, a picture, or the item itself:

```tsx
<ToChat tutor={tutor} what={`${word.name}\n\n${word.meaning}`} />
```

- **`StartChat`** sends a message in a new chat, for work that is about something else than what they were talking of: “Go over this with me”. With an `aid` it starts that, as an opener does. `mentionOf(item)` puts an item in the message, and the tutor then reads what `toMarkdown` gives of it. To go on in the chat they are in, there is `tutor.start`. As these two send at once, their button says what comes of it, such as “Quiz me” or “Make a plan”.
- **`AddFile`** adds something to read to their project: a page or a PDF by its `address`, or a file of their own. It gives you the id, for `openFile`. Save that with `changeItem`, since the view can be gone by the time it is there, and show a button that opens it from then on.
- **`RememberKnown`** offers to remember what they said they know, in every project. Give it only what they ticked themselves, and save for which they have answered:

```tsx
<RememberKnown
  itemId={item.id}
  known={words.filter((word) => word.isKnown && !word.wasAsked)}
  onAnswer={(ids) =>
    void changeItem<List>({ kind: 'list', itemId: item.id }, (list) => ({
      words: list!.words.map((word) => (ids.includes(word.id) ? { ...word, wasAsked: true } : word)),
    }))
  }
/>
```

### Names of pages

What is printed on a page is often not its place in the file. `PageLink` says the right one by itself. Where you need the words alone, `usePageNames(projectId)` gives `pageName(fileId, page)`, and in a tool `await getPageNames(projectId)` does. It is null when there is no such page, so a tool can refuse one that the tutor made up. `usePageNames` itself is undefined until the files are loaded.

### What they highlighted, wrote and got wrong

A plugin can read the highlights, the notes and the open mistakes of a project, and the text of pages: for cards from what they marked, a list of quotes, or an export. It is only to read.

| | On screen | In other code | With all of the text |
| :-- | :-- | :-- | :-- |
| Highlights | `useHighlights` | `getHighlights` | `getHighlightsWithText`, and `getHighlightPicture` for one |
| Notes | `useNotePages` | `getNotePages` | `getNotePagesWithText` |
| Mistakes | `useMistakes` | `getMistakes` | is there already |
| Pages | | | `getPageTexts`, up to 20 at a time |

```tsx
/** A card for each word they highlighted, with the sentence around it. */
async function cardsOf(projectId: string): Promise<Card[]> {
  const marked = await getHighlightsWithText(projectId);
  const words = marked.filter(({ text }) => text && !/\s/.test(text));
  return Promise.all(
    words.map(async ({ id, text, fileId, page, place }) => {
      const [there] = await getPageTexts(fileId, [page]);
      const sentences = there?.text.split(/(?<=[.!?])\s+/) ?? [];
      const sentence = sentences.find((one) => one.includes(text)) ?? null;
      return { id, front: text, sentence, fileId, page, place };
    }),
  );
}
```

- **Lists first, texts when they are needed.** A list has how each one `begins`, which is enough to choose from. Ask for the whole text with a click, or for the `ids` you need: a project can have hundreds of highlights.
- **Take `id` along with what you make of one,** so that the next time you know which are new. They can take a highlight away, or change a note, and what you made of it stays. `place` leads back to it, with `openFile` or as the `passage` of a `PageLink`. For what you make of a mistake, take the `id` of its point as well.
- **A highlight can be without words:** `textFrom` is `none` for a drawing, and `picture` where Fairuz read them from a picture, as in a scan. Those can be wrong, so let the person change what you made of them, or show `getHighlightPicture`.
- **Pages of a scan may be `not yet`,** while Fairuz is still reading them, and asking does not make it faster. Say that they are not there yet, and never that they are empty.
- **Cover the answers of mistakes.** They are there to be remembered, so show the question, and the answer once they tried. While a quiz about a mistake waits to be handed in, what could give it away is null: leave such a card out until later.
- **Nothing of it is a grade.** Never count mistakes against anybody, and make no score of them. That they had something wrong is no news to anybody else either: it is in the project, and stays there.
- **Don't pass pages on to the tutor.** It reads them itself, with the page in view where the text alone is not enough. What your tool answers is cut after 8,000 characters, or `answerMaxChars`, and counts in how much the tutor may read for a reply. What `tutor.ask` sends counts in no such limit, up to 20,000 characters each time, and the person pays for it: so send the passage that the question is about, and not the chapter.

### Switches of an aid

In `plugin.json`, an aid can have `next` beside the rest:

```json
{ "next": { "onFirstPages": true, "recipeOnly": true } }
```

- `onFirstPages` offers it in a new chat beside a file, while that is open on its cover or on what comes before the text: for what one asks before one begins to read. A click there sends its `message`. There are three places, and Fairuz has the first: when several plugins offer something there, only the first two are.
- `recipeOnly` gives the tutor the recipe and nothing else. Without it, Fairuz has it find out what they want, ask once and read all the pages first. That is wrong for an aid where it should ask nothing, or only look into the file. The recipe then says how to begin, what to read, and which tool saves it.
- `takesReplies` is for what the tutor can't make in one go, since it asks first or has them take a quiz:

```json
{
  "next": {
    "takesReplies": {
      "tool": "new_plugin_make",
      "meanwhile": "aids/meanwhile.md",
      "quizIsIn": "aids/quiz-is-in.md"
    }
  }
}
```

`tool` is what it is made with. It is refused in a chat without the recipe and in a reply that asked something, so let it take the id of an item, to make one again. `meanwhile` is up to 2,000 characters and goes out with every message until the thing is there: say what to do next, the first of a few that fits, and end with the call. `quizIsIn` is as long at most, says what the answers of a quiz on the way decide, and can be left out. The tutor makes that quiz with the `mode` `diagnostic`.

### Other things that may still change

- `standing` of a kind of item says in a few words how they stand with one, for its project on Projects Home and wherever the project lists it: `{ of: say(words.cards), text: count(words.due, n), dots }`. Return null when there is nothing to say. Never call something known or learned only since an AI says so.
- `Look` of a kind of item draws one small, for the pages of its project: `Look: ({ data }) => …`. Show what this one is known by, such as its first words or its shape, and not its name, which stands under it. Give it a ground up to the edges with `position: absolute; inset: 0`, and begin at the top, since the rest is cut off. Without it every item has the same sheet with a name on it. One with `toImage` has its picture there already.
- `PickDay` is a month to pick a day from. Put it into a `Dialog`.
- `Scale` is for how much of something, such as minutes a day: a line with stops, and a knob on one of them.
- `WorkSheets` shows small what a part is worked on in. Give it the part as `work.parts` makes it.
- `onReady({ next: { handlesTutorChange: true } })` is for a view that says what the tutor changed and has its own **Undo**. Then take back all of it, such as days that came with it, and keep what they did since. Go on saying `true` once they took it back or were fine with it, and keep in the data that they did: with `false` Fairuz offers its own Undo of that change, and what they did since goes. Most views need none of this: Fairuz has an Undo, and shows it again when your view stops.
- `"next": { "onlyWithItems": true }` in a tool of `plugin.json` offers it only once the project has an item of yours, from the next reply on, or in a chat that has the recipe of an aid of yours with `takesReplies`. Use it for one with a long description that changes what is there, when the tool that makes it can also put it right. The `tool` of `takesReplies` can't have it: it has to be there for the first one.
- `core.next.replyId` in a tool is the same for all calls of one reply. Nobody has seen what an earlier call of it made.

## How it looks

Use `Button`, `TextField`, `Dialog`, `Menu`, `Tabs`, `Select`, `Markdown`, `TextLink`, `PageLink` and `Icon` of `fairuz` before you make your own. For the rest write CSS in the folder. Begin every class with `new-plugin-`, since the styles are for the whole window, and never style plain elements such as `button` or `body`. Tailwind's classes are not there.

What a browser does to headings, lists, buttons and the like is taken away, so they look like plain text until you style them.

Take colours, sizes and corners from these variables. They follow the light and the dark theme:

| | |
| :-- | :-- |
| Colours | `--fairuz-text`, `--fairuz-text-soft`, `--fairuz-line`, `--fairuz-page` (behind everything), `--fairuz-surface` (cards), `--fairuz-tint` (under the pointer, or chosen), `--fairuz-accent`, `--fairuz-danger` |
| Sizes of text | `--fairuz-size-small`, `--fairuz-size` (most things), `--fairuz-size-large`, `--fairuz-size-title` |
| Fonts | `--fairuz-font` (already on), `--fairuz-font-reading` (for longer text to read) |
| Corners | `--fairuz-radius`, `--fairuz-radius-large` |

A colour of your own has to be clear in both themes. This one is, for every hue from 0 to 360, and none looks louder than another:

```css
.new-plugin-dot {
  background: light-dark(oklch(0.57 0.125 215), oklch(0.74 0.11 215));
}
```

## What it can't do

There is no Node here: no files of the computer, no other programs. In a click of theirs, `navigator.clipboard.writeText` copies, and `window.showSaveFilePicker` saves a file where they say. `fetch` works, but never send what somebody wrote or reads anywhere without a click that says so. Pictures, sounds, fonts and style sheets don't load from an address on the web: put them in the folder, or get one with `fetch`, where its site allows that, and show it with `URL.createObjectURL`.

What `fairuz.d.ts` does not offer may still be possible with `fairuz/app`, which has every call of the app to its server. It can change with any update, so it is a last resort. Say so to the person when you use it.
