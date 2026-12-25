import type { WordsPlace } from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import type { Plugin } from '../../plugins/plugin.ts';
import { useDrawing } from '../../plugins/use-plugins.ts';
import { useFirstPageMessages, usePassageAids } from '../../state/use-study-aids.ts';
import { sectionOfKind } from '../overview/things.ts';
import { SettingsCard } from './settings-section.tsx';

/**
 * Where a plugin is in the app. Core works it out from what the plugin has, so that nobody has
 * to write it. **A new place where core shows something of a plugin goes in here too.**
 */
export function PluginPlaces({ plugin }: { plugin: Plugin }) {
  const { t } = useLingui();
  const { page, homeWidget, header, selection = {}, aids = {}, tools = {} } = plugin;
  // The first one that can draw does it for all of the app.
  const isForDrawing = useDrawing()?.pluginId === plugin.id;
  const sketch = t({ message: 'Sketch', context: 'note block' });
  const items = Object.entries(plugin.items ?? {});
  const at = (place: 'projects' | 'days') => page?.buttons?.includes(place) ?? false;
  const name = <Name>{t(plugin.name)}</Name>;
  const typed = (label: string) => (
    <Trans comment="Where a plugin is in a menu: “Type / and choose Sketch”">
      Type / and choose <Name>{label}</Name>
    </Trans>
  );
  const buttons = Object.values(selection);
  // That menu has room for some of all plugins, and not always for each one of this.
  const passageAids = usePassageAids().filter(({ skillId }) => skillId.startsWith(`${plugin.id}/`));
  const firstPageMessages = useFirstPageMessages(plugin.id);
  /** Buttons for selected words that are in one more place than in files. */
  const alsoIn = (place: WordsPlace) => buttons.filter((button) => button.alsoIn.includes(place));

  const all: [place: string, ...lines: ReactNode[]][] = [
    [
      t`Projects`,
      at('projects') && <Trans comment="Where a button is">{name}, at the top</Trans>,
      homeWidget && <Trans>Beside your projects, once there is something to show</Trans>,
      items.some(([, { next }]) => next?.days) && (
        <Trans comment="Where work of a plugin is that belongs on a day">
          In the work of each day, beside your projects
        </Trans>
      ),
    ],
    [
      t({ message: 'What you work on', comment: 'A place in the app: study plans, exercises' }),
      at('days') && (
        <Trans comment="Where a page is opened from">
          {name}, in the menu ⋯ of anything with days
        </Trans>
      ),
      isForDrawing && <Trans comment="Such as of a study plan">Steps that are done by hand</Trans>,
    ],
    [
      t({ message: 'In a project', comment: 'Where a plugin is in the app' }),
      ...items.map(([kind, { plural, ...is }]) =>
        sectionOfKind(is) === 'aids' ? (
          <Trans key={kind} comment="Where a list is: “Flashcards, with your study aids”">
            <Name>{t(plural)}</Name>, with your study aids
          </Trans>
        ) : (
          <Trans key={kind} comment="Where a list is: “Whiteboards, with your notes”">
            <Name>{t(plural)}</Name>, with your notes
          </Trans>
        ),
      ),
    ],
    [
      t({ message: 'On a passage', comment: 'Where a plugin is in the app' }),
      ...buttons.map(({ label }) => (
        <Trans key={label.id} comment="Where a button is: “Make a card, once you select it”">
          <Name>{t(label)}</Name>, once you select it
        </Trans>
      )),
      ...passageAids.map(({ skillId, label }) => (
        <Trans key={skillId} comment="Where a study aid is: “Flashcards, once you select it, in…”">
          <Name>{label}</Name>, once you select it, in the menu ⋯
        </Trans>
      )),
      ...alsoIn('menu').map(({ label }) => (
        <Trans key={label.id}>
          <Name>{t(label)}</Name>, with a right click on words in chats, notes and saved work
        </Trans>
      )),
      items.some(([, { next }]) => next?.marginNotes) && (
        <Trans comment="Where notes and small icons of a plugin are: in the margin beside a passage">
          In the margin beside it
        </Trans>
      ),
    ],
    [
      t({ message: 'In a chat', comment: 'Where a plugin is in the app' }),
      Object.keys(tools).length > 0 && <Trans>Fairuz can use it</Trans>,
      ...Object.values(aids).map((label) => typed(t(label))),
      ...firstPageMessages.map((message) => (
        <Trans key={message} comment="Where a message to the tutor is offered">
          <Name>{message}</Name>, beside the first pages of a file
        </Trans>
      )),
      ...alsoIn('replies').map(({ label }) => (
        <Trans key={label.id}>
          <Name>{t(label)}</Name>, once you select words of a reply
        </Trans>
      )),
    ],
    [
      t({ message: 'In a note', comment: 'Where a plugin is in the app' }),
      ...items.map(([, { inNote }]) => inNote && typed(t(inNote.label))),
    ],
    [
      t({ message: 'In a quiz', comment: 'Where a plugin is in the app' }),
      isForDrawing && (
        <Trans>
          In a written answer, type / and choose <Name>{sketch}</Name>
        </Trans>
      ),
    ],
    [
      t({ message: 'Everywhere', comment: 'Where a plugin is in the app' }),
      header && <Trans>At the top of the window</Trans>,
    ],
  ];

  const places = all
    .map(([place, ...lines]) => ({ place, lines: lines.filter(Boolean) }))
    .filter(({ lines }) => lines.length > 0);
  if (places.length === 0) return null;

  return (
    <SettingsCard
      className="set-where"
      title={
        <Trans comment="Heading: the places in the app where a plugin is">Where you find it</Trans>
      }
    >
      <dl>
        {places.map(({ place, lines }) => (
          <div key={place}>
            <dt>{place}</dt>
            {lines.map((line, i) => (
              <dd key={i}>{line}</dd>
            ))}
          </div>
        ))}
      </dl>
    </SettingsCard>
  );
}

/** What it is called in the app, among the words around it. */
const Name = ({ children }: { children: ReactNode }) => (
  <b className="font-semibold">
    <bdi>{children}</bdi>
  </b>
);
