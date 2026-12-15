import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  fetchLatestFxRates,
  formatMoney,
  getCachedFxRates,
  getPreferredCurrency,
  isFxCacheFresh,
  setPreferredCurrency,
  type CurrencyCode,
  type FxRatesSnapshot,
} from '../services/currency';

interface CurrencyContextValue {
  currency: CurrencyCode;
  setCurrency: (code: CurrencyCode) => void;
  fxRates: FxRatesSnapshot | null;
  fxLoading: boolean;
  refreshFxRates: (force?: boolean) => Promise<FxRatesSnapshot | null>;
  formatPrice: (
    amount: number,
    overrideCurrency?: string | null,
    options?: { compact?: boolean; signed?: boolean; wholeOnly?: boolean },
  ) => string;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, setCurrencyState] = useState<CurrencyCode>(getPreferredCurrency);
  const [fxRates, setFxRates] = useState<FxRatesSnapshot | null>(getCachedFxRates);
  const [fxLoading, setFxLoading] = useState(false);

  const refreshFxRates = useCallback(async (force = false) => {
    setFxLoading(true);
    try {
      const next = await fetchLatestFxRates(force);
      if (next) setFxRates(next);
      return next;
    } finally {
      setFxLoading(false);
    }
  }, []);

  useEffect(() => {
    // Load/refresh daily ECB exchange rates silently in background only when cache is absent/stale
    if (!isFxCacheFresh(getCachedFxRates())) {
      void refreshFxRates(false);
    }
  }, [refreshFxRates]);

  const setCurrency = useCallback((code: CurrencyCode) => {
    setCurrencyState(code);
    setPreferredCurrency(code);
  }, []);

  const formatPrice = useCallback(
    (
      amount: number,
      overrideCurrency?: string | null,
      options?: { compact?: boolean; signed?: boolean; wholeOnly?: boolean },
    ) => formatMoney(amount, overrideCurrency || currency, options),
    [currency],
  );

  const value = useMemo<CurrencyContextValue>(
    () => ({
      currency,
      setCurrency,
      fxRates,
      fxLoading,
      refreshFxRates,
      formatPrice,
    }),
    [currency, setCurrency, fxRates, fxLoading, refreshFxRates, formatPrice],
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

/**
 * Reads preferred currency & cached FX rates.
 * Safely falls back to localStorage helpers when a component is rendered standalone in unit tests.
 */
export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (ctx) return ctx;

  const fallbackCurrency = getPreferredCurrency();
  const fallbackRates = getCachedFxRates();
  return {
    currency: fallbackCurrency,
    setCurrency: setPreferredCurrency,
    fxRates: fallbackRates,
    fxLoading: false,
    refreshFxRates: fetchLatestFxRates,
    formatPrice: (amount, overrideCurrency, options) =>
      formatMoney(amount, overrideCurrency || fallbackCurrency, options),
  };
}
