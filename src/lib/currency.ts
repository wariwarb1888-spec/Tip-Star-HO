import { SUPPORTED_CURRENCIES, type ConfigurableCurrencyRecord } from '../types/tipstars';

export interface CurrencyDisplayMeta {
  code: string;
  symbol: string;
  minorUnitsPerMajor: number;
}

export function resolveCurrencyMeta(
  currency: string,
  dynamicList?: ConfigurableCurrencyRecord[]
): CurrencyDisplayMeta {
  const upper = String(currency || 'NGN').trim().toUpperCase();
  const dynamicMatch = dynamicList?.find((c) => c.code === upper);
  if (dynamicMatch) {
    return {
      code: dynamicMatch.code,
      symbol: dynamicMatch.symbol,
      minorUnitsPerMajor: dynamicMatch.minorUnitsPerMajor || 100,
    };
  }
  const builtIn = (SUPPORTED_CURRENCIES as Record<string, (typeof SUPPORTED_CURRENCIES)['USD']>)[upper];
  if (builtIn) {
    return {
      code: builtIn.code,
      symbol: builtIn.symbol,
      minorUnitsPerMajor: builtIn.minorUnitsPerMajor,
    };
  }
  return {
    code: upper,
    symbol: `${upper} `,
    minorUnitsPerMajor: 100,
  };
}

export function formatMinorCurrency(
  minor: number,
  currency: string,
  dynamicList?: ConfigurableCurrencyRecord[]
): string {
  const cfg = resolveCurrencyMeta(currency, dynamicList);
  const value = minor / cfg.minorUnitsPerMajor;
  const formatted = value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${cfg.symbol}${formatted} ${cfg.code}`;
}

export function parseMajorToMinor(
  raw: string,
  currency: string,
  dynamicList?: ConfigurableCurrencyRecord[]
): number | null {
  const cleaned = raw.replace(/[^0-9.]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const cfg = resolveCurrencyMeta(currency, dynamicList);
  return Math.round(num * cfg.minorUnitsPerMajor);
}

export function minorToMajorInput(
  minor: number,
  currency: string,
  dynamicList?: ConfigurableCurrencyRecord[]
): string {
  const cfg = resolveCurrencyMeta(currency, dynamicList);
  return (minor / cfg.minorUnitsPerMajor).toFixed(2);
}
