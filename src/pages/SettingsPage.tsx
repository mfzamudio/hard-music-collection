import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Cloud,
  Coins,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  Info,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  AlertCircle,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme } from '../theme';
import { useCurrency } from '../currency';
import { APP_VERSION } from '../appMeta';
import type { CollectionItem, SyncStatus } from '../types/collection';
import {
  clearAllLocalItems,
  getLastManualBackupAt,
  getLastSyncedAt,
  relabelExistingPurchaseCurrencies,
} from '../db/repository';
import {
  QUICK_CURRENCIES,
  SUPPORTED_CURRENCIES,
  getExchangeRate,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../services/currency';
import {
  disconnectGoogleDrive,
  getGoogleClientId,
  isDriveLinked,
  setGoogleClientId,
} from '../services/googleDriveSync';
import {
  DEFAULT_GEMINI_MODEL,
  getGeminiApiKey,
  getGeminiModelId,
  setGeminiApiKey,
  setGeminiModelId,
  testGeminiConnection,
} from '../services/geminiVision';
import {
  DEFAULT_DISCOGS_API_BASE,
  getDiscogsApiBaseUrl,
  getDiscogsToken,
  setDiscogsApiBaseUrl,
  setDiscogsToken,
  testDiscogsConnection,
} from '../services/discogsPricing';
import {
  exportCollectionCsv,
  exportCollectionJson,
  importCollectionFromText,
} from '../services/backupExport';
import { isHapticsEnabled, setHapticsEnabled } from '../components/scanner/BarcodeScanner';

interface SettingsPageProps {
  items?: CollectionItem[];
  syncStatus: SyncStatus;
  syncError: string | null;
  onDriveSync: (interactive: boolean) => Promise<void>;
  onDriveDisconnect: () => void;
  onDataMutated: () => void;
  onToast: (message: string) => void;
  onOpenHelp?: () => void;
  onOpenAbout?: () => void;
}

export function SettingsPage({
  items = [],
  syncStatus,
  syncError,
  onDriveSync,
  onDriveDisconnect,
  onDataMutated,
  onToast,
  onOpenHelp,
  onOpenAbout,
}: SettingsPageProps) {
  const { lang, setLang, t } = useI18n();
  const { themeMode, setThemeMode } = useTheme();
  const { currency, setCurrency, fxRates, fxLoading, refreshFxRates } = useCurrency();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [relabelingCurrency, setRelabelingCurrency] = useState(false);

  const mismatchedCurrencyCount = useMemo(
    () =>
      items.filter(
        (i) => !i.deletedAt && normalizeCurrencyCode(i.currency, 'USD') !== currency,
      ).length,
    [items, currency],
  );

  const usdToPreferredRate = useMemo(
    () => getExchangeRate('USD', currency, fxRates),
    [currency, fxRates],
  );

  const handleRelabelExistingCurrencies = async () => {
    if (relabelingCurrency || mismatchedCurrencyCount === 0) return;
    setRelabelingCurrency(true);
    try {
      const updated = await relabelExistingPurchaseCurrencies(currency);
      if (updated > 0) {
        onDataMutated();
        onToast(`${t('settings.currencyRelabelDone')}: ${updated} → ${currency}`);
      }
    } finally {
      setRelabelingCurrency(false);
    }
  };

  const [driveClientId, setDriveClientIdState] = useState(getGoogleClientId);
  const [driveLinked, setDriveLinked] = useState(isDriveLinked);
  const [showDriveClientId, setShowDriveClientId] = useState(false);
  const [geminiKey, setGeminiKeyState] = useState(getGeminiApiKey);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiModel, setGeminiModelState] = useState(getGeminiModelId);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiFeedback, setGeminiFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [discogsToken, setDiscogsTokenState] = useState(getDiscogsToken);
  const [showDiscogsToken, setShowDiscogsToken] = useState(false);
  const [discogsBaseUrl, setDiscogsBaseUrlState] = useState(getDiscogsApiBaseUrl);
  const [testingDiscogs, setTestingDiscogs] = useState(false);
  const [discogsFeedback, setDiscogsFeedback] = useState<{
    ok: boolean;
    warn?: boolean;
    msg: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [haptics, setHaptics] = useState(isHapticsEnabled);
  const [lastBackup, setLastBackup] = useState<string | null>(getLastManualBackupAt);

  const lastSynced = getLastSyncedAt();

  const handleSaveDriveClientId = (val: string) => {
    setDriveClientIdState(val);
    setGoogleClientId(val);
  };

  const handleConnectDrive = async () => {
    setGoogleClientId(driveClientId);
    await onDriveSync(true);
    setDriveLinked(isDriveLinked());
  };

  const handleDisconnectDrive = () => {
    disconnectGoogleDrive();
    setDriveLinked(false);
    onDriveDisconnect();
  };

  const handleSaveGemini = () => {
    setGeminiApiKey(geminiKey);
    setGeminiModelId(geminiModel || DEFAULT_GEMINI_MODEL);
    setGeminiFeedback({ ok: true, msg: t('settings.geminiSaved') });
  };

  const handleTestGemini = async () => {
    if (!geminiKey.trim()) return;
    setTestingGemini(true);
    setGeminiFeedback(null);
    try {
      await testGeminiConnection(geminiKey, geminiModel || DEFAULT_GEMINI_MODEL);
      setGeminiApiKey(geminiKey);
      setGeminiModelId(geminiModel || DEFAULT_GEMINI_MODEL);
      setGeminiFeedback({ ok: true, msg: t('settings.geminiTestOk') });
    } catch (err) {
      setGeminiFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Connection failed',
      });
    } finally {
      setTestingGemini(false);
    }
  };

  const handleClearGemini = () => {
    setGeminiKeyState('');
    setGeminiApiKey('');
    setGeminiFeedback(null);
  };

  const handleSaveDiscogs = () => {
    setDiscogsToken(discogsToken);
    setDiscogsApiBaseUrl(discogsBaseUrl || DEFAULT_DISCOGS_API_BASE);
    setDiscogsFeedback({ ok: true, msg: t('settings.discogsSaved') });
  };

  const handleTestDiscogs = async () => {
    if (!discogsToken.trim()) return;
    setTestingDiscogs(true);
    setDiscogsFeedback(null);
    try {
      const res = await testDiscogsConnection(
        discogsToken,
        discogsBaseUrl || DEFAULT_DISCOGS_API_BASE,
      );
      setDiscogsToken(discogsToken);
      setDiscogsApiBaseUrl(discogsBaseUrl || DEFAULT_DISCOGS_API_BASE);
      if (res.priceSuggestionsEnabled) {
        setDiscogsFeedback({
          ok: true,
          msg: res.sellerCurrency
            ? `${t('settings.discogsTestOk')} (${res.sellerCurrency})`
            : t('settings.discogsTestOk'),
        });
      } else {
        setDiscogsFeedback({
          ok: true,
          warn: true,
          msg: t('settings.discogsTestLowestOnly'),
        });
      }
    } catch (err) {
      setDiscogsFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Connection failed',
      });
    } finally {
      setTestingDiscogs(false);
    }
  };

  const handleClearDiscogs = () => {
    setDiscogsTokenState('');
    setDiscogsToken('');
    setDiscogsBaseUrlState(DEFAULT_DISCOGS_API_BASE);
    setDiscogsApiBaseUrl(DEFAULT_DISCOGS_API_BASE);
    setDiscogsFeedback(null);
  };

  const handleExportJson = async () => {
    await exportCollectionJson();
    setLastBackup(getLastManualBackupAt());
  };

  const handleExportCsv = async () => {
    await exportCollectionCsv();
    setLastBackup(getLastManualBackupAt());
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFeedback(null);

    try {
      const content = await file.text();
      const count = await importCollectionFromText(file.name, content, importMode);
      setImportFeedback(`${t('settings.importSuccess')}: ${count}`);
      onDataMutated();
      onToast(`${t('settings.importSuccess')} (${count})`);
    } catch (err) {
      setImportFeedback(err instanceof Error ? err.message : 'Import failed');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearLocal = async () => {
    if (!window.confirm(t('settings.confirmClearLocal'))) return;
    await clearAllLocalItems();
    onDataMutated();
    onToast(t('form.deletedToast'));
  };

  const formatTimestamp = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString() : t('sync.never');

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-zinc-100">{t('settings.title')}</h2>
        {onOpenHelp && (
          <button
            type="button"
            onClick={onOpenHelp}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20 active:scale-95"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            {t('nav.help')}
          </button>
        )}
      </div>

      {/* Language Switch */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <Globe className="h-4 w-4 text-amber-400" />
          <span>{t('settings.languageTitle')}</span>
        </div>
        <p className="text-xs text-zinc-400">{t('settings.languageDesc')}</p>
        <div className="grid grid-cols-3 gap-2">
          {(['en', 'es', 'fr'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              className={`rounded-xl border py-2 text-xs font-bold transition ${
                lang === code
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {code === 'en' ? 'English (EN)' : code === 'es' ? 'Español (ES)' : 'Français (FR)'}
            </button>
          ))}
        </div>
      </section>

      {/* Appearance / Theme Mode */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <Palette className="h-4 w-4 text-amber-400" />
          <span>{t('theme.settingsTitle')}</span>
        </div>
        <p className="text-xs text-zinc-400">{t('theme.settingsDesc')}</p>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { mode: 'dark', label: t('theme.dark'), icon: <Moon className="h-3.5 w-3.5" /> },
              { mode: 'light', label: t('theme.light'), icon: <Sun className="h-3.5 w-3.5" /> },
              { mode: 'system', label: t('theme.system'), icon: <Monitor className="h-3.5 w-3.5" /> },
            ] as const
          ).map((opt) => (
            <button
              key={opt.mode}
              type="button"
              onClick={() => setThemeMode(opt.mode)}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition ${
                themeMode === opt.mode
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Currency / Multi-Currency */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Coins className="h-4 w-4 text-emerald-400" />
            <span>{t('settings.currencyTitle')}</span>
          </div>
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
            {currency}
          </span>
        </div>
        <p className="text-xs text-zinc-400">{t('settings.currencyDesc')}</p>

        <div className="grid grid-cols-5 gap-1.5">
          {QUICK_CURRENCIES.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setCurrency(code)}
              className={`rounded-xl border py-2 text-xs font-bold transition ${
                currency === code
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {code}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label={t('settings.currencyLabel')}
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
            {SUPPORTED_CURRENCIES.map((meta) => (
              <option key={meta.code} value={meta.code}>
                {meta.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={fxLoading}
            onClick={() => void refreshFxRates(true)}
            title={t('settings.currencyRefreshFx')}
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${fxLoading ? 'animate-spin' : ''}`} />
            FX
          </button>
        </div>

        {currency !== 'USD' && usdToPreferredRate !== null && fxRates && (
          <p className="text-[11px] font-mono text-zinc-400">
            1 USD = {usdToPreferredRate} {currency} · ECB ({fxRates.date})
          </p>
        )}

        {mismatchedCurrencyCount > 0 && (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3 space-y-2">
            <p className="text-[11px] text-amber-200">{t('settings.currencyRelabelHint')}</p>
            <button
              type="button"
              disabled={relabelingCurrency}
              onClick={() => void handleRelabelExistingCurrencies()}
              className="w-full rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {t('settings.currencyRelabelBtn')} ({mismatchedCurrencyCount} → {currency})
            </button>
          </div>
        )}
      </section>

      {/* Google Drive Cloud Sync */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Cloud className="h-4 w-4 text-sky-400" />
            <span>{t('settings.driveTitle')}</span>
          </div>
          <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
            {t(`sync.${syncStatus === 'reconnect_needed' ? 'reconnect' : syncStatus === 'not_connected' ? 'notConnected' : syncStatus}`)}
          </span>
        </div>

        <p className="text-xs text-zinc-400">{t('settings.driveDesc')}</p>

        <div>
          <label className="mb-1 block text-xs text-zinc-300">{t('settings.driveClientId')}</label>
          <div className="relative">
            <input
              type={showDriveClientId ? 'text' : 'password'}
              value={driveClientId}
              onChange={(e) => handleSaveDriveClientId(e.target.value)}
              placeholder={t('settings.driveClientIdPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-3 pr-10 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowDriveClientId((v) => !v)}
              aria-label={`${showDriveClientId ? t('settings.hideSecret') : t('settings.showSecret')}: ${t('settings.driveClientId')}`}
              aria-pressed={showDriveClientId}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition hover:text-zinc-100"
            >
              {showDriveClientId ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">{t('settings.driveClientIdHint')}</p>
        </div>

        <p className="text-[11px] text-zinc-400">
          {t('sync.lastSynced')}: <strong className="text-zinc-200">{formatTimestamp(lastSynced)}</strong>
        </p>

        {syncError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{syncError}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!driveClientId.trim() || syncStatus === 'syncing'}
            onClick={handleConnectDrive}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {syncStatus === 'syncing' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {driveLinked ? t('sync.syncNow') : t('sync.connect')}
          </button>

          {driveLinked && (
            <button
              type="button"
              onClick={handleDisconnectDrive}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
            >
              {t('sync.disconnect')}
            </button>
          )}
        </div>

        <p className="text-[11px] text-zinc-500">{t('settings.driveTokenNote')}</p>
      </section>

      {/* Gemini AI Cover Scanner */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <KeyRound className="h-4 w-4 text-amber-400" />
          <span>{t('settings.geminiTitle')}</span>
        </div>
        <p className="text-xs text-zinc-400">{t('settings.geminiDesc')}</p>

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-xs text-zinc-300">{t('settings.geminiKey')}</label>
            <div className="relative">
              <input
                type={showGeminiKey ? 'text' : 'password'}
                value={geminiKey}
                onChange={(e) => setGeminiKeyState(e.target.value)}
                placeholder={t('settings.geminiKeyPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-3 pr-10 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowGeminiKey((v) => !v)}
                aria-label={`${showGeminiKey ? t('settings.hideSecret') : t('settings.showSecret')}: ${t('settings.geminiKey')}`}
                aria-pressed={showGeminiKey}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition hover:text-zinc-100"
              >
                {showGeminiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-300">{t('settings.geminiModel')}</label>
            <input
              type="text"
              value={geminiModel}
              onChange={(e) => setGeminiModelState(e.target.value)}
              placeholder={DEFAULT_GEMINI_MODEL}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:border-amber-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-zinc-500">{t('settings.geminiModelHint')}</p>
          </div>
        </div>

        {geminiFeedback && (
          <div
            className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
              geminiFeedback.ok
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {geminiFeedback.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{geminiFeedback.msg}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSaveGemini}
            className="flex-1 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
          >
            {t('settings.geminiSave')}
          </button>
          <button
            type="button"
            disabled={!geminiKey.trim() || testingGemini}
            onClick={handleTestGemini}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            {testingGemini && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('settings.geminiTest')}
          </button>
          {geminiKey && (
            <button
              type="button"
              onClick={handleClearGemini}
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300"
            >
              {t('settings.geminiClear')}
            </button>
          )}
        </div>
      </section>

      {/* Discogs API Reference Pricing (BYOK) */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <DollarSign className="h-4 w-4 text-sky-400" />
            <span>{t('settings.discogsTitle')}</span>
          </div>
          <a
            href="https://www.discogs.com/settings/developers"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300"
          >
            {t('settings.discogsGetToken')}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        <p className="text-xs text-zinc-400">{t('settings.discogsDesc')}</p>

        <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 px-3 py-2 text-[11px] text-sky-200/90 space-y-1">
          <p>{t('settings.discogsSellerTip')}</p>
          <a
            href="https://www.discogs.com/settings/seller"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-sky-300 underline"
          >
            {t('settings.discogsSellerLink')}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-xs text-zinc-300">{t('settings.discogsToken')}</label>
            <div className="relative">
              <input
                type={showDiscogsToken ? 'text' : 'password'}
                value={discogsToken}
                onChange={(e) => setDiscogsTokenState(e.target.value)}
                placeholder={t('settings.discogsTokenPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pl-3 pr-10 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowDiscogsToken((v) => !v)}
                aria-label={`${showDiscogsToken ? t('settings.hideSecret') : t('settings.showSecret')}: ${t('settings.discogsToken')}`}
                aria-pressed={showDiscogsToken}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-zinc-400 transition hover:text-zinc-100"
              >
                {showDiscogsToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-300">{t('settings.discogsBaseUrl')}</label>
            <input
              type="url"
              value={discogsBaseUrl}
              onChange={(e) => setDiscogsBaseUrlState(e.target.value)}
              placeholder={DEFAULT_DISCOGS_API_BASE}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:border-sky-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-zinc-500">{t('settings.discogsBaseUrlHint')}</p>
          </div>
        </div>

        {discogsFeedback && (
          <div
            className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
              discogsFeedback.warn
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : discogsFeedback.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {discogsFeedback.warn ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            ) : discogsFeedback.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{discogsFeedback.msg}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSaveDiscogs}
            className="flex-1 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-400"
          >
            {t('settings.discogsSave')}
          </button>
          <button
            type="button"
            disabled={!discogsToken.trim() || testingDiscogs}
            onClick={handleTestDiscogs}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            {testingDiscogs && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('settings.discogsTest')}
          </button>
          {discogsToken && (
            <button
              type="button"
              onClick={handleClearDiscogs}
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300"
            >
              {t('settings.discogsClear')}
            </button>
          )}
        </div>
      </section>

      {/* Manual Backup & Restore */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <Download className="h-4 w-4 text-emerald-400" />
          <span>{t('settings.backupTitle')}</span>
        </div>
        <p className="text-xs text-zinc-400">{t('settings.backupDesc')}</p>
        <p className="text-[11px] text-zinc-400">
          {t('settings.lastManualBackup')}: <strong className="text-zinc-200">{formatTimestamp(lastBackup)}</strong>
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            <Download className="h-3.5 w-3.5" />
            {t('settings.exportJson')}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            {t('settings.exportCsv')}
          </button>
        </div>

        <div className="space-y-2 border-t border-zinc-800 pt-3">
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setImportMode('merge')}
              className={`rounded-xl border px-2.5 py-2 font-medium ${
                importMode === 'merge'
                  ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400'
              }`}
            >
              {t('settings.importModeMerge')}
            </button>
            <button
              type="button"
              onClick={() => setImportMode('replace')}
              className={`rounded-xl border px-2.5 py-2 font-medium ${
                importMode === 'replace'
                  ? 'border-rose-500 bg-rose-500/15 text-rose-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400'
              }`}
            >
              {t('settings.importModeReplace')}
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.csv,application/json,text/csv"
            onChange={handleImportFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            {t('settings.importFile')}
          </button>

          {importFeedback && (
            <p className="text-xs text-emerald-300">{importFeedback}</p>
          )}
        </div>
      </section>

      {/* Scanner Haptics */}
      <section className="flex items-center justify-between rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4">
        <div className="flex items-center gap-2.5">
          <Vibrate className="h-4 w-4 text-zinc-400" />
          <div>
            <p className="text-sm font-bold text-zinc-100">{t('settings.hapticsTitle')}</p>
            <p className="text-xs text-zinc-400">{t('settings.hapticsDesc')}</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={haptics}
          onClick={() => {
            const next = !haptics;
            setHaptics(next);
            setHapticsEnabled(next);
          }}
          className={`relative h-6 w-11 rounded-full transition ${
            haptics ? 'bg-amber-500' : 'bg-zinc-700'
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-zinc-950 transition ${
              haptics ? 'left-[22px]' : 'left-0.5'
            }`}
          />
        </button>
      </section>

      {/* About & Feedback Link */}
      {onOpenAbout && (
        <button
          type="button"
          onClick={onOpenAbout}
          className="flex w-full items-center justify-between rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 text-left transition hover:border-amber-500/50 active:scale-[0.99]"
        >
          <div className="flex items-center gap-2.5">
            <Info className="h-4 w-4 text-amber-400" />
            <div>
              <p className="text-sm font-bold text-zinc-100">{t('nav.about')}</p>
              <p className="text-xs text-zinc-400">
                v{APP_VERSION} · {t('about.settingsHint')}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-zinc-500" />
        </button>
      )}

      {/* Danger Zone */}
      <section className="rounded-3xl border border-rose-500/25 bg-rose-500/5 p-4 space-y-2.5">
        <p className="text-xs font-bold uppercase tracking-wider text-rose-400">
          {t('settings.dangerTitle')}
        </p>
        <button
          type="button"
          onClick={handleClearLocal}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
        >
          <Trash2 className="h-4 w-4" />
          {t('settings.clearLocal')}
        </button>
      </section>
    </div>
  );
}
