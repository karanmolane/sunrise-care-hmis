import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  clearOfflineOutbox,
  listOfflineMetadata,
  listOfflineOperations,
  removeOfflineOperation,
  type OutboxMetadata,
} from '../offline/outbox';
import { api } from '../services/api';

interface OfflineContextValue {
  isOnline: boolean;
  simulatedOffline: boolean;
  setSimulatedOffline: (val: boolean) => void;
  pendingCount: number;
  pendingItems: OutboxMetadata[];
  syncing: boolean;
  lastSyncMessage: string;
  syncNow: () => Promise<void>;
  refreshCount: () => Promise<void>;
  clearOutbox: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [pendingItems, setPendingItems] = useState<OutboxMetadata[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState('');

  const isOnline = browserOnline && !simulatedOffline;
  const pendingCount = pendingItems.length;

  const refreshCount = useCallback(async () => {
    const meta = await listOfflineMetadata();
    setPendingItems(meta);
  }, []);

  const clearOutbox = useCallback(async () => {
    await clearOfflineOutbox();
    setPendingItems([]);
    setLastSyncMessage('');
  }, []);

  const syncNow = useCallback(async () => {
    if (!browserOnline || simulatedOffline) return;
    const items = await listOfflineOperations();
    if (items.length === 0) {
      await refreshCount();
      return;
    }

    setSyncing(true);
    let synced = 0;
    try {
      for (const item of items) {
        if (item.type === 'REGISTER_PATIENT') {
          await api.registerPatient(
            item.payload as Parameters<typeof api.registerPatient>[0],
            item.operationId
          );
          await removeOfflineOperation(item.operationId);
          synced++;
        } else if (item.type === 'CREATE_INVOICE') {
          await api.createInvoicesForVisit(
            item.payload as Parameters<typeof api.createInvoicesForVisit>[0],
            item.operationId
          );
          await removeOfflineOperation(item.operationId);
          synced++;
        }
      }
      if (synced > 0) {
        setLastSyncMessage(`Synced ${synced} queued offline change(s) idempotently.`);
      }
    } catch {
      // Leave unsynced items in encrypted IndexedDB outbox for retry when authenticated/online
    } finally {
      setSyncing(false);
      await refreshCount();
    }
  }, [browserOnline, simulatedOffline, refreshCount]);

  useEffect(() => {
    refreshCount();
    const onOnline = () => {
      setBrowserOnline(true);
    };
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const timer = window.setInterval(refreshCount, 4000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(timer);
    };
  }, [refreshCount]);

  useEffect(() => {
    if (isOnline && pendingCount > 0) {
      syncNow();
    }
  }, [isOnline, pendingCount, syncNow]);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        simulatedOffline,
        setSimulatedOffline,
        pendingCount,
        pendingItems,
        syncing,
        lastSyncMessage,
        syncNow,
        refreshCount,
        clearOutbox,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOfflineSync() {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error('useOfflineSync must be used inside OfflineProvider');
  return ctx;
}
