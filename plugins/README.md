# Make a plugin for Fairuz

A plugin adds something to Fairuz: a button on a selected passage, a page, something you save in a project, a tool for the tutor. It is a folder with a few files, and you don't have to be able to program: a coding agent such as Claude Code or Codex can write it.

## With a coding agent

1. In Fairuz, open **Settings → Plugins → Open plugins folder**.
2. Start your agent in that folder and tell it what you want:

   ```text
   Read https://raw.githubusercontent.com/zruq/fairuz/main/plugins/AGENTS.md and make me a Fairuz plugin that …
   ```

3. Back in Settings, the plugin is there and says **New**. Turn it on. Then click its name and choose **Allow changes to its files** in the menu `⋯`, so that your agent can go on with it.
4. When it has changed something, press **Reload** at the top of the window.

## By hand

Copy [`new-plugin`](new-plugin) into the plugins folder and make it yours, for example as `reading-log`:

- call the folder `reading-log`;
- in all its files, replace `new-plugin` with `reading-log` and `new_plugin` with `reading_log`;
- in `plugin.json`, replace “New plugin” with the name people see.

Then go on with steps 3 and 4 above. [`AGENTS.md`](AGENTS.md) is the guide, and [`fairuz.d.ts`](fairuz.d.ts) is everything a plugin can use.

Larger ones to read are three that come with Fairuz: [`glossary`](glossary), something that the tutor writes and one looks things up in, [`calendar`](calendar), a page with a widget on Projects Home, and [`whiteboards`](whiteboards), something to save in a project that the tutor can draw on. They use the same API, but are built with the app, so their libraries and the classes in their markup are not there for yours.

## Know what it can do

A plugin that is on can read, change and delete everything you have in Fairuz, and send it anywhere. Allow changes only for one that you or your agent write: Fairuz doesn't ask about its files any more then.

## Give it to others

Give it a line that says what it adds, and a picture: `about` and `picture` in `plugin.json`. Then click its name in **Settings → Plugins** and choose **Save as a file** in the menu `⋯`. They add that file with **Settings → Plugins → Add from a file…**.
