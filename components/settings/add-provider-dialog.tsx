'use client';

/**
 * Add a language-model server. Chat is OpenAI-compatible only: every
 * user-added provider is the `openai-compatible` preset, and the preset
 * base URLs below (Moonshot, OpenRouter, …) are just starting points for
 * its address — OpenRouter is one such endpoint, not a different kind.
 * There are no Anthropic or Google modes: no such presets exist, and a
 * mode that can never submit must not be offered.
 */
import { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus } from 'lucide-react';
import { useI18n } from '@/lib/hooks/use-i18n';
import { cn } from '@/lib/utils';
import type { ApplyChange, ModelSettingsView } from '@/lib/model-settings/client';
import { newProviderId } from '@/lib/model-settings/edit';
import { reportApply } from './server-settings';

export const OPENAI_COMPATIBLE_BASE_URLS: readonly { label: string; url: string }[] = [
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { label: 'Moonshot', url: 'https://api.moonshot.ai/v1' },
  { label: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { label: 'Qwen', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { label: 'Ollama', url: 'http://localhost:11434/v1' },
];

const PRESET = 'openai-compatible';

interface AddProviderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: ModelSettingsView;
  apply: ApplyChange;
  /** Called with the new provider's id once it is saved. */
  onAdded: (providerId: string) => void;
}

export function AddProviderDialog({
  open,
  onOpenChange,
  view,
  apply,
  onAdded,
}: AddProviderDialogProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Reset form when dialog closes (derived state pattern)
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setName('');
      setBaseUrl('');
    }
  }

  const available = view.presets.some((entry) => entry.id === PRESET);
  const id = name.trim() && newProviderId(view, name);
  const canSubmit = Boolean(id && baseUrl.trim() && available);

  const handleAdd = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const result = await apply(
        {
          kind: 'provider',
          id,
          name: name.trim(),
          preset: PRESET,
          baseUrl: baseUrl.trim(),
        },
        view,
      );
      if (reportApply(result, t)) onAdded(id);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[450px]">
        <DialogTitle className="sr-only">{t('settings.addProviderDialog')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('settings.addProviderDescription')}
        </DialogDescription>
        <div className="space-y-4">
          <div className="border-b pb-3">
            <h2 className="text-lg font-semibold">{t('settings.addProviderDialog')}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              {t('settings.page.addServer.desc')}
            </p>
          </div>

          <div className="space-y-2">
            <Label>{t('settings.providerName')}</Label>
            <Input
              placeholder={t('settings.providerNamePlaceholder')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {id && (
              <p className="text-[13px] text-muted-foreground">
                {t('settings.serverConfig.providerIdHint', { id })}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>{t('settings.defaultBaseUrl')}</Label>
            <Input
              type="url"
              placeholder="https://api.example.com/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
            <div
              className="flex flex-wrap gap-1.5"
              aria-label={t('settings.page.addServer.presetUrls')}
            >
              {OPENAI_COMPATIBLE_BASE_URLS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => setBaseUrl(preset.url)}
                  className={cn(
                    'rounded-md border px-2 py-1 text-[13px] transition-colors',
                    baseUrl === preset.url
                      ? 'border-n-ink bg-n-gray-bg font-medium text-n-ink'
                      : 'border-n-line text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {!available && (
            <p className="text-[13px] text-amber-600 dark:text-amber-400">
              {t('settings.serverConfig.serverOnlyPolicy')}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t('settings.cancelEdit')}
            </Button>
            <Button
              size="sm"
              onClick={() => void handleAdd()}
              disabled={!canSubmit || saving}
              className="gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('settings.addProviderButton')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
