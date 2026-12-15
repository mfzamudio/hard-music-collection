import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Cloud,
  CloudOff,
  Disc3,
  HelpCircle,
  Info,
  Library,
  Menu,
  Monitor,
  Moon,
  PlusCircle,
  RefreshCw,
  ScanBarcode,
  Settings,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { useTheme, type ThemeMode } from '../../theme';
import { APP_VERSION } from '../../appMeta';
import type { AppTab, SyncStatus } from '../../types/collection';

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  syncStatus: SyncStatus;
  onSyncTap: () => void;
  isOnline: boolean;
  toastMessage: string | null;
  children: React.ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  syncStatus,
  onSyncTap,
  isOnline,
  toastMessage,
  children,
}: AppShellProps) {
  const { lang, setLang, toggleLang, t } = useI18n();
  const { themeMode, setThemeMode, cycleTheme } = useTheme();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close drawer on Escape key
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const handleNavigate = (tab: AppTab) => {
    onSelectTab(tab);
    setDrawerOpen(false);
  };

  const renderThemeIcon = (mode: ThemeMode, className = 'h-3.5 w-3.5') => {
    if (mode === 'light') return <Sun className={className} />;
    if (mode === 'system') return <Monitor className={className} />;
    return <Moon className={className} />;
  };

  const themeLabel =
    themeMode === 'light'
      ? t('theme.light')
      : themeMode === 'system'
        ? t('theme.system')
        : t('theme.dark');

  const renderSyncPill = () => {
    const config: Record<
      SyncStatus,
      { label: string; className: string; icon: React.ReactNode; clickable: boolean }
    > = {
      synced: {
        label: t('sync.synced'),
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        icon: <Cloud className="w-3.5 h-3.5" />,
        clickable: true,
      },
      syncing: {
        label: t('sync.syncing'),
        className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" />,
        clickable: false,
      },
      pending: {
        label: t('sync.pending'),
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        icon: <RefreshCw className="w-3.5 h-3.5" />,
        clickable: true,
      },
      reconnect_needed: {
        label: t('sync.reconnect'),
        className: 'bg-amber-500/20 text-amber-200 border-amber-400/50 animate-pulse',
        icon: <Cloud className="w-3.5 h-3.5" />,
        clickable: true,
      },
      offline: {
        label: t('sync.offline'),
        className: 'bg-zinc-800 text-zinc-400 border-zinc-700',
        icon: <CloudOff className="w-3.5 h-3.5" />,
        clickable: false,
      },
      not_connected: {
        label: t('sync.notConnected'),
        className: 'bg-zinc-800/80 text-zinc-400 border-zinc-700/80',
        icon: <CloudOff className="w-3.5 h-3.5" />,
        clickable: true,
      },
      error: {
        label: t('sync.error'),
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
        icon: <AlertCircle className="w-3.5 h-3.5" />,
        clickable: true,
      },
    };

    const c = config[syncStatus];
    return (
      <button
        type="button"
        onClick={c.clickable ? onSyncTap : undefined}
        disabled={!c.clickable}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition active:scale-95 ${c.className}`}
      >
        {c.icon}
        <span className="max-w-[82px] sm:max-w-[115px] truncate">{c.label}</span>
      </button>
    );
  };

  const bottomNavItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
    { id: 'collection', label: t('nav.collection'), icon: <Library className="w-5 h-5" /> },
    { id: 'scan', label: t('nav.scan'), icon: <ScanBarcode className="w-5 h-5" /> },
    { id: 'add', label: t('nav.add'), icon: <PlusCircle className="w-5 h-5" /> },
    { id: 'stats', label: t('nav.stats'), icon: <BarChart3 className="w-5 h-5" /> },
    { id: 'settings', label: t('nav.settings'), icon: <Settings className="w-5 h-5" /> },
  ];

  const drawerNavItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
    ...bottomNavItems,
    { id: 'help', label: t('nav.help'), icon: <HelpCircle className="w-5 h-5" /> },
    { id: 'about', label: t('nav.about'), icon: <Info className="w-5 h-5" /> },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-zinc-950 text-zinc-100">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/95 backdrop-blur-md safe-top">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            {/* Standard Top-Left Hamburger Menu Button */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t('nav.openMenu')}
              aria-expanded={drawerOpen}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300 active:scale-95"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('collection')}
              className="flex items-center gap-2 text-left min-w-0"
            >
              <div className="hidden xs:flex sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
                <Disc3 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold tracking-tight text-zinc-100 leading-tight">
                  {t('app.title')}
                </h1>
                <p className="truncate text-[10px] text-zinc-400 leading-tight">
                  {t('app.subtitle')}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {renderSyncPill()}

            {/* Theme Mode Switcher (Dark / Daily Light / System) next to Language */}
            <button
              type="button"
              onClick={cycleTheme}
              title={`${t('theme.title')}: ${themeLabel}`}
              aria-label={`${t('theme.toggleAria')}: ${themeLabel}`}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-700/80 bg-zinc-900 text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300 active:scale-95"
            >
              {renderThemeIcon(themeMode)}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle language"
              className="h-7 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2 text-xs font-semibold tracking-wide text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300 active:scale-95"
            >
              {lang.toUpperCase()}
            </button>

            {/* Always-Accessible Help & FAQ Icon */}
            <button
              type="button"
              onClick={() => handleNavigate(activeTab === 'help' ? 'collection' : 'help')}
              title={t('nav.help')}
              aria-label={t('nav.help')}
              aria-pressed={activeTab === 'help'}
              className={`flex h-7 w-7 items-center justify-center rounded-lg border transition active:scale-95 ${
                activeTab === 'help'
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                  : 'border-zinc-700/80 bg-zinc-900 text-zinc-200 hover:border-amber-500/60 hover:text-amber-300'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {!isOnline && (
          <div className="border-t border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-200 flex items-center justify-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>{t('app.offlineBanner')}</span>
          </div>
        )}
      </header>

      {/* Top-Left Slide-Over Navigation Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label={t('nav.menuTitle')}
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col border-r border-zinc-800 bg-zinc-950 shadow-2xl safe-top safe-bottom">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/90 px-4 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
                  <Disc3 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-zinc-100">{t('app.title')}</p>
                  <p className="text-[11px] font-mono text-zinc-400">v{APP_VERSION}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label={t('detail.close')}
                className="rounded-full bg-zinc-900 p-1.5 text-zinc-400 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {drawerNavItems.map((item, idx) => {
                const active = activeTab === item.id;
                return (
                  <React.Fragment key={item.id}>
                    {idx === 5 && <div className="my-2 border-t border-zinc-800/80" />}
                    <button
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition active:scale-[0.99] ${
                        active
                          ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                          : 'text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100'
                      }`}
                    >
                      <span className={active ? 'text-amber-400' : 'text-zinc-400'}>
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>

            {/* Drawer Quick Theme & Language Controls */}
            <div className="border-t border-zinc-800/90 p-3.5 space-y-3">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {t('theme.title')}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['dark', 'light', 'system'] as const).map((mode) => {
                    const selected = themeMode === mode;
                    const label =
                      mode === 'dark'
                        ? t('theme.dark')
                        : mode === 'light'
                          ? t('theme.light')
                          : t('theme.system');
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setThemeMode(mode)}
                        className={`flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[11px] font-semibold transition ${
                          selected
                            ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {renderThemeIcon(mode, 'h-3 w-3')}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(['en', 'es', 'fr'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`rounded-xl border py-1.5 text-[11px] font-semibold transition ${
                      lang === code
                        ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {code === 'en' ? 'English' : code === 'es' ? 'Español' : 'Français'}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Scrollable Content */}
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-4">
        {children}
      </main>

      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full border border-emerald-500/40 bg-zinc-900/95 px-4 py-2 text-sm font-medium text-emerald-300 shadow-lg shadow-black/40 backdrop-blur-md">
          {toastMessage}
        </div>
      )}

      {/* Bottom Tab Navigation (Kept intact with 5 core views) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur-md safe-bottom">
        <div className="mx-auto grid max-w-2xl grid-cols-5 px-1.5 pt-1.5">
          {bottomNavItems.map((item) => {
            const active = activeTab === item.id;
            const isScan = item.id === 'scan';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition active:scale-95 ${
                  active
                    ? 'text-amber-400'
                    : isScan
                      ? 'text-zinc-200 hover:text-amber-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <div
                  className={`flex items-center justify-center rounded-full p-1.5 transition ${
                    isScan
                      ? active
                        ? 'bg-amber-500 text-zinc-950 shadow-md shadow-amber-500/30'
                        : 'bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/40'
                      : active
                        ? 'bg-amber-500/15 text-amber-400'
                        : ''
                  }`}
                >
                  {item.icon}
                </div>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
