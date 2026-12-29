'use client';

/**
 * The clear-cache danger zone, split out of the old GeneralSettings so
 * the Appearance page can keep it in Advanced → Data. Behaviour is
 * unchanged: typed confirmation, then the same clear order, then reload.
 */
import { useState, useCallback } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { clearLocalCache, clearDeviceLocalStorage } from '@/lib/device-storage/clear-local-cache';
import { useSettingsStore } from '@/lib/store/settings';
import { useUserProfileStore } from '@/lib/store/user-profile';
import { useI18n } from '@/lib/hooks/use-i18n';
import { createLogger } from '@/lib/logger';
import { runClearCache } from '@/components/settings/clear-cache-workflow';

const log = createLogger('ClearCacheSection');

interface PersistApi {
  getOptions: () => {
    name?: string;
    storage?: { removeItem: (name: string) => unknown };
  };
}

async function clearPersistedStore(persistApi: PersistApi, fallbackName: string): Promise<void> {
  const { storage, name } = persistApi.getOptions();
  await storage?.removeItem(name ?? fallbackName);
}

export function ClearCacheSection() {
  const { t } = useI18n();
  const [showClearDialog, setShowClearDialog] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [clearing, setClearing] = useState(false);

  const confirmPhrase = t('settings.clearCacheConfirmPhrase');
  const isConfirmValid = confirmInput === confirmPhrase;

  const handleClearCache = useCallback(async () => {
    if (!isConfirmValid) return;
    setClearing(true);
    try {
      await runClearCache({
        clearLocalCache,
        clearLocalStorage: () => clearDeviceLocalStorage(),
        clearSessionStorage: () => sessionStorage.clear(),
        clearPersistedStores: async () => {
          await Promise.all([
            clearPersistedStore(useSettingsStore.persist, 'settings-storage'),
            clearPersistedStore(useUserProfileStore.persist, 'user-profile-storage'),
          ]);
        },
      });
      toast.success(t('settings.clearCacheSuccess'));
      window.location.reload();
    } catch (error) {
      log.error('Failed to clear cache:', error);
      toast.error(t('settings.clearCacheFailed'));
      setClearing(false);
    }
  }, [isConfirmValid, t]);

  const clearCacheItems =
    t('settings.clearCacheConfirmItems').split('、').length > 1
      ? t('settings.clearCacheConfirmItems').split('、')
      : t('settings.clearCacheConfirmItems').split(', ');

  return (
    <>
      <div className="relative overflow-hidden rounded-lg border border-destructive/30 bg-destructive/[0.03] dark:bg-destructive/[0.06]">
        <div className="relative p-4">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-destructive/10 text-destructive">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-semibold text-destructive">{t('settings.dangerZone')}</h3>
          </div>
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t('settings.clearCache')}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                {t('settings.clearCacheDescription')}
              </p>
            </div>
            <Button
              variant="destructive"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setConfirmInput('');
                setShowClearDialog(true);
              }}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              {t('settings.clearCache')}
            </Button>
          </div>
        </div>
      </div>

      <AlertDialog
        open={showClearDialog}
        onOpenChange={(open) => {
          if (!clearing) {
            setShowClearDialog(open);
            if (!open) setConfirmInput('');
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              {t('settings.clearCacheConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>{t('settings.clearCacheConfirmDescription')}</p>
                <ul className="ml-1 space-y-1.5">
                  {clearCacheItems.map((item, i) => (
                    <li key={i} className="flex items-center gap-2 text-sm">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive/60" />
                      {item.trim()}
                    </li>
                  ))}
                </ul>
                <div className="pt-1">
                  <Label className="text-xs font-medium text-foreground">
                    {t('settings.clearCacheConfirmInput')}
                  </Label>
                  <Input
                    className="mt-1.5 h-9 text-sm"
                    placeholder={confirmPhrase}
                    value={confirmInput}
                    onChange={(e) => setConfirmInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && isConfirmValid) void handleClearCache();
                    }}
                    autoFocus
                  />
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>{t('common.cancel')}</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!isConfirmValid || clearing}
              onClick={() => void handleClearCache()}
            >
              {clearing ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-1.5 h-4 w-4" />
              )}
              {t('settings.clearCacheButton')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
