import type { MessageDescriptor } from '@lingui/core';
import { msg, ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { INTERFACE_SIZES, type ThemePreference, type UiLocalePreference } from '@fairuz/contracts';
import { useRef, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { LANGUAGE_ENDONYMS } from '../../lib/locale.ts';
import { useInterfaceSize } from '../../state/use-interface-size.ts';
import { useLocalePreference } from '../../state/use-locale-preference.ts';
import { useSpelling } from '../../state/use-spelling.ts';
import { useThemePreference } from '../../state/use-theme-preference.ts';
import { useOfficeMutation, useOfficeState } from '../../state/use-workbench-data.ts';
import { canReport, openReport } from '../../state/report.ts';
import { useUpdateState } from '../../state/update-state.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { MenuCheckboxItem, MenuPopup, MenuRoot, MenuTrigger } from '../ui/menu.tsx';
import { Select } from '../ui/select.tsx';
import { UpdateButton, UpdateStatus } from '../updates/update-control.tsx';
import { BackupSettings } from './backup-settings.tsx';
import { DeleteEverything } from './delete-everything.tsx';
import { Segmented, SettingRow, SettingsCard } from './settings-section.tsx';
import { ThemeChoice } from './theme-choice.tsx';

/** Module-level labels are lazy descriptors (`msg`), translated at render time with `t(...)`. */
const THEME_LABELS = {
  system: msg({ message: 'Match system', comment: 'Follow the operating system setting' }),
  light: msg({ message: 'Light', context: 'theme' }),
  dark: msg({ message: 'Dark', context: 'theme' }),
} satisfies Record<ThemePreference, MessageDescriptor>;

/** The window, the files behind it, and which Fairuz this is. */
export function GeneralSettings() {
  const { t } = useLingui();
  const { preference: theme, choose: chooseTheme, saveFailed: themeFailed } = useThemePreference();
  const {
    preference: locale,
    choose: chooseLocale,
    saveFailed: localeFailed,
  } = useLocalePreference();
  const names = {
    system: t(THEME_LABELS.system),
    light: t(THEME_LABELS.light),
    dark: t(THEME_LABELS.dark),
  };
  const openFolder = window.fairuz?.openFolder;
  const hasData = openFolder !== undefined || window.fairuz?.chooseBackupPlace !== undefined;
  return (
    <div className="ov-cards">
      <div className="ov-stack is-wide">
        <SettingsCard title={<Trans comment="Heading in Settings">Look and language</Trans>}>
          <div className="set-rows">
            <SettingRow label={<Trans>Theme</Trans>} saveFailed={themeFailed}>
              <ThemeChoice label={t`Theme`} names={names} value={theme} onChange={chooseTheme} />
            </SettingRow>
            <SettingRow
              label={<Trans>Language</Trans>}
              hint={<Trans>Fairuz replies in the language you write in.</Trans>}
              saveFailed={localeFailed}
            >
              <Segmented<UiLocalePreference>
                label={t`Language`}
                value={locale}
                onChange={chooseLocale}
                options={[
                  { value: 'system', label: names.system },
                  ...(['en', 'fr', 'ar'] as const).map((value) => ({
                    value,
                    label: LANGUAGE_ENDONYMS[value],
                    lang: value,
                  })),
                ]}
              />
            </SettingRow>
            <SizeSetting />
            <SpellingSetting />
          </div>
        </SettingsCard>
        {hasData ? (
          <SettingsCard title={<Trans comment="Heading in Settings">Your data</Trans>}>
            <div className="set-rows">
              {openFolder ? (
                <SettingRow label={<Trans>Data folder</Trans>}>
                  <Button onClick={() => void openFolder()}>
                    <Trans context="the data folder">Open</Trans>
                  </Button>
                </SettingRow>
              ) : null}
              <BackupSettings />
              <DeleteEverything />
            </div>
          </SettingsCard>
        ) : null}
      </div>
      <AppCard />
    </div>
  );
}

/** Which Fairuz this is, and what comes with it. */
function AppCard() {
  const connection = useWorkbenchStore((s) => s.connection);
  const hasUpdates = useUpdateState((s) => s.state.phase !== 'off');
  const openLicenses = window.fairuz?.openLicenses;
  return (
    <SettingsCard
      className="set-app"
      title={
        connection.status === 'connected' ? (
          <Trans>Fairuz {ph({ serverVersion: connection.health.serverVersion })}</Trans>
        ) : (
          'Fairuz'
        )
      }
    >
      {connection.status === 'connecting' ? (
        <p className="text-xs text-stone-600">
          <Trans>Connecting…</Trans>
        </p>
      ) : connection.status === 'error' ? (
        <p className="text-xs text-red-700">
          <Trans comment="reason explains why the connection failed (it may be in English)">
            Not connected: {ph({ reason: connection.reason })}
          </Trans>
        </p>
      ) : null}
      <div className="set-rows">
        {hasUpdates ? (
          <div id="updates">
            <SettingRow label={<Trans>Updates</Trans>} hint={<UpdateStatus />}>
              <UpdateButton />
            </SettingRow>
          </div>
        ) : null}
        <OfficeSetting />
      </div>
      {canReport() || openLicenses ? (
        <ul className="set-links">
          {canReport() ? (
            <>
              <li>
                <button
                  type="button"
                  onClick={() => void openReport('problem')}
                  className="ov-line"
                >
                  <Trans>Report a problem</Trans>
                </button>
              </li>
              <li>
                <button type="button" onClick={() => void openReport('idea')} className="ov-line">
                  <Trans>Suggest an idea</Trans>
                </button>
              </li>
            </>
          ) : null}
          {openLicenses ? (
            <li>
              <button type="button" onClick={() => void openLicenses()} className="ov-line">
                <Trans comment="Opens the terms of Fairuz and of what it is made of">
                  Licenses
                </Trans>
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </SettingsCard>
  );
}

function SizeSetting() {
  const { t } = useLingui();
  const { number } = useFormatters();
  const { size, choose } = useInterfaceSize();
  if (size === null) return null;
  return (
    <SettingRow label={<Trans>Interface size</Trans>}>
      <Select
        label={t`Interface size`}
        className="min-w-24"
        value={String(size)}
        onChange={(next) => {
          const known = INTERFACE_SIZES.find((one) => String(one) === next);
          if (known) choose(known);
        }}
        options={INTERFACE_SIZES.map((one) => ({
          value: String(one),
          label: number(one, { style: 'percent' }),
        }))}
      />
    </SettingRow>
  );
}

function SpellingSetting() {
  const { t } = useLingui();
  const { locale, list } = useFormatters();
  const spelling = useSpelling();
  // Those that were on when the list was opened come first, and stay where they are meanwhile.
  const [first, setFirst] = useState<readonly string[]>([]);
  if (!spelling) return null;
  const { offered, chosen, choose, saveFailed } = spelling;

  const names = new Intl.DisplayNames([locale], { type: 'language', languageDisplay: 'standard' });
  const nameOf = (code: string) => names.of(code) ?? code;
  const byName = (codes: readonly string[]) =>
    codes.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b), locale));
  const shown =
    chosen.length > 0
      ? list(byName(chosen).map(nameOf), { type: 'unit', style: 'short' })
      : t({ message: 'Off', comment: 'Spelling is not checked in any language' });
  return (
    <SettingRow label={<Trans>Spelling</Trans>} saveFailed={saveFailed}>
      <MenuRoot onOpenChange={(open) => open && setFirst(chosen)}>
        <MenuTrigger
          aria-label={t({
            message: `Spelling: ${ph({ languages: shown })}`,
            comment: 'Button that opens a list of languages; languages are those that are on',
          })}
          className="fairuz-field inline-flex max-w-80 cursor-pointer items-center gap-2 pe-2.25 text-start"
        >
          <span className="min-w-0 flex-1 truncate">{shown}</span>
          <ChevronDownIcon size={11} className="shrink-0 text-tool" />
        </MenuTrigger>
        <MenuPopup className="max-h-[min(20rem,var(--available-height))] w-64 space-y-px overflow-y-auto">
          {[
            ...byName(offered.filter((code) => first.includes(code))),
            ...byName(offered.filter((code) => !first.includes(code))),
          ].map((code) => (
            <MenuCheckboxItem
              key={code}
              closeOnClick={false}
              checked={chosen.includes(code)}
              onCheckedChange={(isOn) =>
                choose(isOn ? [...chosen, code] : chosen.filter((one) => one !== code))
              }
            >
              <bdi className="truncate">{nameOf(code)}</bdi>
            </MenuCheckboxItem>
          ))}
        </MenuPopup>
      </MenuRoot>
    </SettingRow>
  );
}

/**
 * LibreOffice, to take it away again. It is offered where files that need it are added, and
 * there is nothing to do about one of the learner's own.
 */
function OfficeSetting() {
  const { data: office } = useOfficeState(true);
  const change = useOfficeMutation();
  const row = useRef<HTMLDivElement>(null);
  if (office?.phase !== 'ready' || office.isOwn) return null;
  // The row goes, and the keyboard with it, which goes on at the first title of the page.
  const title = () => row.current?.closest('[data-scrolls]')?.querySelector<HTMLElement>('h2');
  return (
    <div ref={row}>
      <SettingRow
        label="LibreOffice"
        hint={
          <Trans comment="What LibreOffice is there for">
            Opens slides, Word files, and XLS or ODS tables.
          </Trans>
        }
        error={change.error?.message}
      >
        <Button
          disabled={change.isPending}
          focusableWhenDisabled
          onClick={() => {
            const next = title();
            change.mutate('remove', { onSuccess: () => next?.focus() });
          }}
        >
          <Trans>Remove</Trans>
        </Button>
      </SettingRow>
    </div>
  );
}
