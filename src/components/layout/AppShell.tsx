import React from 'react';
import {
  BarChart3,
  Cloud,
  CloudOff,
  Disc3,
  Library,
  PlusCircle,
  RefreshCw,
  ScanBarcode,
  Settings,
  WifiOff,
  AlertCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n';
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
  const { lang, toggleLang, t } = useI18n();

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
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition active:scale-95 ${c.className}`}
      >
        {c.icon}
        <span className="max-w-[115px] truncate">{c.label}</span>
      </button>
    );
  };

  const navItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
    { id: 'collection', label: t('nav.collection'), icon: <Library className="w-5 h-5" /> },
    { id: 'scan', label: t('nav.scan'), icon: <ScanBarcode className="w-5 h-5" /> },
    { id: 'add', label: t('nav.add'), icon: <PlusCircle className="w-5 h-5" /> },
    { id: 'stats', label: t('nav.stats'), icon: <BarChart3 className="w-5 h-5" /> },
    { id: 'settings', label: t('nav.settings'), icon: <Settings className="w-5 h-5" /> },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-zinc-950 text-zinc-100">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/95 backdrop-blur-md safe-top">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <button
            type="button"
            onClick={() => onSelectTab('collection')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
              <Disc3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-zinc-100 leading-tight">
                {t('app.title')}
              </h1>
              <p className="text-[11px] text-zinc-400 leading-tight">{t('app.subtitle')}</p>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {renderSyncPill()}
            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle language"
              className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs font-semibold tracking-wide text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300 active:scale-95"
            >
              {lang.toUpperCase()}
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

      {/* Main Scrollable Content */}
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-4">
        {children}
      </main>

      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full border border-emerald-500/40 bg-zinc-900/95 px-4 py-2 text-sm font-medium text-emerald-300 shadow-lg shadow-black/60 backdrop-blur-md">
          {toastMessage}
        </div>
      )}

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur-md safe-bottom">
        <div className="mx-auto grid max-w-2xl grid-cols-5 px-1.5 pt-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            const isScan = item.id === 'scan';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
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
