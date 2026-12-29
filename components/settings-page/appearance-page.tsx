'use client';

/**
 * Appearance & language: the theme and language controls extracted from
 * the header, the auto-confirm switch split out of GeneralSettings, and
 * an Advanced → Data area holding the usage dashboard and clear cache
 * (moved, not deleted).
 */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/hooks/use-i18n';
import { useTheme } from '@/lib/hooks/use-theme';
import { useFocusRings } from '@/lib/hooks/use-focus-rings';
import { supportedLocales } from '@/lib/i18n';
import { useSettingsStore } from '@/lib/store/settings';
import { cn } from '@/lib/utils';
import { UsageDashboard } from '@/components/settings/usage-dashboard';
import { ClearCacheSection } from './clear-cache-section';

const THEMES = ['light', 'dark', 'system'] as const;

export function AppearancePage() {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const autoConfirm = useSettingsStore((s) => s.autoConfirmRecommendedAnswer);
  const setAutoConfirm = useSettingsStore((s) => s.setAutoConfirmRecommendedAnswer);
  const [focusRings, setFocusRings] = useFocusRings();
  const [dataOpen, setDataOpen] = useState(false);

  return (
    <div className="space-y-8">
      <p className="text-sm leading-relaxed text-n-ink-2">
        {t('settings.page.appearance.subtitle')}
      </p>

      <section aria-label={t('settings.theme')}>
        <h2 className="text-sm font-semibold text-n-ink">{t('settings.theme')}</h2>
        <p className="mt-1 text-[13px] text-n-ink-2">{t('settings.themeDesc')}</p>
        <div
          className="mt-3 flex flex-wrap gap-1"
          role="radiogroup"
          aria-label={t('settings.theme')}
        >
          {THEMES.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              data-testid={`settings-theme-${value}`}
              onClick={() => setTheme(value)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[13px] transition-colors',
                theme === value
                  ? 'bg-n-gray-bg font-medium text-n-ink'
                  : 'text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
              )}
            >
              {t(`settings.themeOptions.${value}`)}
            </button>
          ))}
        </div>
      </section>

      <section aria-label={t('settings.language')}>
        <h2 className="text-sm font-semibold text-n-ink">{t('settings.language')}</h2>
        <p className="mt-1 text-[13px] text-n-ink-2">{t('settings.languageDesc')}</p>
        <div
          className="mt-3 flex flex-wrap gap-1"
          role="radiogroup"
          aria-label={t('settings.language')}
        >
          {supportedLocales.map((entry) => (
            <button
              key={entry.code}
              type="button"
              role="radio"
              aria-checked={locale === entry.code}
              data-testid={`settings-language-${entry.code}`}
              onClick={() => setLocale(entry.code)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[13px] transition-colors',
                locale === entry.code
                  ? 'bg-n-gray-bg font-medium text-n-ink'
                  : 'text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </section>

      <section
        className="flex items-center justify-between gap-4"
        aria-label={t('settings.focusRings')}
      >
        <div className="min-w-0 flex-1">
          <Label htmlFor="settings-focus-rings" className="text-sm font-medium">
            {t('settings.focusRings')}
          </Label>
          <p className="mt-0.5 text-[13px] leading-relaxed text-n-ink-2">
            {t('settings.focusRingsDesc')}
          </p>
        </div>
        <Switch
          id="settings-focus-rings"
          data-testid="settings-focus-rings"
          checked={focusRings}
          onCheckedChange={setFocusRings}
        />
      </section>

      <section
        className="flex items-center justify-between gap-4"
        aria-label={t('settings.autoConfirmRecommended')}
      >
        <div className="min-w-0 flex-1">
          <Label htmlFor="settings-auto-confirm" className="text-sm font-medium">
            {t('settings.autoConfirmRecommended')}
          </Label>
          <p className="mt-0.5 text-[13px] leading-relaxed text-n-ink-2">
            {t('settings.autoConfirmRecommendedDesc')}
          </p>
        </div>
        <Switch
          id="settings-auto-confirm"
          data-testid="settings-auto-confirm"
          checked={autoConfirm}
          onCheckedChange={setAutoConfirm}
        />
      </section>

      <section className="rounded-lg border border-n-line" data-testid="settings-data-advanced">
        <button
          type="button"
          aria-expanded={dataOpen}
          onClick={() => setDataOpen((value) => !value)}
          className="flex w-full items-center gap-3 p-4 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-n-ink">
              {t('settings.page.appearance.dataTitle')}
            </span>
            <span className="block text-[13px] text-n-ink-2">
              {t('settings.page.appearance.dataDesc')}
            </span>
          </span>
          <ChevronDown
            className={cn(
              'size-4 shrink-0 text-n-ink-2 transition-transform',
              dataOpen && 'rotate-180',
            )}
          />
        </button>
        {dataOpen && (
          <div className="space-y-6 border-t border-n-line p-4">
            <UsageDashboard />
            <ClearCacheSection />
          </div>
        )}
      </section>
    </div>
  );
}
