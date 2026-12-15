import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/database';
import {
  addItem,
  hasPendingSync,
  softDeleteItem,
  updateItem,
} from './db/repository';
import {
  getGoogleClientId,
  hasActiveDriveToken,
  isDriveLinked,
  syncWithGoogleDrive,
} from './services/googleDriveSync';
import { useI18n } from './i18n';
import type { AppTab, CollectionItemDraft, SyncStatus } from './types/collection';
import { AppShell } from './components/layout/AppShell';
import { CollectionPage } from './pages/CollectionPage';
import { ScanPage } from './pages/ScanPage';
import { AddPage } from './pages/AddPage';
import { StatsPage } from './pages/StatsPage';
import { SettingsPage } from './pages/SettingsPage';
import { HelpPage } from './pages/HelpPage';
import { AboutPage } from './pages/AboutPage';

export function App() {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<AppTab>('collection');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    if (!isDriveLinked()) return 'not_connected';
    return hasPendingSync() ? 'pending' : 'reconnect_needed';
  });
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const syncDebounceRef = useRef<number | null>(null);

  // Live reactive query from local IndexedDB (active non-deleted records only)
  const items = useLiveQuery(
    async () => {
      const all = await db.items.toArray();
      return all.filter((i) => !i.deletedAt);
    },
    [],
    [],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const performSync = useCallback(async (interactive: boolean) => {
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }
    if (!getGoogleClientId()) {
      setSyncStatus('not_connected');
      return;
    }

    setSyncStatus('syncing');
    setSyncError(null);

    try {
      await syncWithGoogleDrive(interactive);
      setSyncStatus('synced');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      if (msg === 'OFFLINE') {
        setSyncStatus('offline');
      } else if (msg === 'TOKEN_EXPIRED') {
        setSyncStatus('reconnect_needed');
      } else {
        setSyncStatus('error');
        setSyncError(msg);
      }
    }
  }, []);

  const scheduleBackgroundSync = useCallback(() => {
    if (!isOnline) {
      setSyncStatus('offline');
      return;
    }
    if (!isDriveLinked()) {
      setSyncStatus('not_connected');
      return;
    }
    if (!hasActiveDriveToken()) {
      setSyncStatus('reconnect_needed');
      return;
    }

    setSyncStatus('pending');
    if (syncDebounceRef.current !== null) window.clearTimeout(syncDebounceRef.current);
    syncDebounceRef.current = window.setTimeout(() => {
      void performSync(false);
    }, 1800);
  }, [isOnline, performSync]);

  // Listen for network changes
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (isDriveLinked()) {
        if (hasActiveDriveToken()) {
          void performSync(false);
        } else {
          setSyncStatus('reconnect_needed');
        }
      } else {
        setSyncStatus('not_connected');
      }
    };
    const onOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [performSync]);

  // On initial boot, reflect Drive status cleanly (silent sync if token already in memory)
  useEffect(() => {
    if (!isOnline) {
      setSyncStatus('offline');
    } else if (isDriveLinked()) {
      if (hasActiveDriveToken()) {
        void performSync(false);
      } else {
        setSyncStatus('reconnect_needed');
      }
    }
  }, [isOnline, performSync]);

  const handleHeaderSyncTap = () => {
    if (!getGoogleClientId()) {
      setActiveTab('settings');
      return;
    }
    void performSync(true);
  };

  const handleAddItem = async (draft: CollectionItemDraft) => {
    await addItem(draft);
    showToast(t('form.savedToast'));
    scheduleBackgroundSync();
  };

  const handleUpdateItem = async (id: string, draft: CollectionItemDraft) => {
    await updateItem(id, draft);
    showToast(t('form.updatedToast'));
    scheduleBackgroundSync();
  };

  const handleDeleteItem = async (id: string) => {
    await softDeleteItem(id);
    showToast(t('form.deletedToast'));
    scheduleBackgroundSync();
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      syncStatus={syncStatus}
      onSyncTap={handleHeaderSyncTap}
      isOnline={isOnline}
      toastMessage={toast}
    >
      {activeTab === 'collection' && (
        <CollectionPage
          items={items}
          isOnline={isOnline}
          onNavigate={setActiveTab}
          onUpdateItem={handleUpdateItem}
          onDeleteItem={handleDeleteItem}
          onCoversUpdated={scheduleBackgroundSync}
          onToast={showToast}
        />
      )}

      {activeTab === 'scan' && (
        <ScanPage
          items={items}
          isOnline={isOnline}
          onAddItem={handleAddItem}
          onGoToSettings={() => setActiveTab('settings')}
        />
      )}

      {activeTab === 'add' && (
        <AddPage
          items={items}
          onAddItem={handleAddItem}
        />
      )}

      {activeTab === 'stats' && (
        <StatsPage
          items={items}
          isOnline={isOnline}
          onDataEnriched={scheduleBackgroundSync}
          onToast={showToast}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsPage
          items={items}
          syncStatus={syncStatus}
          syncError={syncError}
          onDriveSync={performSync}
          onDriveDisconnect={() => {
            setSyncStatus('not_connected');
            setSyncError(null);
          }}
          onDataMutated={scheduleBackgroundSync}
          onToast={showToast}
          onOpenHelp={() => setActiveTab('help')}
          onOpenAbout={() => setActiveTab('about')}
        />
      )}

      {activeTab === 'help' && (
        <HelpPage
          onGoToSettings={() => setActiveTab('settings')}
          onOpenAbout={() => setActiveTab('about')}
        />
      )}

      {activeTab === 'about' && <AboutPage />}
    </AppShell>
  );
}

export default App;
