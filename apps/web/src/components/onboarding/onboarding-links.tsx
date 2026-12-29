import { Trans, useLingui } from '@lingui/react/macro';
import type { UiLocale } from '@fairuz/contracts';
import { LANGUAGE_ENDONYMS } from '../../lib/locale.ts';
import { useLocalePreference } from '../../state/use-locale-preference.ts';
import { useSettingsNavigation } from '../../state/use-settings-navigation.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon, SettingsIcon } from '../ui/icons.tsx';
import { MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRoot, MenuTrigger } from '../ui/menu.tsx';

const LANGUAGES = Object.entries(LANGUAGE_ENDONYMS) as [UiLocale, string][];

/** In the header before there is a project: the language, for whom it was guessed wrong. */
export function OnboardingLinks() {
  const { t } = useLingui();
  const { resolved, choose } = useLocalePreference();
  const { openSettings } = useSettingsNavigation();
  return (
    <>
      <MenuRoot>
        <MenuTrigger
          render={<Button variant="ghost" more={<ChevronDownIcon size={10} />} />}
          aria-label={`${t`Language`}: ${LANGUAGE_ENDONYMS[resolved]}`}
        >
          {LANGUAGE_ENDONYMS[resolved]}
        </MenuTrigger>
        <MenuPopup wordsAt={12}>
          <MenuRadioGroup value={resolved} onValueChange={(next: UiLocale) => choose(next)}>
            {LANGUAGES.map(([locale, name]) => (
              <MenuRadioItem key={locale} value={locale}>
                <span lang={locale}>{name}</span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuPopup>
      </MenuRoot>
      <Button icon={<SettingsIcon size={16} />} variant="ghost" onClick={() => openSettings()}>
        <Trans>Settings</Trans>
      </Button>
    </>
  );
}
