import crypto from 'node:crypto';
import type { TipstarsDb } from './db.ts';
import { evaluateWithdrawalCompliance } from './compliance.ts';
import {
  MIN_WITHDRAWAL_MINOR,
  SUPPORTED_CURRENCIES,
  type ConfigurableCurrencyRecord,
  type ConversionPreview,
  type CreatorBalanceRecord,
  type CreatorNotification,
  type CurrencyCode,
  type DisputeRecord,
  type FeeBreakdown,
  type LedgerEntryRecord,
  type LedgerTransactionRecord,
  type PaymentIntentRecord,
  type PaymentIntentStatus,
  type PaymentProviderId,
  type PayoutAccountRecord,
  type PayoutAccountType,
  type PayoutAccountVerificationStatus,
  type PayoutOwnerType,
  type PayoutProviderCapability,
  type PayoutProviderId,
  type PlatformFinancialConfig,
  type ProviderCapability,
  type ProviderEventLog,
  type ProviderReconciliationResult,
  type ReconciliationSummary,
  type RecurringMandateRecord,
  type TipFrequency,
  type TipReceipt,
  type WithdrawalRequestRecord,
  type WithdrawalStatus,
} from '../types/tipstars.ts';

// Per-process CSPRNG fallback webhook secret when PAYMENT_WEBHOOK_SECRET is not configured.
const PROCESS_EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

export function getWebhookSigningSecret(): string {
  const configured = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : PROCESS_EPHEMERAL_WEBHOOK_SECRET;
}

export class PaymentDomainError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class ProviderAdapterError extends PaymentDomainError {
  provider: PaymentProviderId;
  code: string;
  retryable: boolean;
  constructor(params: {
    provider: PaymentProviderId;
    code: string;
    statusCode: number;
    message: string;
    retryable?: boolean;
  }) {
    super(params.statusCode, params.message);
    this.provider = params.provider;
    this.code = params.code;
    this.retryable = Boolean(params.retryable);
  }
}

export function runDbTransaction<T>(db: TipstarsDb, work: () => T): T {
  db.raw.exec('BEGIN IMMEDIATE;');
  try {
    const result = work();
    db.raw.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.raw.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if transaction already closed
    }
    throw err;
  }
}

export function ensureProviderSimulationTable(db: TipstarsDb): void {
  db.raw.exec(`
    CREATE TABLE IF NOT EXISTS simulated_provider_transactions (
      provider_reference TEXT PRIMARY KEY,
      intent_id TEXT NOT NULL,
      currency TEXT NOT NULL,
      gross_amount_minor INTEGER NOT NULL,
      provider_fee_minor INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
      failure_reason TEXT,
      updated_at TEXT NOT NULL
    );
  `);
}

export function getPlatformFinancialConfig(db: TipstarsDb): PlatformFinancialConfig {
  const row = db.raw
    .prepare('SELECT * FROM platform_financial_config WHERE id = ?')
    .get('default') as
    | {
        commission_bps: number;
        tax_bps: number;
        hold_new_tips_pending: number;
        live_processing_approved: number;
        compliance_verified: number;
        require_admin_payout_approval?: number;
        payout_auto_approve_max_minor?: number;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    const now = new Date().toISOString();
    db.raw
      .prepare(
        `INSERT OR IGNORE INTO platform_financial_config (id, commission_bps, tax_bps, hold_new_tips_pending, live_processing_approved, compliance_verified, require_admin_payout_approval, payout_auto_approve_max_minor, updated_at)
         VALUES ('default', 500, 0, 0, 0, 0, 1, 50000, ?)`
      )
      .run(now);
    return {
      commissionBps: 500,
      taxBps: 0,
      holdNewTipsPending: false,
      liveProcessingApproved: false,
      complianceVerified: false,
      requireAdminPayoutApproval: true,
      payoutAutoApproveMaxMinor: 50000,
      updatedAt: now,
    };
  }

  return {
    commissionBps: row.commission_bps,
    taxBps: row.tax_bps,
    holdNewTipsPending: row.hold_new_tips_pending === 1,
    liveProcessingApproved: row.live_processing_approved === 1,
    complianceVerified: row.compliance_verified === 1,
    requireAdminPayoutApproval: row.require_admin_payout_approval !== 0,
    payoutAutoApproveMaxMinor: row.payout_auto_approve_max_minor ?? 50000,
    updatedAt: row.updated_at,
  };
}

export function isValidCurrency(code: unknown): code is CurrencyCode {
  return typeof code === 'string' && code in SUPPORTED_CURRENCIES;
}

export function isValidProvider(id: unknown): id is PaymentProviderId {
  return (
    id === 'simulated_test' ||
    id === 'paystack' ||
    id === 'flutterwave' ||
    id === 'international_card'
  );
}

function safeJsonArr<T = string>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function mapCurrencyConfigRow(row: Record<string, any>): ConfigurableCurrencyRecord {
  return {
    code: String(row.code),
    name: String(row.name),
    symbol: String(row.symbol),
    minorUnitName: String(row.minor_unit_name),
    minorUnitsPerMajor: Number(row.minor_units_per_major || 100),
    isInitialDefault: row.is_initial_default === 1,
    isEnabled: row.is_enabled === 1,
    minTipMinor: Number(row.min_tip_minor),
    maxTipMinor: Number(row.max_tip_minor),
    minWithdrawalMinor: Number(row.min_withdrawal_minor),
    presetMinorAmounts: safeJsonArr<number>(row.preset_minor_json, [500, 1000, 2500, 5000]),
    supportedProviders: safeJsonArr<PaymentProviderId>(row.supported_providers_json, ['simulated_test']),
    allowedCountries: safeJsonArr<string>(row.allowed_countries_json, ['GLOBAL']),
    unitsPerUsd: Number(row.units_per_usd || 1),
    fxConversionFeeBps: Number(row.fx_conversion_fee_bps ?? 150),
    updatedAt: String(row.updated_at),
  };
}

export function listCurrencyConfigs(db: TipstarsDb, includeDisabled = false): ConfigurableCurrencyRecord[] {
  const rows = (
    includeDisabled
      ? db.raw.prepare('SELECT * FROM currency_configs ORDER BY is_initial_default DESC, code ASC').all()
      : db.raw
          .prepare('SELECT * FROM currency_configs WHERE is_enabled = 1 ORDER BY is_initial_default DESC, code ASC')
          .all()
  ) as Array<Record<string, any>>;
  return rows.map(mapCurrencyConfigRow);
}

export function getCurrencyConfig(db: TipstarsDb, code: string): ConfigurableCurrencyRecord | null {
  const row = db.raw
    .prepare('SELECT * FROM currency_configs WHERE code = ?')
    .get(code.trim().toUpperCase()) as Record<string, any> | undefined;
  return row ? mapCurrencyConfigRow(row) : null;
}

export function upsertCurrencyConfig(
  db: TipstarsDb,
  input: {
    code: string;
    name?: string;
    symbol?: string;
    minorUnitName?: string;
    minorUnitsPerMajor?: number;
    isEnabled?: boolean;
    minTipMinor?: number;
    maxTipMinor?: number;
    minWithdrawalMinor?: number;
    presetMinorAmounts?: number[];
    supportedProviders?: PaymentProviderId[];
    allowedCountries?: string[];
    unitsPerUsd?: number;
    fxConversionFeeBps?: number;
  }
): ConfigurableCurrencyRecord {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new PaymentDomainError(400, 'Currency code must be a valid 3-letter ISO code.');
  }
  const existing = getCurrencyConfig(db, code);
  const now = new Date().toISOString();
  const name = (input.name ?? existing?.name ?? '').trim();
  const symbol = (input.symbol ?? existing?.symbol ?? '').trim();
  if (name.length < 2 || symbol.length < 1) {
    throw new PaymentDomainError(400, 'Currency name and symbol are required.');
  }
  const minorUnitName = (input.minorUnitName ?? existing?.minorUnitName ?? 'cents').trim();
  const minorUnitsPerMajor = Math.max(1, Math.round(input.minorUnitsPerMajor ?? existing?.minorUnitsPerMajor ?? 100));
  const isEnabled = typeof input.isEnabled === 'boolean' ? input.isEnabled : existing?.isEnabled ?? true;
  const minTipMinor = Math.max(1, Math.round(input.minTipMinor ?? existing?.minTipMinor ?? 100));
  const maxTipMinor = Math.max(minTipMinor, Math.round(input.maxTipMinor ?? existing?.maxTipMinor ?? 500000));
  const minWithdrawalMinor = Math.max(1, Math.round(input.minWithdrawalMinor ?? existing?.minWithdrawalMinor ?? 1000));
  const presetMinorAmounts =
    Array.isArray(input.presetMinorAmounts) && input.presetMinorAmounts.length > 0
      ? input.presetMinorAmounts.map((n) => Math.max(1, Math.round(Number(n))))
      : existing?.presetMinorAmounts ?? [minTipMinor, minTipMinor * 2, minTipMinor * 5, minTipMinor * 10];
  const supportedProviders =
    Array.isArray(input.supportedProviders) && input.supportedProviders.length > 0
      ? input.supportedProviders.filter((p) => isValidProvider(p))
      : existing?.supportedProviders ?? ['simulated_test'];
  const allowedCountries =
    Array.isArray(input.allowedCountries) && input.allowedCountries.length > 0
      ? input.allowedCountries.map((c) => String(c).trim()).filter(Boolean)
      : existing?.allowedCountries ?? ['GLOBAL'];
  const unitsPerUsd =
    typeof input.unitsPerUsd === 'number' && Number.isFinite(input.unitsPerUsd) && input.unitsPerUsd > 0
      ? input.unitsPerUsd
      : existing?.unitsPerUsd ?? 1;
  const fxConversionFeeBps =
    typeof input.fxConversionFeeBps === 'number' && Number.isFinite(input.fxConversionFeeBps)
      ? Math.max(0, Math.min(1000, Math.round(input.fxConversionFeeBps)))
      : existing?.fxConversionFeeBps ?? 150;

  if (existing) {
    db.raw
      .prepare(
        `UPDATE currency_configs
         SET name = ?, symbol = ?, minor_unit_name = ?, minor_units_per_major = ?, is_enabled = ?,
             min_tip_minor = ?, max_tip_minor = ?, min_withdrawal_minor = ?, preset_minor_json = ?,
             supported_providers_json = ?, allowed_countries_json = ?, units_per_usd = ?,
             fx_conversion_fee_bps = ?, updated_at = ?
         WHERE code = ?`
      )
      .run(
        name,
        symbol,
        minorUnitName,
        minorUnitsPerMajor,
        isEnabled ? 1 : 0,
        minTipMinor,
        maxTipMinor,
        minWithdrawalMinor,
        JSON.stringify(presetMinorAmounts),
        JSON.stringify(supportedProviders),
        JSON.stringify(allowedCountries),
        unitsPerUsd,
        fxConversionFeeBps,
        now,
        code
      );
  } else {
    db.raw
      .prepare(
        `INSERT INTO currency_configs
         (code, name, symbol, minor_unit_name, minor_units_per_major, is_initial_default, is_enabled, min_tip_minor, max_tip_minor, min_withdrawal_minor, preset_minor_json, supported_providers_json, allowed_countries_json, units_per_usd, fx_conversion_fee_bps, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        name,
        symbol,
        minorUnitName,
        minorUnitsPerMajor,
        isEnabled ? 1 : 0,
        minTipMinor,
        maxTipMinor,
        minWithdrawalMinor,
        JSON.stringify(presetMinorAmounts),
        JSON.stringify(supportedProviders),
        JSON.stringify(allowedCountries),
        unitsPerUsd,
        fxConversionFeeBps,
        now
      );
  }
  return getCurrencyConfig(db, code)!;
}

export function calculateConversionPreview(params: {
  db: TipstarsDb;
  chargeCurrency: string;
  referenceCurrency: string;
  grossAmountMinor: number;
}): ConversionPreview | null {
  const chargeCfg = getCurrencyConfig(params.db, params.chargeCurrency);
  const refCfg = getCurrencyConfig(params.db, params.referenceCurrency);
  if (!chargeCfg || !refCfg) return null;

  const chargeMajor = params.grossAmountMinor / chargeCfg.minorUnitsPerMajor;
  if (chargeCfg.code === refCfg.code) {
    return {
      chargeCurrency: chargeCfg.code,
      referenceCurrency: refCfg.code,
      conversionRate: 1,
      conversionFeeBps: 0,
      conversionFeeMinor: 0,
      convertedGrossMinor: params.grossAmountMinor,
      finalChargeMinor: params.grossAmountMinor,
      rateSource: 'TIPSTARS Same-Currency Settlement',
      disclaimer: `Transaction stays strictly in ${chargeCfg.code} with zero FX conversion.`,
    };
  }

  // Rate expressed as 1 chargeCurrency = conversionRate referenceCurrency
  const conversionRate = Number((refCfg.unitsPerUsd / chargeCfg.unitsPerUsd).toFixed(6));
  const conversionFeeBps = chargeCfg.fxConversionFeeBps;
  const conversionFeeMinor = Math.round((params.grossAmountMinor * conversionFeeBps) / 10000);
  const convertedGrossMinor = Math.round(chargeMajor * conversionRate * refCfg.minorUnitsPerMajor);
  const finalChargeMinor = params.grossAmountMinor + conversionFeeMinor;

  return {
    chargeCurrency: chargeCfg.code,
    referenceCurrency: refCfg.code,
    conversionRate,
    conversionFeeBps,
    conversionFeeMinor,
    convertedGrossMinor,
    finalChargeMinor,
    rateSource: 'TIPSTARS Indicative Reference FX Schedule',
    disclaimer: `Original transaction settles in ${chargeCfg.code}; indicative ${refCfg.code} equivalent and conversion fee are displayed explicitly before payment.`,
  };
}

export function calculateFeeBreakdown(params: {
  currency: CurrencyCode;
  grossAmountMinor: number;
  provider: PaymentProviderId;
  config: PlatformFinancialConfig;
  db?: TipstarsDb;
  referenceCurrency?: string;
}): FeeBreakdown {
  const { currency, grossAmountMinor, provider, config, db, referenceCurrency } = params;
  const dbCurrencyCfg = db ? getCurrencyConfig(db, currency) : null;
  if (db && dbCurrencyCfg && !dbCurrencyCfg.isEnabled) {
    throw new PaymentDomainError(400, `Currency ${currency} is currently disabled by platform configuration.`);
  }
  const currencyMeta = dbCurrencyCfg || SUPPORTED_CURRENCIES[currency];
  if (!currencyMeta) {
    throw new PaymentDomainError(400, `Unsupported currency: ${String(currency)}`);
  }
  if (!Number.isInteger(grossAmountMinor) || grossAmountMinor <= 0) {
    throw new PaymentDomainError(400, 'Tip amount must be a positive integer in minor currency units.');
  }
  if (grossAmountMinor < currencyMeta.minTipMinor) {
    throw new PaymentDomainError(
      400,
      `Minimum tip in ${currency} is ${(currencyMeta.minTipMinor / currencyMeta.minorUnitsPerMajor).toFixed(2)} ${currency}.`
    );
  }
  if (grossAmountMinor > currencyMeta.maxTipMinor) {
    throw new PaymentDomainError(
      400,
      `Maximum single tip in ${currency} is ${(currencyMeta.maxTipMinor / currencyMeta.minorUnitsPerMajor).toFixed(2)} ${currency}.`
    );
  }
  if (!currencyMeta.supportedProviders.includes(provider)) {
    throw new PaymentDomainError(
      400,
      `Provider ${provider} is not configured for ${currency}. Supported providers: ${currencyMeta.supportedProviders.join(', ')}.`
    );
  }

  let providerFeeBps = 200;
  let providerFixedFeeMinor = 0;

  if (provider === 'simulated_test') {
    providerFeeBps = 200; // 2.00% simulated processor fee
    providerFixedFeeMinor = 0;
  } else if (provider === 'paystack') {
    providerFeeBps = 150; // 1.50%
    providerFixedFeeMinor = currency === 'NGN' && grossAmountMinor >= 250000 ? 10000 : 0;
  } else if (provider === 'flutterwave') {
    providerFeeBps = currency === 'USD' || currency === 'GBP' || currency === 'EUR' ? 380 : 140;
    providerFixedFeeMinor = 0;
  } else if (provider === 'international_card') {
    providerFeeBps = 290; // 2.90%
    providerFixedFeeMinor = currency === 'USD' || currency === 'GBP' || currency === 'EUR' ? 30 : 0;
  }

  const rawProviderFee = Math.round((grossAmountMinor * providerFeeBps) / 10000) + providerFixedFeeMinor;
  const providerFeeMinor =
    provider === 'paystack' && currency === 'NGN' ? Math.min(rawProviderFee, 200000) : rawProviderFee;

  const platformCommissionMinor = Math.round((grossAmountMinor * config.commissionBps) / 10000);
  const taxMinor = Math.round((grossAmountMinor * config.taxBps) / 10000);
  const creatorNetMinor = grossAmountMinor - providerFeeMinor - platformCommissionMinor - taxMinor;

  if (creatorNetMinor <= 0) {
    throw new PaymentDomainError(
      400,
      'Tip amount is too small after processing fees and platform commission.'
    );
  }

  const conversionPreview =
    db && referenceCurrency
      ? calculateConversionPreview({
          db,
          chargeCurrency: currency,
          referenceCurrency,
          grossAmountMinor,
        })
      : null;

  return {
    currency,
    grossAmountMinor,
    providerFeeMinor,
    platformCommissionMinor,
    taxMinor,
    creatorNetMinor,
    platformCommissionBps: config.commissionBps,
    providerFeeBps,
    providerFixedFeeMinor,
    taxBps: config.taxBps,
    ...(conversionPreview ? { conversionPreview } : {}),
  };
}

export interface ProviderVerifyResult {
  verified: boolean;
  status: 'succeeded' | 'failed' | 'pending';
  amountMinor: number;
  currency: CurrencyCode;
  providerFeeMinor?: number;
  failureReason?: string;
}

export interface ProviderInitiateResult {
  providerReference: string;
  checkoutMode: 'simulated' | 'live_redirect';
  authorizationUrl?: string;
}

export interface ProviderWebhookParseResult {
  signatureValid: boolean;
  eventId: string;
  eventType: string;
  providerReference: string | null;
  failureReason?: string;
}

export interface ProviderRefundResult {
  refundReference: string;
  status: 'succeeded' | 'pending';
  message: string;
}

export interface ProviderPayoutResult {
  providerTransferRef: string;
  status: 'processing' | 'paid';
}

export interface PaymentProviderAdapter {
  id: PaymentProviderId;
  name: string;
  description: string;
  supportedCurrencies: CurrencyCode[];
  supportedCountries: string[];
  supportsRefunds: boolean;
  supportsPayouts: boolean;
  supportsMarketplacePayouts: boolean;
  payoutNote: string;
  getCapability(config: PlatformFinancialConfig): ProviderCapability;
  createIntentRecord(params: {
    db: TipstarsDb;
    intentId: string;
    providerReference: string;
    currency: CurrencyCode;
    grossAmountMinor: number;
    providerFeeMinor: number;
  }): void;
  initiatePayment(params: {
    db: TipstarsDb;
    intentId: string;
    providerReference: string;
    currency: CurrencyCode;
    grossAmountMinor: number;
    providerFeeMinor: number;
    country?: string;
    config: PlatformFinancialConfig;
  }): Promise<ProviderInitiateResult>;
  verifyTransaction(params: {
    db: TipstarsDb;
    providerReference: string;
    expectedCurrency: CurrencyCode;
    expectedAmountMinor: number;
  }): Promise<ProviderVerifyResult>;
  verifyWebhookSignature(rawBody: string, headers: Record<string, string | string[] | undefined>): boolean;
  processWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    payload: Record<string, unknown>;
  }): ProviderWebhookParseResult;
  requestRefund(params: {
    db: TipstarsDb;
    providerReference: string;
    currency: CurrencyCode;
    amountMinor: number;
    reason: string;
  }): Promise<ProviderRefundResult>;
  executePayout(params: {
    payoutRef: string;
    currency: CurrencyCode;
    country: string;
    netPayoutMinor: number;
    accountLast4: string;
    bankName: string;
    config: PlatformFinancialConfig;
  }): Promise<ProviderPayoutResult>;
  reconcile(params: { db: TipstarsDb }): Promise<ProviderReconciliationResult>;
  signWebhookPayload(rawBody: string): string;
}

function hmacSha256Hex(secret: string, payload: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function hmacSha512Hex(secret: string, payload: string): string {
  return crypto.createHmac('sha512', secret).update(payload).digest('hex');
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseGenericWebhookFields(payload: Record<string, unknown>) {
  const eventId =
    typeof payload.eventId === 'string' && payload.eventId.trim()
      ? payload.eventId.trim()
      : typeof payload.id === 'string' && payload.id.trim()
      ? payload.id.trim()
      : '';
  const eventType =
    typeof payload.eventType === 'string' && payload.eventType.trim()
      ? payload.eventType.trim()
      : typeof payload.event === 'string' && payload.event.trim()
      ? payload.event.trim()
      : 'unknown';
  const dataObj =
    payload.data && typeof payload.data === 'object' ? (payload.data as Record<string, unknown>) : null;
  const providerReference =
    typeof payload.providerReference === 'string' && payload.providerReference.trim()
      ? payload.providerReference.trim()
      : typeof dataObj?.reference === 'string' && dataObj.reference.trim()
      ? dataObj.reference.trim()
      : typeof dataObj?.tx_ref === 'string' && dataObj.tx_ref.trim()
      ? dataObj.tx_ref.trim()
      : null;
  const failureReason =
    typeof payload.failureReason === 'string' ? payload.failureReason.trim() : undefined;
  return { eventId, eventType, providerReference, failureReason };
}

class SimulatedTestAdapter implements PaymentProviderAdapter {
  id: PaymentProviderId = 'simulated_test';
  name = 'TIPSTARS Test Payment Gateway';
  description =
    'Simulated payment adapter for end-to-end testing. All transactions are strictly marked TEST and never move real funds.';
  supportedCurrencies: CurrencyCode[] = ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS', 'ZAR'];
  supportedCountries = ['GLOBAL'];
  supportsRefunds = true;
  supportsPayouts = true;
  supportsMarketplacePayouts = true;
  payoutNote = 'Simulated test payouts supported across all enabled test currencies.';

  getCapability(): ProviderCapability {
    return {
      id: this.id,
      name: this.name,
      mode: 'TEST',
      liveEnabled: false,
      readinessChecks: {
        hasCredentials: true,
        providerApproved: true,
        complianceChecked: true,
        integrationTested: true,
      },
      supportedCurrencies: this.supportedCurrencies,
      supportedCountries: this.supportedCountries,
      supportsRefunds: this.supportsRefunds,
      supportsPayouts: this.supportsPayouts,
      supportsMarketplacePayouts: this.supportsMarketplacePayouts,
      payoutNote: this.payoutNote,
      description: this.description,
    };
  }

  createIntentRecord(params: {
    db: TipstarsDb;
    intentId: string;
    providerReference: string;
    currency: CurrencyCode;
    grossAmountMinor: number;
    providerFeeMinor: number;
  }): void {
    ensureProviderSimulationTable(params.db);
    params.db.raw
      .prepare(
        `INSERT OR REPLACE INTO simulated_provider_transactions
         (provider_reference, intent_id, currency, gross_amount_minor, provider_fee_minor, status, failure_reason, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?)`
      )
      .run(
        params.providerReference,
        params.intentId,
        params.currency,
        params.grossAmountMinor,
        params.providerFeeMinor,
        new Date().toISOString()
      );
  }

  async initiatePayment(params: {
    db: TipstarsDb;
    intentId: string;
    providerReference: string;
    currency: CurrencyCode;
    grossAmountMinor: number;
    providerFeeMinor: number;
  }): Promise<ProviderInitiateResult> {
    this.createIntentRecord(params);
    return {
      providerReference: params.providerReference,
      checkoutMode: 'simulated',
    };
  }

  async verifyTransaction(params: {
    db: TipstarsDb;
    providerReference: string;
    expectedCurrency: CurrencyCode;
    expectedAmountMinor: number;
  }): Promise<ProviderVerifyResult> {
    ensureProviderSimulationTable(params.db);
    const row = params.db.raw
      .prepare('SELECT * FROM simulated_provider_transactions WHERE provider_reference = ?')
      .get(params.providerReference) as
      | {
          provider_reference: string;
          currency: CurrencyCode;
          gross_amount_minor: number;
          provider_fee_minor: number;
          status: 'pending' | 'succeeded' | 'failed' | 'refunded';
          failure_reason: string | null;
        }
      | undefined;

    if (!row) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: 0,
        currency: params.expectedCurrency,
        failureReason: 'Simulated provider reference not found.',
      };
    }

    const amountMatches =
      row.gross_amount_minor === params.expectedAmountMinor &&
      row.currency === params.expectedCurrency;

    if (!amountMatches) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: row.gross_amount_minor,
        currency: row.currency,
        failureReason: 'Provider amount or currency mismatch detected during verification.',
      };
    }

    return {
      verified: row.status === 'succeeded' || row.status === 'refunded',
      status:
        row.status === 'succeeded' || row.status === 'refunded'
          ? 'succeeded'
          : row.status === 'failed'
          ? 'failed'
          : 'pending',
      amountMinor: row.gross_amount_minor,
      currency: row.currency,
      providerFeeMinor: row.provider_fee_minor,
      failureReason: row.failure_reason || undefined,
    };
  }

  signWebhookPayload(rawBody: string): string {
    return hmacSha256Hex(getWebhookSigningSecret(), rawBody);
  }

  verifyWebhookSignature(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    const rawHeader = headers['x-tipstars-signature'];
    const signature = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!signature || typeof signature !== 'string') return false;
    const expected = this.signWebhookPayload(rawBody);
    return timingSafeMatch(signature.trim().toLowerCase(), expected.toLowerCase());
  }

  processWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    payload: Record<string, unknown>;
  }): ProviderWebhookParseResult {
    const fields = parseGenericWebhookFields(params.payload);
    return {
      signatureValid: this.verifyWebhookSignature(params.rawBody, params.headers),
      ...fields,
    };
  }

  async requestRefund(params: {
    db: TipstarsDb;
    providerReference: string;
  }): Promise<ProviderRefundResult> {
    ensureProviderSimulationTable(params.db);
    params.db.raw
      .prepare("UPDATE simulated_provider_transactions SET status = 'refunded', updated_at = ? WHERE provider_reference = ?")
      .run(new Date().toISOString(), params.providerReference);
    return {
      refundReference: `SIM-RF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      status: 'succeeded',
      message: 'Simulated test refund confirmed.',
    };
  }

  async executePayout(params: { payoutRef: string }): Promise<ProviderPayoutResult> {
    return {
      providerTransferRef: `SIM-PO-${params.payoutRef.replace(/^PO-/, '')}`,
      status: 'processing',
    };
  }

  async reconcile(params: { db: TipstarsDb }): Promise<ProviderReconciliationResult> {
    ensureProviderSimulationTable(params.db);
    const intents = params.db.raw
      .prepare("SELECT id, transaction_ref, provider_reference, currency, gross_amount_minor, status FROM payment_intents WHERE provider = 'simulated_test' AND status IN ('succeeded', 'refunded')")
      .all() as Array<{
      id: string;
      transaction_ref: string;
      provider_reference: string;
      currency: string;
      gross_amount_minor: number;
      status: string;
    }>;
    const discrepancies: ProviderReconciliationResult['discrepancies'] = [];
    for (const intent of intents) {
      const sim = params.db.raw
        .prepare('SELECT status, currency, gross_amount_minor FROM simulated_provider_transactions WHERE provider_reference = ?')
        .get(intent.provider_reference) as
        | { status: string; currency: string; gross_amount_minor: number }
        | undefined;
      if (!sim) {
        discrepancies.push({
          intentId: intent.id,
          transactionRef: intent.transaction_ref,
          providerReference: intent.provider_reference,
          reason: 'Missing simulated provider transaction record.',
        });
      } else if (sim.currency !== intent.currency || sim.gross_amount_minor !== intent.gross_amount_minor) {
        discrepancies.push({
          intentId: intent.id,
          transactionRef: intent.transaction_ref,
          providerReference: intent.provider_reference,
          reason: 'Currency or gross amount mismatch against provider record.',
        });
      }
    }
    return {
      provider: this.id,
      checkedAt: new Date().toISOString(),
      intentsChecked: intents.length,
      matchedCount: intents.length - discrepancies.length,
      discrepancies,
      healthy: discrepancies.length === 0,
    };
  }
}

class PaystackAdapter implements PaymentProviderAdapter {
  id: PaymentProviderId = 'paystack';
  name = 'Paystack (Integration Ready — Disabled Until Live Approval)';
  description =
    'Prepared Paystack interface for NGN, KES, GHS, and ZAR. Live processing remains locked until Paystack credentials, approval, compliance, and integration tests pass.';
  supportedCurrencies: CurrencyCode[] = ['NGN', 'KES', 'GHS', 'ZAR'];
  supportedCountries = ['Nigeria', 'Ghana', 'Kenya', 'South Africa', 'NG', 'GH', 'KE', 'ZA'];
  supportsRefunds = true;
  supportsPayouts = true;
  supportsMarketplacePayouts = false;
  payoutNote = 'Paystack Transfers support NGN, KES, GHS, and ZAR local bank/mobile payouts; USD/GBP/EUR marketplace payouts are not supported.';

  getCapability(config: PlatformFinancialConfig): ProviderCapability {
    const hasCredentials = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
    const integrationTested = process.env.PAYSTACK_INTEGRATION_TESTED === 'true';
    const liveEnabled =
      hasCredentials &&
      config.liveProcessingApproved &&
      config.complianceVerified &&
      integrationTested;
    return {
      id: this.id,
      name: this.name,
      mode: liveEnabled ? 'LIVE' : 'TEST',
      liveEnabled,
      readinessChecks: {
        hasCredentials,
        providerApproved: config.liveProcessingApproved,
        complianceChecked: config.complianceVerified,
        integrationTested,
      },
      supportedCurrencies: this.supportedCurrencies,
      supportedCountries: this.supportedCountries,
      supportsRefunds: this.supportsRefunds,
      supportsPayouts: this.supportsPayouts,
      supportsMarketplacePayouts: this.supportsMarketplacePayouts,
      payoutNote: this.payoutNote,
      description: this.description,
    };
  }

  createIntentRecord(): void {}

  async initiatePayment(params: {
    currency: CurrencyCode;
    country?: string;
    providerReference: string;
    config: PlatformFinancialConfig;
  }): Promise<ProviderInitiateResult> {
    if (!this.supportedCurrencies.includes(params.currency)) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'UNSUPPORTED_CURRENCY',
        statusCode: 400,
        message: `Paystack does not support ${params.currency}. Supported currencies: ${this.supportedCurrencies.join(', ')}.`,
      });
    }
    if (!this.getCapability(params.config).liveEnabled) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'LIVE_MODE_LOCKED',
        statusCode: 403,
        message: 'Live Paystack initiation is disabled until credentials, approval, compliance, and testing pass.',
      });
    }
    return {
      providerReference: params.providerReference,
      checkoutMode: 'live_redirect',
    };
  }

  async verifyTransaction(params: {
    db: TipstarsDb;
    providerReference: string;
    expectedCurrency: CurrencyCode;
    expectedAmountMinor: number;
  }): Promise<ProviderVerifyResult> {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secret) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: 0,
        currency: params.expectedCurrency,
        failureReason: 'PAYSTACK_SECRET_KEY is not configured.',
      };
    }
    const resp = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(params.providerReference)}`,
      { headers: { Authorization: `Bearer ${secret}` } }
    );
    if (!resp.ok) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: 0,
        currency: params.expectedCurrency,
        failureReason: `Paystack verify returned HTTP ${resp.status}`,
      };
    }
    const json = (await resp.json()) as {
      status?: boolean;
      data?: { status?: string; amount?: number; currency?: string; fees?: number };
    };
    const data = json.data;
    const ok =
      Boolean(json.status) &&
      data?.status === 'success' &&
      data.amount === params.expectedAmountMinor &&
      data.currency?.toUpperCase() === params.expectedCurrency;
    return {
      verified: ok,
      status: ok ? 'succeeded' : 'failed',
      amountMinor: data?.amount || 0,
      currency: params.expectedCurrency,
      providerFeeMinor: data?.fees,
      failureReason: ok ? undefined : 'Paystack verification did not confirm matching success.',
    };
  }

  signWebhookPayload(rawBody: string): string {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim() || getWebhookSigningSecret();
    return hmacSha512Hex(secret, rawBody);
  }

  verifyWebhookSignature(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secret) return false;
    const rawHeader = headers['x-paystack-signature'];
    const signature = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!signature) return false;
    const expected = hmacSha512Hex(secret, rawBody);
    return timingSafeMatch(signature.trim().toLowerCase(), expected.toLowerCase());
  }

  processWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    payload: Record<string, unknown>;
  }): ProviderWebhookParseResult {
    const fields = parseGenericWebhookFields(params.payload);
    return {
      signatureValid: this.verifyWebhookSignature(params.rawBody, params.headers),
      ...fields,
    };
  }

  async requestRefund(params: {
    providerReference: string;
    currency: CurrencyCode;
  }): Promise<ProviderRefundResult> {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secret) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'MISSING_CREDENTIALS',
        statusCode: 503,
        message: 'Paystack refund unavailable without configured PAYSTACK_SECRET_KEY.',
      });
    }
    return {
      refundReference: `PSK-RF-${params.providerReference}`,
      status: 'pending',
      message: `Paystack refund initiated for ${params.currency}.`,
    };
  }

  async executePayout(params: {
    currency: CurrencyCode;
    country: string;
    config: PlatformFinancialConfig;
  }): Promise<ProviderPayoutResult> {
    if (!this.supportedCurrencies.includes(params.currency)) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'UNSUPPORTED_PAYOUT_CURRENCY',
        statusCode: 400,
        message: `Paystack payouts only support ${this.supportedCurrencies.join(', ')}.`,
      });
    }
    if (!this.getCapability(params.config).liveEnabled) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'LIVE_PAYOUT_LOCKED',
        statusCode: 403,
        message: 'Live Paystack payouts remain locked until approval and compliance checks pass.',
      });
    }
    throw new ProviderAdapterError({
      provider: this.id,
      code: 'TRANSFER_REQUIRES_LIVE_API',
      statusCode: 501,
      message: 'Live Paystack transfer dispatch requires recipient code verification.',
    });
  }

  async reconcile(params: { db: TipstarsDb }): Promise<ProviderReconciliationResult> {
    const intents = params.db.raw
      .prepare("SELECT id, transaction_ref, provider_reference, currency FROM payment_intents WHERE provider = 'paystack'")
      .all() as Array<{ id: string; transaction_ref: string; provider_reference: string; currency: string }>;
    const discrepancies: ProviderReconciliationResult['discrepancies'] = [];
    for (const intent of intents) {
      if (!this.supportedCurrencies.includes(intent.currency as CurrencyCode)) {
        discrepancies.push({
          intentId: intent.id,
          transactionRef: intent.transaction_ref,
          providerReference: intent.provider_reference,
          reason: `Unsupported currency ${intent.currency} recorded for Paystack.`,
        });
      }
    }
    return {
      provider: this.id,
      checkedAt: new Date().toISOString(),
      intentsChecked: intents.length,
      matchedCount: intents.length - discrepancies.length,
      discrepancies,
      healthy: discrepancies.length === 0,
    };
  }
}

class FlutterwaveAdapter implements PaymentProviderAdapter {
  id: PaymentProviderId = 'flutterwave';
  name = 'Flutterwave (Integration Ready — Disabled Until Live Approval)';
  description =
    'Prepared Flutterwave interface across African and international currencies. Live processing stays disabled until credentials, approval, compliance, and tests pass.';
  supportedCurrencies: CurrencyCode[] = ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS', 'ZAR'];
  supportedCountries = ['Nigeria', 'Ghana', 'Kenya', 'South Africa', 'Uganda', 'United Kingdom', 'United States', 'GLOBAL'];
  supportsRefunds = true;
  supportsPayouts = true;
  supportsMarketplacePayouts = true;
  payoutNote = 'Flutterwave supports multi-currency bank and mobile money transfers where country corridors are enabled.';

  getCapability(config: PlatformFinancialConfig): ProviderCapability {
    const hasCredentials = Boolean(process.env.FLUTTERWAVE_SECRET_KEY?.trim());
    const integrationTested = process.env.FLUTTERWAVE_INTEGRATION_TESTED === 'true';
    const liveEnabled =
      hasCredentials &&
      config.liveProcessingApproved &&
      config.complianceVerified &&
      integrationTested;
    return {
      id: this.id,
      name: this.name,
      mode: liveEnabled ? 'LIVE' : 'TEST',
      liveEnabled,
      readinessChecks: {
        hasCredentials,
        providerApproved: config.liveProcessingApproved,
        complianceChecked: config.complianceVerified,
        integrationTested,
      },
      supportedCurrencies: this.supportedCurrencies,
      supportedCountries: this.supportedCountries,
      supportsRefunds: this.supportsRefunds,
      supportsPayouts: this.supportsPayouts,
      supportsMarketplacePayouts: this.supportsMarketplacePayouts,
      payoutNote: this.payoutNote,
      description: this.description,
    };
  }

  createIntentRecord(): void {}

  async initiatePayment(params: {
    currency: CurrencyCode;
    providerReference: string;
    config: PlatformFinancialConfig;
  }): Promise<ProviderInitiateResult> {
    if (!this.supportedCurrencies.includes(params.currency)) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'UNSUPPORTED_CURRENCY',
        statusCode: 400,
        message: `Flutterwave is not configured for ${params.currency}.`,
      });
    }
    if (!this.getCapability(params.config).liveEnabled) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'LIVE_MODE_LOCKED',
        statusCode: 403,
        message: 'Live Flutterwave initiation is disabled until approval and compliance pass.',
      });
    }
    return {
      providerReference: params.providerReference,
      checkoutMode: 'live_redirect',
    };
  }

  async verifyTransaction(params: {
    db: TipstarsDb;
    providerReference: string;
    expectedCurrency: CurrencyCode;
    expectedAmountMinor: number;
  }): Promise<ProviderVerifyResult> {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY?.trim();
    if (!secret) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: 0,
        currency: params.expectedCurrency,
        failureReason: 'FLUTTERWAVE_SECRET_KEY is not configured.',
      };
    }
    const resp = await fetch(
      `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(
        params.providerReference
      )}`,
      { headers: { Authorization: `Bearer ${secret}` } }
    );
    if (!resp.ok) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: 0,
        currency: params.expectedCurrency,
        failureReason: `Flutterwave verify returned HTTP ${resp.status}`,
      };
    }
    const json = (await resp.json()) as {
      status?: string;
      data?: { status?: string; amount?: number; currency?: string };
    };
    const data = json.data;
    const expectedMajor =
      params.expectedAmountMinor / SUPPORTED_CURRENCIES[params.expectedCurrency].minorUnitsPerMajor;
    const ok =
      json.status === 'success' &&
      data?.status === 'successful' &&
      Math.round((data.amount || 0) * SUPPORTED_CURRENCIES[params.expectedCurrency].minorUnitsPerMajor) ===
        params.expectedAmountMinor &&
      data.currency?.toUpperCase() === params.expectedCurrency &&
      expectedMajor > 0;
    return {
      verified: ok,
      status: ok ? 'succeeded' : 'failed',
      amountMinor: params.expectedAmountMinor,
      currency: params.expectedCurrency,
      failureReason: ok ? undefined : 'Flutterwave verification did not confirm matching success.',
    };
  }

  signWebhookPayload(rawBody: string): string {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY?.trim() || getWebhookSigningSecret();
    return hmacSha256Hex(secret, rawBody);
  }

  verifyWebhookSignature(
    _rawBody: string,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    const webhookHash = process.env.FLUTTERWAVE_WEBHOOK_HASH?.trim();
    if (!webhookHash) return false;
    const rawHeader = headers['verif-hash'];
    const signature = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!signature) return false;
    return timingSafeMatch(signature.trim(), webhookHash);
  }

  processWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    payload: Record<string, unknown>;
  }): ProviderWebhookParseResult {
    const fields = parseGenericWebhookFields(params.payload);
    return {
      signatureValid: this.verifyWebhookSignature(params.rawBody, params.headers),
      ...fields,
    };
  }

  async requestRefund(params: {
    providerReference: string;
    currency: CurrencyCode;
  }): Promise<ProviderRefundResult> {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY?.trim();
    if (!secret) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'MISSING_CREDENTIALS',
        statusCode: 503,
        message: 'Flutterwave refund unavailable without FLUTTERWAVE_SECRET_KEY.',
      });
    }
    return {
      refundReference: `FLW-RF-${params.providerReference}`,
      status: 'pending',
      message: `Flutterwave refund requested for ${params.currency}.`,
    };
  }

  async executePayout(params: {
    config: PlatformFinancialConfig;
  }): Promise<ProviderPayoutResult> {
    if (!this.getCapability(params.config).liveEnabled) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'LIVE_PAYOUT_LOCKED',
        statusCode: 403,
        message: 'Live Flutterwave payouts remain locked until approval and compliance pass.',
      });
    }
    throw new ProviderAdapterError({
      provider: this.id,
      code: 'TRANSFER_REQUIRES_LIVE_API',
      statusCode: 501,
      message: 'Live Flutterwave transfer dispatch requires verified beneficiary details.',
    });
  }

  async reconcile(params: { db: TipstarsDb }): Promise<ProviderReconciliationResult> {
    const intents = params.db.raw
      .prepare("SELECT id, transaction_ref, provider_reference FROM payment_intents WHERE provider = 'flutterwave'")
      .all() as Array<{ id: string; transaction_ref: string; provider_reference: string }>;
    return {
      provider: this.id,
      checkedAt: new Date().toISOString(),
      intentsChecked: intents.length,
      matchedCount: intents.length,
      discrepancies: [],
      healthy: true,
    };
  }
}

class InternationalCardAdapter implements PaymentProviderAdapter {
  id: PaymentProviderId = 'international_card';
  name = 'International Cards & Wallets (Integration Ready — Disabled Until Live Approval)';
  description =
    'Prepared international provider interface for USD, GBP, and EUR. Live processing remains locked until credentials, provider approval, compliance, and testing pass.';
  supportedCurrencies: CurrencyCode[] = ['USD', 'GBP', 'EUR'];
  supportedCountries = ['GLOBAL'];
  supportsRefunds = true;
  supportsPayouts = false;
  supportsMarketplacePayouts = false;
  payoutNote = 'International card acquisition supports USD, GBP, and EUR only; creator disbursements settle separately via International Bank Wire or local payout rails.';

  getCapability(config: PlatformFinancialConfig): ProviderCapability {
    const hasCredentials = Boolean(process.env.INTERNATIONAL_PAYMENT_SECRET_KEY?.trim());
    const integrationTested = process.env.INTERNATIONAL_PAYMENT_INTEGRATION_TESTED === 'true';
    const liveEnabled =
      hasCredentials &&
      config.liveProcessingApproved &&
      config.complianceVerified &&
      integrationTested;
    return {
      id: this.id,
      name: this.name,
      mode: liveEnabled ? 'LIVE' : 'TEST',
      liveEnabled,
      readinessChecks: {
        hasCredentials,
        providerApproved: config.liveProcessingApproved,
        complianceChecked: config.complianceVerified,
        integrationTested,
      },
      supportedCurrencies: this.supportedCurrencies,
      supportedCountries: this.supportedCountries,
      supportsRefunds: this.supportsRefunds,
      supportsPayouts: this.supportsPayouts,
      supportsMarketplacePayouts: this.supportsMarketplacePayouts,
      payoutNote: this.payoutNote,
      description: this.description,
    };
  }

  createIntentRecord(): void {}

  async initiatePayment(params: {
    currency: CurrencyCode;
    providerReference: string;
    config: PlatformFinancialConfig;
  }): Promise<ProviderInitiateResult> {
    if (!this.supportedCurrencies.includes(params.currency)) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'UNSUPPORTED_CURRENCY',
        statusCode: 400,
        message: `International card rail supports ${this.supportedCurrencies.join(', ')}, not ${params.currency}.`,
      });
    }
    if (!this.getCapability(params.config).liveEnabled) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'LIVE_MODE_LOCKED',
        statusCode: 403,
        message: 'Live international card processing is disabled until approval and compliance checks pass.',
      });
    }
    return {
      providerReference: params.providerReference,
      checkoutMode: 'live_redirect',
    };
  }

  async verifyTransaction(params: {
    db: TipstarsDb;
    providerReference: string;
    expectedCurrency: CurrencyCode;
    expectedAmountMinor: number;
  }): Promise<ProviderVerifyResult> {
    const secret = process.env.INTERNATIONAL_PAYMENT_SECRET_KEY?.trim();
    if (!secret) {
      return {
        verified: false,
        status: 'failed',
        amountMinor: 0,
        currency: params.expectedCurrency,
        failureReason: 'INTERNATIONAL_PAYMENT_SECRET_KEY is not configured.',
      };
    }
    return {
      verified: false,
      status: 'failed',
      amountMinor: 0,
      currency: params.expectedCurrency,
      failureReason: 'Live international card processing requires completed provider verification.',
    };
  }

  signWebhookPayload(rawBody: string): string {
    const secret = process.env.INTERNATIONAL_PAYMENT_SECRET_KEY?.trim() || getWebhookSigningSecret();
    return hmacSha256Hex(secret, rawBody);
  }

  verifyWebhookSignature(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
    if (!secret) return false;
    const rawHeader = headers['x-tipstars-signature'];
    const signature = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!signature) return false;
    const expected = hmacSha256Hex(secret, rawBody);
    return timingSafeMatch(signature.trim().toLowerCase(), expected.toLowerCase());
  }

  processWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    payload: Record<string, unknown>;
  }): ProviderWebhookParseResult {
    const fields = parseGenericWebhookFields(params.payload);
    return {
      signatureValid: this.verifyWebhookSignature(params.rawBody, params.headers),
      ...fields,
    };
  }

  async requestRefund(params: {
    providerReference: string;
  }): Promise<ProviderRefundResult> {
    const secret = process.env.INTERNATIONAL_PAYMENT_SECRET_KEY?.trim();
    if (!secret) {
      throw new ProviderAdapterError({
        provider: this.id,
        code: 'MISSING_CREDENTIALS',
        statusCode: 503,
        message: 'International card refund unavailable without configured credentials.',
      });
    }
    return {
      refundReference: `INTL-RF-${params.providerReference}`,
      status: 'pending',
      message: 'International card refund request submitted.',
    };
  }

  async executePayout(): Promise<ProviderPayoutResult> {
    throw new ProviderAdapterError({
      provider: this.id,
      code: 'PAYOUT_NOT_SUPPORTED',
      statusCode: 400,
      message: 'International card acquisition adapter does not execute direct marketplace payouts; use international_wire or local transfer rails.',
    });
  }

  async reconcile(params: { db: TipstarsDb }): Promise<ProviderReconciliationResult> {
    const intents = params.db.raw
      .prepare("SELECT id, transaction_ref, provider_reference, currency FROM payment_intents WHERE provider = 'international_card'")
      .all() as Array<{ id: string; transaction_ref: string; provider_reference: string; currency: string }>;
    const discrepancies: ProviderReconciliationResult['discrepancies'] = [];
    for (const intent of intents) {
      if (!this.supportedCurrencies.includes(intent.currency as CurrencyCode)) {
        discrepancies.push({
          intentId: intent.id,
          transactionRef: intent.transaction_ref,
          providerReference: intent.provider_reference,
          reason: `Unsupported currency ${intent.currency} recorded for International Card adapter.`,
        });
      }
    }
    return {
      provider: this.id,
      checkedAt: new Date().toISOString(),
      intentsChecked: intents.length,
      matchedCount: intents.length - discrepancies.length,
      discrepancies,
      healthy: discrepancies.length === 0,
    };
  }
}

const ADAPTERS: Record<PaymentProviderId, PaymentProviderAdapter> = {
  simulated_test: new SimulatedTestAdapter(),
  paystack: new PaystackAdapter(),
  flutterwave: new FlutterwaveAdapter(),
  international_card: new InternationalCardAdapter(),
};

export function getProviderAdapter(provider: PaymentProviderId): PaymentProviderAdapter {
  return ADAPTERS[provider];
}

export function listProviderCapabilities(db: TipstarsDb): ProviderCapability[] {
  const config = getPlatformFinancialConfig(db);
  return (Object.values(ADAPTERS) as PaymentProviderAdapter[]).map((adapter) =>
    adapter.getCapability(config)
  );
}

// ============================================================================
// ROW MAPPERS
// ============================================================================

export interface DbIntentRow {
  id: string;
  transaction_ref: string;
  idempotency_key: string;
  provider: PaymentProviderId;
  provider_reference: string;
  environment: 'TEST' | 'LIVE';
  is_test: number;
  creator_username: string;
  organisation_id?: string | null;
  project_slug: string | null;
  supporter_user_id: string | null;
  supporter_display_name: string;
  is_anonymous: number;
  note: string;
  frequency: TipFrequency;
  mandate_id: string | null;
  currency: CurrencyCode;
  gross_amount_minor: number;
  provider_fee_minor: number;
  platform_commission_minor: number;
  tax_minor: number;
  creator_net_minor: number;
  status: PaymentIntentStatus;
  failure_reason: string | null;
  verified_with_provider: number;
  display_currency?: string | null;
  conversion_rate_applied?: number | null;
  conversion_fee_minor?: number | null;
  supporter_country?: string | null;
  receipt_access_hash: string;
  created_at: string;
  updated_at: string;
  settled_at: string | null;
}

export function mapIntentRow(
  row: DbIntentRow,
  receiptAccessToken?: string
): PaymentIntentRecord {
  return {
    id: row.id,
    transactionRef: row.transaction_ref,
    idempotencyKey: row.idempotency_key,
    provider: row.provider,
    providerReference: row.provider_reference,
    environment: row.environment,
    isTest: row.is_test === 1,
    creatorUsername: row.creator_username,
    organisationId: row.organisation_id || null,
    projectSlug: row.project_slug,
    supporterUserId: row.supporter_user_id,
    supporterDisplayName: row.is_anonymous === 1 ? 'Anonymous Supporter' : row.supporter_display_name,
    isAnonymous: row.is_anonymous === 1,
    note: row.note,
    frequency: row.frequency,
    mandateId: row.mandate_id,
    currency: row.currency,
    grossAmountMinor: row.gross_amount_minor,
    providerFeeMinor: row.provider_fee_minor,
    platformCommissionMinor: row.platform_commission_minor,
    taxMinor: row.tax_minor,
    creatorNetMinor: row.creator_net_minor,
    status: row.status,
    failureReason: row.failure_reason,
    verifiedWithProvider: row.verified_with_provider === 1,
    displayCurrency: row.display_currency ?? null,
    conversionRateApplied: row.conversion_rate_applied ?? null,
    conversionFeeMinor: row.conversion_fee_minor ?? 0,
    ...(receiptAccessToken ? { receiptAccessToken } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    settledAt: row.settled_at,
  };
}

export function mapReceiptRow(row: {
  id: string;
  receipt_number: string;
  transaction_ref: string;
  intent_id: string;
  provider: PaymentProviderId;
  provider_reference: string;
  is_test: number;
  creator_username: string;
  creator_display_name: string;
  project_slug: string | null;
  supporter_name: string;
  is_anonymous: number;
  frequency: TipFrequency;
  note: string;
  currency: CurrencyCode;
  gross_amount_minor: number;
  provider_fee_minor: number;
  platform_commission_minor: number;
  tax_minor: number;
  creator_net_minor: number;
  display_currency?: string | null;
  conversion_rate_applied?: number | null;
  conversion_fee_minor?: number | null;
  status: PaymentIntentStatus;
  issued_at: string;
}): TipReceipt {
  return {
    id: row.id,
    receiptNumber: row.receipt_number,
    transactionRef: row.transaction_ref,
    intentId: row.intent_id,
    provider: row.provider,
    providerReference: row.provider_reference,
    isTest: row.is_test === 1,
    creatorUsername: row.creator_username,
    creatorDisplayName: row.creator_display_name,
    projectSlug: row.project_slug,
    supporterName: row.is_anonymous === 1 ? 'Anonymous Supporter' : row.supporter_name,
    isAnonymous: row.is_anonymous === 1,
    frequency: row.frequency,
    note: row.note,
    currency: row.currency,
    grossAmountMinor: row.gross_amount_minor,
    providerFeeMinor: row.provider_fee_minor,
    platformCommissionMinor: row.platform_commission_minor,
    taxMinor: row.tax_minor,
    creatorNetMinor: row.creator_net_minor,
    displayCurrency: row.display_currency ?? null,
    conversionRateApplied: row.conversion_rate_applied ?? null,
    conversionFeeMinor: row.conversion_fee_minor ?? 0,
    status: row.status,
    issuedAt: row.issued_at,
  };
}

export function mapBalanceRow(row: {
  creator_username?: string;
  org_id?: string;
  currency: CurrencyCode;
  pending_minor: number;
  available_minor: number;
  reserved_minor: number;
  payout_hold_minor?: number;
  withdrawn_minor: number;
  updated_at: string;
}): CreatorBalanceRecord {
  return {
    creatorUsername: row.creator_username || row.org_id || '',
    currency: row.currency,
    pendingMinor: row.pending_minor,
    availableMinor: row.available_minor,
    reservedMinor: row.reserved_minor,
    payoutHoldMinor: row.payout_hold_minor ?? 0,
    withdrawnMinor: row.withdrawn_minor,
    updatedAt: row.updated_at,
  };
}

export function mapMandateRow(row: {
  id: string;
  supporter_user_id: string;
  creator_username: string;
  project_slug: string | null;
  provider: PaymentProviderId;
  currency: CurrencyCode;
  gross_amount_minor: number;
  frequency: 'monthly';
  is_anonymous: number;
  note: string;
  status: 'active' | 'paused' | 'cancelled';
  is_test: number;
  next_billing_at: string;
  last_billed_at: string | null;
  created_at: string;
  updated_at: string;
}): RecurringMandateRecord {
  return {
    id: row.id,
    supporterUserId: row.supporter_user_id,
    creatorUsername: row.creator_username,
    projectSlug: row.project_slug,
    provider: row.provider,
    currency: row.currency,
    grossAmountMinor: row.gross_amount_minor,
    frequency: row.frequency,
    isAnonymous: row.is_anonymous === 1,
    note: row.note,
    status: row.status,
    isTest: row.is_test === 1,
    nextBillingAt: row.next_billing_at,
    lastBilledAt: row.last_billed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapDisputeRow(row: {
  id: string;
  intent_id: string;
  transaction_ref: string;
  creator_username: string;
  currency: CurrencyCode;
  amount_minor: number;
  reason: string;
  status: 'open' | 'won' | 'lost';
  resolution_notes: string | null;
  is_test: number;
  created_at: string;
  updated_at: string;
}): DisputeRecord {
  return {
    id: row.id,
    intentId: row.intent_id,
    transactionRef: row.transaction_ref,
    creatorUsername: row.creator_username,
    currency: row.currency,
    amountMinor: row.amount_minor,
    reason: row.reason,
    status: row.status,
    resolutionNotes: row.resolution_notes,
    isTest: row.is_test === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapNotificationRow(row: {
  id: string;
  creator_username: string;
  type: CreatorNotification['type'];
  title: string;
  message: string;
  transaction_ref: string | null;
  is_test: number;
  is_read: number;
  created_at: string;
}): CreatorNotification {
  return {
    id: row.id,
    creatorUsername: row.creator_username,
    type: row.type,
    title: row.title,
    message: row.message,
    transactionRef: row.transaction_ref,
    isTest: row.is_test === 1,
    isRead: row.is_read === 1,
    createdAt: row.created_at,
  };
}

export function mapProviderEventRow(row: {
  id: string;
  provider: PaymentProviderId;
  event_id: string;
  event_type: string;
  provider_reference: string | null;
  signature_verified: number;
  processing_status: ProviderEventLog['processingStatus'];
  detail: string;
  created_at: string;
}): ProviderEventLog {
  return {
    id: row.id,
    provider: row.provider,
    eventId: row.event_id,
    eventType: row.event_type,
    providerReference: row.provider_reference,
    signatureVerified: row.signature_verified === 1,
    processingStatus: row.processing_status,
    detail: row.detail,
    createdAt: row.created_at,
  };
}

// ============================================================================
// DOUBLE-ENTRY LEDGER ENGINE (IMMUTABLE TRANSACTIONS & REVERSALS)
// ============================================================================

interface LedgerLineInput {
  accountCode: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
}

function formatMoneyForNotice(currency: CurrencyCode, amountMinor: number): string {
  const cfg = SUPPORTED_CURRENCIES[currency];
  if (!cfg) {
    return `${(amountMinor / 100).toFixed(2)} ${currency}`;
  }
  return `${cfg.symbol}${(amountMinor / cfg.minorUnitsPerMajor).toFixed(2)} ${currency}`;
}

function ensureBalanceRow(db: TipstarsDb, creatorUsername: string, currency: CurrencyCode, now: string): void {
  db.raw
    .prepare(
      `INSERT OR IGNORE INTO creator_balances
       (creator_username, currency, pending_minor, available_minor, reserved_minor, payout_hold_minor, withdrawn_minor, updated_at)
       VALUES (?, ?, 0, 0, 0, 0, 0, ?)`
    )
    .run(creatorUsername, currency, now);
}

function ensureOrgBalanceRow(db: TipstarsDb, orgId: string, currency: CurrencyCode, now: string): void {
  db.raw
    .prepare(
      `INSERT OR IGNORE INTO organisation_balances
       (org_id, currency, pending_minor, available_minor, reserved_minor, payout_hold_minor, withdrawn_minor, updated_at)
       VALUES (?, ?, 0, 0, 0, 0, 0, ?)`
    )
    .run(orgId, currency, now);
}

function resolveIntentLedgerTarget(intentRow: { creator_username: string; organisation_id?: string | null }) {
  if (intentRow.organisation_id) {
    return {
      ownerType: 'organisation' as const,
      ownerId: intentRow.organisation_id,
      prefix: 'ORG',
      table: 'organisation_balances' as const,
      idCol: 'org_id' as const,
    };
  }
  return {
    ownerType: 'creator' as const,
    ownerId: intentRow.creator_username,
    prefix: 'CREATOR',
    table: 'creator_balances' as const,
    idCol: 'creator_username' as const,
  };
}

function insertBalancedTransaction(
  db: TipstarsDb,
  params: {
    entryType: LedgerTransactionRecord['entryType'];
    currency: CurrencyCode;
    creatorUsername: string | null;
    organisationId?: string | null;
    intentId: string | null;
    reversesTransactionId?: string | null;
    description: string;
    isTest: boolean;
    lines: LedgerLineInput[];
    createdAt: string;
  }
): string {
  const nonZeroLines = params.lines.filter((l) => l.amountMinor > 0);
  if (nonZeroLines.length < 2) {
    throw new PaymentDomainError(500, 'Double-entry transaction requires at least two non-zero lines.');
  }
  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of nonZeroLines) {
    if (!Number.isInteger(line.amountMinor) || line.amountMinor <= 0) {
      throw new PaymentDomainError(500, 'Ledger line amount must be a positive integer.');
    }
    if (line.direction === 'debit') totalDebit += line.amountMinor;
    else totalCredit += line.amountMinor;
  }
  if (totalDebit !== totalCredit || totalDebit <= 0) {
    throw new PaymentDomainError(
      500,
      `Unbalanced ledger transaction rejected (debit=${totalDebit}, credit=${totalCredit}).`
    );
  }

  const txId = `ltx-${crypto.randomUUID()}`;
  const reference = `LDG-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  db.raw
    .prepare(
      `INSERT INTO ledger_transactions
       (id, reference, entry_type, currency, creator_username, organisation_id, intent_id, reverses_transaction_id, description, is_test, total_debit_minor, total_credit_minor, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      txId,
      reference,
      params.entryType,
      params.currency,
      params.creatorUsername,
      params.organisationId || null,
      params.intentId,
      params.reversesTransactionId || null,
      params.description,
      params.isTest ? 1 : 0,
      totalDebit,
      totalCredit,
      params.createdAt
    );

  const insertLine = db.raw.prepare(
    `INSERT INTO ledger_entries (id, transaction_id, account_code, currency, direction, amount_minor, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const line of nonZeroLines) {
    insertLine.run(
      `lent-${crypto.randomUUID()}`,
      txId,
      line.accountCode,
      params.currency,
      line.direction,
      line.amountMinor,
      params.createdAt
    );
  }

  return txId;
}

function postTipSettlementInTx(
  db: TipstarsDb,
  params: { intentId: string; verifiedFeeMinor?: number }
): { intent: PaymentIntentRecord; receipt: TipReceipt; alreadySettled: boolean } {
  const intentRow = db.raw
    .prepare('SELECT * FROM payment_intents WHERE id = ?')
    .get(params.intentId) as unknown as DbIntentRow | undefined;

    if (!intentRow) {
      throw new PaymentDomainError(404, 'Payment intent not found.');
    }

    if (
      intentRow.status === 'succeeded' ||
      intentRow.status === 'refunded' ||
      intentRow.status === 'disputed'
    ) {
      const existingReceipt = db.raw
        .prepare('SELECT * FROM tip_receipts WHERE intent_id = ?')
        .get(intentRow.id) as any;
      return {
        intent: mapIntentRow(intentRow),
        receipt: mapReceiptRow(existingReceipt),
        alreadySettled: true,
      };
    }

    const config = getPlatformFinancialConfig(db);
    const now = new Date().toISOString();
    const creatorRow = db.raw
      .prepare('SELECT display_name, public_support_activity_enabled FROM creators WHERE username = ?')
      .get(intentRow.creator_username) as
      | { display_name: string; public_support_activity_enabled: number }
      | undefined;
    const creatorDisplayName = creatorRow?.display_name || `@${intentRow.creator_username}`;
    const holdPending = config.holdNewTipsPending;
    const target = resolveIntentLedgerTarget(intentRow);
    const targetRecipientAccount = holdPending
      ? `${target.prefix}_PENDING:${target.ownerId}`
      : `${target.prefix}_AVAILABLE:${target.ownerId}`;

    // 1. Update intent status atomically
    db.raw
      .prepare(
        `UPDATE payment_intents
         SET status = 'succeeded', verified_with_provider = 1, settled_at = ?, updated_at = ?
         WHERE id = ? AND status IN ('requires_payment', 'processing')`
      )
      .run(now, now, intentRow.id);

    // 2. Post balanced double-entry ledger transaction
    const lines: LedgerLineInput[] = [
      {
        accountCode: `CLEARING:PROVIDER:${intentRow.provider}`,
        direction: 'debit',
        amountMinor: intentRow.gross_amount_minor,
      },
      {
        accountCode: targetRecipientAccount,
        direction: 'credit',
        amountMinor: intentRow.creator_net_minor,
      },
    ];
    if (intentRow.provider_fee_minor > 0) {
      lines.push({
        accountCode: 'PAYABLE:PROVIDER_FEE',
        direction: 'credit',
        amountMinor: intentRow.provider_fee_minor,
      });
    }
    if (intentRow.platform_commission_minor > 0) {
      lines.push({
        accountCode: 'REVENUE:PLATFORM_COMMISSION',
        direction: 'credit',
        amountMinor: intentRow.platform_commission_minor,
      });
    }
    if (intentRow.tax_minor > 0) {
      lines.push({
        accountCode: 'LIABILITY:TAX_PAYABLE',
        direction: 'credit',
        amountMinor: intentRow.tax_minor,
      });
    }

    insertBalancedTransaction(db, {
      entryType: 'tip_settlement',
      currency: intentRow.currency,
      creatorUsername: intentRow.creator_username,
      organisationId: intentRow.organisation_id || null,
      intentId: intentRow.id,
      description: `${intentRow.is_test ? '[TEST] ' : ''}Tip settlement ${intentRow.transaction_ref} for ${
        target.ownerType === 'organisation' ? `org:${target.ownerId}` : `@${intentRow.creator_username}`
      }`,
      isTest: intentRow.is_test === 1,
      lines,
      createdAt: now,
    });

    // 3. Update creator or organisation balance
    if (target.ownerType === 'organisation') {
      ensureOrgBalanceRow(db, target.ownerId, intentRow.currency, now);
      if (holdPending) {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET pending_minor = pending_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET available_minor = available_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      }
    } else {
      ensureBalanceRow(db, intentRow.creator_username, intentRow.currency, now);
      if (holdPending) {
        db.raw
          .prepare(
            `UPDATE creator_balances
             SET pending_minor = pending_minor + ?, updated_at = ?
             WHERE creator_username = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, intentRow.creator_username, intentRow.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE creator_balances
             SET available_minor = available_minor + ?, updated_at = ?
             WHERE creator_username = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, intentRow.creator_username, intentRow.currency);
      }
    }

    // 4. Issue supporter receipt (preserving original currency and explicit conversion metadata)
    const receiptId = `rcpt-${crypto.randomUUID()}`;
    const receiptNumber = `RCPT-${intentRow.transaction_ref.replace(/^TS-/, '')}`;
    db.raw
      .prepare(
        `INSERT INTO tip_receipts
         (id, receipt_number, transaction_ref, intent_id, provider, provider_reference, is_test, creator_username, creator_display_name, project_slug, supporter_name, is_anonymous, frequency, note, currency, gross_amount_minor, provider_fee_minor, platform_commission_minor, tax_minor, creator_net_minor, display_currency, conversion_rate_applied, conversion_fee_minor, status, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'succeeded', ?)`
      )
      .run(
        receiptId,
        receiptNumber,
        intentRow.transaction_ref,
        intentRow.id,
        intentRow.provider,
        intentRow.provider_reference,
        intentRow.is_test,
        intentRow.creator_username,
        creatorDisplayName,
        intentRow.project_slug,
        intentRow.is_anonymous === 1 ? 'Anonymous Supporter' : intentRow.supporter_display_name,
        intentRow.is_anonymous,
        intentRow.frequency,
        intentRow.note,
        intentRow.currency,
        intentRow.gross_amount_minor,
        intentRow.provider_fee_minor,
        intentRow.platform_commission_minor,
        intentRow.tax_minor,
        intentRow.creator_net_minor,
        intentRow.display_currency ?? null,
        intentRow.conversion_rate_applied ?? null,
        intentRow.conversion_fee_minor ?? 0,
        now
      );

    // 5. Create creator & supporter notifications
    const publicAttribution =
      intentRow.is_anonymous === 1 ? 'An anonymous supporter' : intentRow.supporter_display_name;
    const netText = formatMoneyForNotice(intentRow.currency, intentRow.creator_net_minor);
    const grossText = formatMoneyForNotice(intentRow.currency, intentRow.gross_amount_minor);
    const testPrefix = intentRow.is_test === 1 ? '[TEST TRANSACTION] ' : '';

    db.raw
      .prepare(
        `INSERT INTO creator_notifications
         (id, creator_username, type, title, message, transaction_ref, is_test, is_read, created_at)
         VALUES (?, ?, 'tip_received', ?, ?, ?, ?, 0, ?)`
      )
      .run(
        `ntf-${crypto.randomUUID()}`,
        intentRow.creator_username,
        `${testPrefix}New tip received (${netText} net)`,
        `${publicAttribution} sent a ${grossText} tip (${netText} net after fees)${
          intentRow.note ? ` — "${intentRow.note}"` : ''
        }.`,
        intentRow.transaction_ref,
        intentRow.is_test,
        now
      );

    if (intentRow.supporter_user_id) {
      db.raw
        .prepare(
          `INSERT INTO user_notifications
           (id, user_id, type, title, message, reference, is_test, is_read, created_at)
           VALUES (?, ?, 'receipt_issued', ?, ?, ?, ?, 0, ?)`
        )
        .run(
          `untf-${crypto.randomUUID()}`,
          intentRow.supporter_user_id,
          `${testPrefix}Receipt ${receiptNumber} issued`,
          `Your ${grossText} tip to ${creatorDisplayName} (@${intentRow.creator_username}) succeeded.`,
          intentRow.transaction_ref,
          intentRow.is_test,
          now
        );
    }

    // 6. Advance recurring mandate if applicable
    if (intentRow.mandate_id) {
      const nextDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      db.raw
        .prepare(
          `UPDATE recurring_mandates
           SET last_billed_at = ?, next_billing_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(now, nextDate, now, intentRow.mandate_id);
    }

    // 7. Update project public support activity if publicly permitted & non-anonymous
    if (
      intentRow.project_slug &&
      intentRow.is_anonymous === 0 &&
      creatorRow?.public_support_activity_enabled === 1
    ) {
      const proj = db.raw
        .prepare(
          'SELECT id, public_support_activity_permitted, public_support_activity_json FROM projects WHERE slug = ?'
        )
        .get(intentRow.project_slug) as
        | {
            id: string;
            public_support_activity_permitted: number;
            public_support_activity_json: string;
          }
        | undefined;
      if (proj && proj.public_support_activity_permitted === 1) {
        let list: Array<{ id: string; supporterName: string; note: string; createdAt: string }> = [];
        try {
          list = JSON.parse(proj.public_support_activity_json || '[]');
        } catch {
          list = [];
        }
        list.unshift({
          id: intentRow.transaction_ref,
          supporterName: intentRow.supporter_display_name,
          note: intentRow.note || `Supported with ${grossText}${intentRow.is_test === 1 ? ' (TEST)' : ''}`,
          createdAt: now,
        });
        db.raw
          .prepare('UPDATE projects SET public_support_activity_json = ? WHERE id = ?')
          .run(JSON.stringify(list.slice(0, 50)), proj.id);
      }
    }

    const updatedIntent = db.raw
      .prepare('SELECT * FROM payment_intents WHERE id = ?')
      .get(intentRow.id) as unknown as DbIntentRow;
    const createdReceipt = db.raw
      .prepare('SELECT * FROM tip_receipts WHERE id = ?')
      .get(receiptId) as any;

  return {
    intent: mapIntentRow(updatedIntent),
    receipt: mapReceiptRow(createdReceipt),
    alreadySettled: false,
  };
}

export function postTipSettlement(
  db: TipstarsDb,
  params: { intentId: string; verifiedFeeMinor?: number }
): { intent: PaymentIntentRecord; receipt: TipReceipt; alreadySettled: boolean } {
  return runDbTransaction(db, () => postTipSettlementInTx(db, params));
}

function markPaymentIntentFailedInTx(
  db: TipstarsDb,
  params: { intentId: string; failureReason: string }
): PaymentIntentRecord {
  const intentRow = db.raw
    .prepare('SELECT * FROM payment_intents WHERE id = ?')
    .get(params.intentId) as unknown as DbIntentRow | undefined;
  if (!intentRow) {
    throw new PaymentDomainError(404, 'Payment intent not found.');
  }
  if (intentRow.status === 'succeeded' || intentRow.status === 'refunded' || intentRow.status === 'disputed') {
    throw new PaymentDomainError(409, 'Settled payment intent cannot be marked failed.');
  }
  const now = new Date().toISOString();
  db.raw
    .prepare(
      `UPDATE payment_intents
       SET status = 'failed', failure_reason = ?, verified_with_provider = 0, updated_at = ?
       WHERE id = ?`
    )
    .run(params.failureReason.slice(0, 240), now, intentRow.id);

  const updated = db.raw
    .prepare('SELECT * FROM payment_intents WHERE id = ?')
    .get(intentRow.id) as unknown as DbIntentRow;
  return mapIntentRow(updated);
}

export function markPaymentIntentFailed(
  db: TipstarsDb,
  params: { intentId: string; failureReason: string }
): PaymentIntentRecord {
  return runDbTransaction(db, () => markPaymentIntentFailedInTx(db, params));
}

export function postTipRefund(
  db: TipstarsDb,
  params: { intentId: string; reason: string }
): { intent: PaymentIntentRecord; reversalTransactionId: string } {
  return runDbTransaction(db, () => {
    const intentRow = db.raw
      .prepare('SELECT * FROM payment_intents WHERE id = ?')
      .get(params.intentId) as unknown as DbIntentRow | undefined;
    if (!intentRow) {
      throw new PaymentDomainError(404, 'Payment intent not found.');
    }
    if (intentRow.status === 'refunded') {
      throw new PaymentDomainError(409, 'This payment has already been refunded.');
    }
    if (intentRow.status !== 'succeeded') {
      throw new PaymentDomainError(400, `Cannot refund a payment with status '${intentRow.status}'.`);
    }

    const originalTx = db.raw
      .prepare(
        "SELECT id FROM ledger_transactions WHERE intent_id = ? AND entry_type = 'tip_settlement'"
      )
      .get(intentRow.id) as { id: string } | undefined;
    if (!originalTx) {
      throw new PaymentDomainError(500, 'Original settlement ledger transaction not found.');
    }

    const target = resolveIntentLedgerTarget(intentRow);
    const settlementCreditLine = db.raw
      .prepare(
        `SELECT account_code FROM ledger_entries WHERE transaction_id = ? AND direction = 'credit' AND account_code LIKE '${target.prefix}_%'`
      )
      .get(originalTx.id) as { account_code: string } | undefined;

    const balRow =
      target.ownerType === 'organisation'
        ? (db.raw
            .prepare('SELECT * FROM organisation_balances WHERE org_id = ? AND currency = ?')
            .get(target.ownerId, intentRow.currency) as
            | { available_minor: number; pending_minor: number }
            | undefined)
        : (db.raw
            .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
            .get(target.ownerId, intentRow.currency) as
            | { available_minor: number; pending_minor: number }
            | undefined);

    if (!balRow) {
      throw new PaymentDomainError(409, 'Recipient balance record missing for refund reversal.');
    }

    // Prefer debiting available_minor; fallback to pending_minor if original credit landed in pending and hasn't cleared
    let recipientSourceAccount = `${target.prefix}_AVAILABLE:${target.ownerId}`;
    let deductColumn: 'available_minor' | 'pending_minor' = 'available_minor';

    if (
      settlementCreditLine?.account_code.startsWith(`${target.prefix}_PENDING:`) &&
      balRow.pending_minor >= intentRow.creator_net_minor
    ) {
      recipientSourceAccount = `${target.prefix}_PENDING:${target.ownerId}`;
      deductColumn = 'pending_minor';
    } else if (balRow.available_minor >= intentRow.creator_net_minor) {
      recipientSourceAccount = `${target.prefix}_AVAILABLE:${target.ownerId}`;
      deductColumn = 'available_minor';
    } else if (balRow.pending_minor >= intentRow.creator_net_minor) {
      recipientSourceAccount = `${target.prefix}_PENDING:${target.ownerId}`;
      deductColumn = 'pending_minor';
    } else {
      throw new PaymentDomainError(
        409,
        'Insufficient available or pending recipient balance to process this refund reversal.'
      );
    }

    const now = new Date().toISOString();
    const lines: LedgerLineInput[] = [
      {
        accountCode: recipientSourceAccount,
        direction: 'debit',
        amountMinor: intentRow.creator_net_minor,
      },
      {
        accountCode: `CLEARING:PROVIDER:${intentRow.provider}`,
        direction: 'credit',
        amountMinor: intentRow.gross_amount_minor,
      },
    ];
    if (intentRow.provider_fee_minor > 0) {
      lines.push({
        accountCode: 'PAYABLE:PROVIDER_FEE',
        direction: 'debit',
        amountMinor: intentRow.provider_fee_minor,
      });
    }
    if (intentRow.platform_commission_minor > 0) {
      lines.push({
        accountCode: 'REVENUE:PLATFORM_COMMISSION',
        direction: 'debit',
        amountMinor: intentRow.platform_commission_minor,
      });
    }
    if (intentRow.tax_minor > 0) {
      lines.push({
        accountCode: 'LIABILITY:TAX_PAYABLE',
        direction: 'debit',
        amountMinor: intentRow.tax_minor,
      });
    }

    const reversalTransactionId = insertBalancedTransaction(db, {
      entryType: 'tip_refund',
      currency: intentRow.currency,
      creatorUsername: intentRow.creator_username,
      organisationId: intentRow.organisation_id || null,
      intentId: intentRow.id,
      reversesTransactionId: originalTx.id,
      description: `${intentRow.is_test ? '[TEST] ' : ''}Refund reversal for ${intentRow.transaction_ref}: ${params.reason}`,
      isTest: intentRow.is_test === 1,
      lines,
      createdAt: now,
    });

    if (target.ownerType === 'organisation') {
      if (deductColumn === 'available_minor') {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET available_minor = available_minor - ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET pending_minor = pending_minor - ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      }
    } else if (deductColumn === 'available_minor') {
      db.raw
        .prepare(
          `UPDATE creator_balances
           SET available_minor = available_minor - ?, updated_at = ?
           WHERE creator_username = ? AND currency = ?`
        )
        .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
    } else {
      db.raw
        .prepare(
          `UPDATE creator_balances
           SET pending_minor = pending_minor - ?, updated_at = ?
           WHERE creator_username = ? AND currency = ?`
        )
        .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
    }

    db.raw
      .prepare(`UPDATE payment_intents SET status = 'refunded', updated_at = ? WHERE id = ?`)
      .run(now, intentRow.id);
    db.raw
      .prepare(`UPDATE tip_receipts SET status = 'refunded' WHERE intent_id = ?`)
      .run(intentRow.id);

    if (intentRow.provider === 'simulated_test') {
      ensureProviderSimulationTable(db);
      db.raw
        .prepare(
          "UPDATE simulated_provider_transactions SET status = 'refunded', updated_at = ? WHERE provider_reference = ?"
        )
        .run(now, intentRow.provider_reference);
    }

    const netText = formatMoneyForNotice(intentRow.currency, intentRow.creator_net_minor);
    db.raw
      .prepare(
        `INSERT INTO creator_notifications
         (id, creator_username, type, title, message, transaction_ref, is_test, is_read, created_at)
         VALUES (?, ?, 'tip_refunded', ?, ?, ?, ?, 0, ?)`
      )
      .run(
        `ntf-${crypto.randomUUID()}`,
        intentRow.creator_username,
        `${intentRow.is_test ? '[TEST TRANSACTION] ' : ''}Tip refunded (${netText} reversed)`,
        `Transaction ${intentRow.transaction_ref} was refunded (${params.reason}). Ledger reversal entry posted.`,
        intentRow.transaction_ref,
        intentRow.is_test,
        now
      );

    const updated = db.raw
      .prepare('SELECT * FROM payment_intents WHERE id = ?')
      .get(intentRow.id) as unknown as DbIntentRow;

    return {
      intent: mapIntentRow(updated),
      reversalTransactionId,
    };
  });
}

export function openTipDispute(
  db: TipstarsDb,
  params: { intentId: string; reason: string }
): DisputeRecord {
  return runDbTransaction(db, () => {
    const intentRow = db.raw
      .prepare('SELECT * FROM payment_intents WHERE id = ?')
      .get(params.intentId) as unknown as DbIntentRow | undefined;
    if (!intentRow) {
      throw new PaymentDomainError(404, 'Payment intent not found.');
    }
    if (intentRow.status !== 'succeeded') {
      throw new PaymentDomainError(400, `Only succeeded tips can be disputed (current: ${intentRow.status}).`);
    }

    const target = resolveIntentLedgerTarget(intentRow);
    const balRow =
      target.ownerType === 'organisation'
        ? (db.raw
            .prepare('SELECT * FROM organisation_balances WHERE org_id = ? AND currency = ?')
            .get(target.ownerId, intentRow.currency) as
            | { available_minor: number; pending_minor: number }
            | undefined)
        : (db.raw
            .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
            .get(target.ownerId, intentRow.currency) as
            | { available_minor: number; pending_minor: number }
            | undefined);

    if (!balRow) {
      throw new PaymentDomainError(409, 'Recipient balance record missing.');
    }

    let sourceAccount = `${target.prefix}_AVAILABLE:${target.ownerId}`;
    let deductColumn: 'available_minor' | 'pending_minor' = 'available_minor';
    if (balRow.available_minor >= intentRow.creator_net_minor) {
      sourceAccount = `${target.prefix}_AVAILABLE:${target.ownerId}`;
      deductColumn = 'available_minor';
    } else if (balRow.pending_minor >= intentRow.creator_net_minor) {
      sourceAccount = `${target.prefix}_PENDING:${target.ownerId}`;
      deductColumn = 'pending_minor';
    } else {
      throw new PaymentDomainError(
        409,
        'Insufficient recipient balance to place dispute reserve.'
      );
    }

    const now = new Date().toISOString();
    const disputeId = `dsp-${crypto.randomUUID()}`;

    db.raw
      .prepare(
        `INSERT INTO disputes
         (id, intent_id, transaction_ref, creator_username, currency, amount_minor, reason, status, resolution_notes, is_test, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?, ?)`
      )
      .run(
        disputeId,
        intentRow.id,
        intentRow.transaction_ref,
        intentRow.creator_username,
        intentRow.currency,
        intentRow.creator_net_minor,
        params.reason.trim().slice(0, 400),
        intentRow.is_test,
        now,
        now
      );

    insertBalancedTransaction(db, {
      entryType: 'dispute_reserve',
      currency: intentRow.currency,
      creatorUsername: intentRow.creator_username,
      organisationId: intentRow.organisation_id || null,
      intentId: intentRow.id,
      description: `${intentRow.is_test ? '[TEST] ' : ''}Dispute reserve for ${intentRow.transaction_ref}`,
      isTest: intentRow.is_test === 1,
      lines: [
        {
          accountCode: sourceAccount,
          direction: 'debit',
          amountMinor: intentRow.creator_net_minor,
        },
        {
          accountCode: `${target.prefix}_RESERVED:${target.ownerId}`,
          direction: 'credit',
          amountMinor: intentRow.creator_net_minor,
        },
      ],
      createdAt: now,
    });

    if (target.ownerType === 'organisation') {
      if (deductColumn === 'available_minor') {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET available_minor = available_minor - ?, reserved_minor = reserved_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET pending_minor = pending_minor - ?, reserved_minor = reserved_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      }
    } else if (deductColumn === 'available_minor') {
      db.raw
        .prepare(
          `UPDATE creator_balances
           SET available_minor = available_minor - ?, reserved_minor = reserved_minor + ?, updated_at = ?
           WHERE creator_username = ? AND currency = ?`
        )
        .run(intentRow.creator_net_minor, intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
    } else {
      db.raw
        .prepare(
          `UPDATE creator_balances
           SET pending_minor = pending_minor - ?, reserved_minor = reserved_minor + ?, updated_at = ?
           WHERE creator_username = ? AND currency = ?`
        )
        .run(intentRow.creator_net_minor, intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
    }

    db.raw
      .prepare("UPDATE payment_intents SET status = 'disputed', updated_at = ? WHERE id = ?")
      .run(now, intentRow.id);
    db.raw
      .prepare("UPDATE tip_receipts SET status = 'disputed' WHERE intent_id = ?")
      .run(intentRow.id);

    const netText = formatMoneyForNotice(intentRow.currency, intentRow.creator_net_minor);
    db.raw
      .prepare(
        `INSERT INTO creator_notifications
         (id, creator_username, type, title, message, transaction_ref, is_test, is_read, created_at)
         VALUES (?, ?, 'dispute_opened', ?, ?, ?, ?, 0, ?)`
      )
      .run(
        `ntf-${crypto.randomUUID()}`,
        intentRow.creator_username,
        `${intentRow.is_test ? '[TEST TRANSACTION] ' : ''}Dispute opened (${netText} reserved)`,
        `${netText} from ${intentRow.transaction_ref} has been placed in reserved balance pending review (${params.reason}).`,
        intentRow.transaction_ref,
        intentRow.is_test,
        now
      );

    const row = db.raw.prepare('SELECT * FROM disputes WHERE id = ?').get(disputeId) as any;
    return mapDisputeRow(row);
  });
}

export function resolveTipDispute(
  db: TipstarsDb,
  params: { disputeId: string; outcome: 'won' | 'lost'; resolutionNotes?: string }
): DisputeRecord {
  return runDbTransaction(db, () => {
    const disputeRow = db.raw
      .prepare('SELECT * FROM disputes WHERE id = ?')
      .get(params.disputeId) as any;
    if (!disputeRow) {
      throw new PaymentDomainError(404, 'Dispute not found.');
    }
    if (disputeRow.status !== 'open') {
      throw new PaymentDomainError(409, `Dispute is already resolved (${disputeRow.status}).`);
    }

    const intentRow = db.raw
      .prepare('SELECT * FROM payment_intents WHERE id = ?')
      .get(disputeRow.intent_id) as unknown as DbIntentRow;
    const originalTx = db.raw
      .prepare(
        "SELECT id FROM ledger_transactions WHERE intent_id = ? AND entry_type = 'tip_settlement'"
      )
      .get(intentRow.id) as { id: string } | undefined;

    const target = resolveIntentLedgerTarget(intentRow);
    const now = new Date().toISOString();
    const notes = params.resolutionNotes?.trim().slice(0, 400) || null;

    if (params.outcome === 'won') {
      insertBalancedTransaction(db, {
        entryType: 'dispute_release',
        currency: intentRow.currency,
        creatorUsername: intentRow.creator_username,
        organisationId: intentRow.organisation_id || null,
        intentId: intentRow.id,
        description: `${intentRow.is_test ? '[TEST] ' : ''}Dispute won — release reserve for ${intentRow.transaction_ref}`,
        isTest: intentRow.is_test === 1,
        lines: [
          {
            accountCode: `${target.prefix}_RESERVED:${target.ownerId}`,
            direction: 'debit',
            amountMinor: intentRow.creator_net_minor,
          },
          {
            accountCode: `${target.prefix}_AVAILABLE:${target.ownerId}`,
            direction: 'credit',
            amountMinor: intentRow.creator_net_minor,
          },
        ],
        createdAt: now,
      });

      if (target.ownerType === 'organisation') {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET reserved_minor = reserved_minor - ?, available_minor = available_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(
            intentRow.creator_net_minor,
            intentRow.creator_net_minor,
            now,
            target.ownerId,
            intentRow.currency
          );
      } else {
        db.raw
          .prepare(
            `UPDATE creator_balances
             SET reserved_minor = reserved_minor - ?, available_minor = available_minor + ?, updated_at = ?
             WHERE creator_username = ? AND currency = ?`
          )
          .run(
            intentRow.creator_net_minor,
            intentRow.creator_net_minor,
            now,
            target.ownerId,
            intentRow.currency
          );
      }

      db.raw
        .prepare("UPDATE payment_intents SET status = 'succeeded', updated_at = ? WHERE id = ?")
        .run(now, intentRow.id);
      db.raw
        .prepare("UPDATE tip_receipts SET status = 'succeeded' WHERE intent_id = ?")
        .run(intentRow.id);
    } else {
      const lines: LedgerLineInput[] = [
        {
          accountCode: `${target.prefix}_RESERVED:${target.ownerId}`,
          direction: 'debit',
          amountMinor: intentRow.creator_net_minor,
        },
        {
          accountCode: `CLEARING:PROVIDER:${intentRow.provider}`,
          direction: 'credit',
          amountMinor: intentRow.gross_amount_minor,
        },
      ];
      if (intentRow.provider_fee_minor > 0) {
        lines.push({
          accountCode: 'PAYABLE:PROVIDER_FEE',
          direction: 'debit',
          amountMinor: intentRow.provider_fee_minor,
        });
      }
      if (intentRow.platform_commission_minor > 0) {
        lines.push({
          accountCode: 'REVENUE:PLATFORM_COMMISSION',
          direction: 'debit',
          amountMinor: intentRow.platform_commission_minor,
        });
      }
      if (intentRow.tax_minor > 0) {
        lines.push({
          accountCode: 'LIABILITY:TAX_PAYABLE',
          direction: 'debit',
          amountMinor: intentRow.tax_minor,
        });
      }

      insertBalancedTransaction(db, {
        entryType: 'dispute_loss_reversal',
        currency: intentRow.currency,
        creatorUsername: intentRow.creator_username,
        organisationId: intentRow.organisation_id || null,
        intentId: intentRow.id,
        reversesTransactionId: originalTx?.id || null,
        description: `${intentRow.is_test ? '[TEST] ' : ''}Dispute lost — reversal for ${intentRow.transaction_ref}`,
        isTest: intentRow.is_test === 1,
        lines,
        createdAt: now,
      });

      if (target.ownerType === 'organisation') {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET reserved_minor = reserved_minor - ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE creator_balances
             SET reserved_minor = reserved_minor - ?, updated_at = ?
             WHERE creator_username = ? AND currency = ?`
          )
          .run(intentRow.creator_net_minor, now, target.ownerId, intentRow.currency);
      }

      db.raw
        .prepare("UPDATE payment_intents SET status = 'refunded', updated_at = ? WHERE id = ?")
        .run(now, intentRow.id);
      db.raw
        .prepare("UPDATE tip_receipts SET status = 'refunded' WHERE intent_id = ?")
        .run(intentRow.id);
    }

    db.raw
      .prepare('UPDATE disputes SET status = ?, resolution_notes = ?, updated_at = ? WHERE id = ?')
      .run(params.outcome, notes, now, disputeRow.id);

    const netText = formatMoneyForNotice(intentRow.currency, intentRow.creator_net_minor);
    db.raw
      .prepare(
        `INSERT INTO creator_notifications
         (id, creator_username, type, title, message, transaction_ref, is_test, is_read, created_at)
         VALUES (?, ?, 'dispute_resolved', ?, ?, ?, ?, 0, ?)`
      )
      .run(
        `ntf-${crypto.randomUUID()}`,
        intentRow.creator_username,
        `${intentRow.is_test ? '[TEST TRANSACTION] ' : ''}Dispute ${params.outcome.toUpperCase()} (${netText})`,
        params.outcome === 'won'
          ? `Dispute on ${intentRow.transaction_ref} resolved in your favor. ${netText} released to available balance.`
          : `Dispute on ${intentRow.transaction_ref} was lost. ${netText} reversed from reserved balance.`,
        intentRow.transaction_ref,
        intentRow.is_test,
        now
      );

    const updated = db.raw.prepare('SELECT * FROM disputes WHERE id = ?').get(disputeRow.id) as any;
    return mapDisputeRow(updated);
  });
}

export function clearCreatorPendingBalance(
  db: TipstarsDb,
  params: { creatorUsername: string; organisationId?: string; currency: CurrencyCode; amountMinor?: number }
): CreatorBalanceRecord {
  return runDbTransaction(db, () => {
    const isOrg = Boolean(params.organisationId);
    const ownerId = params.organisationId || params.creatorUsername;
    const prefix = isOrg ? 'ORG' : 'CREATOR';
    const bal = isOrg
      ? (db.raw
          .prepare('SELECT * FROM organisation_balances WHERE org_id = ? AND currency = ?')
          .get(ownerId, params.currency) as any)
      : (db.raw
          .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
          .get(ownerId, params.currency) as any);
    if (!bal || bal.pending_minor <= 0) {
      throw new PaymentDomainError(400, 'No pending balance available to clear.');
    }
    const moveMinor = params.amountMinor ?? bal.pending_minor;
    if (!Number.isInteger(moveMinor) || moveMinor <= 0 || moveMinor > bal.pending_minor) {
      throw new PaymentDomainError(400, 'Invalid pending amount to clear.');
    }
    const now = new Date().toISOString();
    insertBalancedTransaction(db, {
      entryType: 'pending_clear',
      currency: params.currency,
      creatorUsername: isOrg ? null : ownerId,
      organisationId: isOrg ? ownerId : null,
      intentId: null,
      description: `Clear pending balance to available for ${isOrg ? `org:${ownerId}` : `@${ownerId}`}`,
      isTest: true,
      lines: [
        {
          accountCode: `${prefix}_PENDING:${ownerId}`,
          direction: 'debit',
          amountMinor: moveMinor,
        },
        {
          accountCode: `${prefix}_AVAILABLE:${ownerId}`,
          direction: 'credit',
          amountMinor: moveMinor,
        },
      ],
      createdAt: now,
    });
    if (isOrg) {
      db.raw
        .prepare(
          `UPDATE organisation_balances
           SET pending_minor = pending_minor - ?, available_minor = available_minor + ?, updated_at = ?
           WHERE org_id = ? AND currency = ?`
        )
        .run(moveMinor, moveMinor, now, ownerId, params.currency);
      const updated = db.raw
        .prepare('SELECT * FROM organisation_balances WHERE org_id = ? AND currency = ?')
        .get(ownerId, params.currency) as any;
      return mapBalanceRow(updated);
    }
    db.raw
      .prepare(
        `UPDATE creator_balances
         SET pending_minor = pending_minor - ?, available_minor = available_minor + ?, updated_at = ?
         WHERE creator_username = ? AND currency = ?`
      )
      .run(moveMinor, moveMinor, now, ownerId, params.currency);

    const updated = db.raw
      .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
      .get(ownerId, params.currency) as any;
    return mapBalanceRow(updated);
  });
}

export function recordCreatorWithdrawal(
  db: TipstarsDb,
  params: { creatorUsername: string; currency: CurrencyCode; amountMinor: number; referenceNote?: string }
): CreatorBalanceRecord {
  return runDbTransaction(db, () => {
    const bal = db.raw
      .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
      .get(params.creatorUsername, params.currency) as any;
    if (!bal || !Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
      throw new PaymentDomainError(400, 'Withdrawal amount must be a positive integer.');
    }
    if (bal.available_minor < params.amountMinor) {
      throw new PaymentDomainError(409, 'Insufficient available balance for withdrawal.');
    }
    const now = new Date().toISOString();
    insertBalancedTransaction(db, {
      entryType: 'creator_withdrawal',
      currency: params.currency,
      creatorUsername: params.creatorUsername,
      intentId: null,
      description: `Creator withdrawal for @${params.creatorUsername}${
        params.referenceNote ? ` (${params.referenceNote})` : ''
      }`,
      isTest: true,
      lines: [
        {
          accountCode: `CREATOR_AVAILABLE:${params.creatorUsername}`,
          direction: 'debit',
          amountMinor: params.amountMinor,
        },
        {
          accountCode: `CREATOR_WITHDRAWN:${params.creatorUsername}`,
          direction: 'credit',
          amountMinor: params.amountMinor,
        },
      ],
      createdAt: now,
    });
    db.raw
      .prepare(
        `UPDATE creator_balances
         SET available_minor = available_minor - ?, withdrawn_minor = withdrawn_minor + ?, updated_at = ?
         WHERE creator_username = ? AND currency = ?`
      )
      .run(params.amountMinor, params.amountMinor, now, params.creatorUsername, params.currency);

    const updated = db.raw
      .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
      .get(params.creatorUsername, params.currency) as any;
    return mapBalanceRow(updated);
  });
}

export function runLedgerReconciliation(db: TipstarsDb): ReconciliationSummary {
  const txs = db.raw
    .prepare('SELECT id, total_debit_minor, total_credit_minor FROM ledger_transactions')
    .all() as Array<{ id: string; total_debit_minor: number; total_credit_minor: number }>;

  let unbalancedTransactions = 0;
  for (const tx of txs) {
    const agg = db.raw
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_minor ELSE 0 END), 0) AS debits,
          COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE 0 END), 0) AS credits
         FROM ledger_entries WHERE transaction_id = ?`
      )
      .get(tx.id) as { debits: number; credits: number };
    if (
      agg.debits !== agg.credits ||
      agg.debits !== tx.total_debit_minor ||
      agg.credits !== tx.total_credit_minor
    ) {
      unbalancedTransactions += 1;
    }
  }

  const sumAccountNet = (accountCode: string, currency: CurrencyCode): number => {
    const row = db.raw
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE -amount_minor END), 0) AS net
         FROM ledger_entries WHERE account_code = ? AND currency = ?`
      )
      .get(accountCode, currency) as { net: number };
    return row.net;
  };

  const balanceMismatches: ReconciliationSummary['balanceMismatches'] = [];

  const balances = db.raw
    .prepare('SELECT * FROM creator_balances')
    .all() as Array<{
    creator_username: string;
    currency: CurrencyCode;
    pending_minor: number;
    available_minor: number;
    reserved_minor: number;
    payout_hold_minor?: number;
    withdrawn_minor: number;
  }>;

  for (const b of balances) {
    const expectedPendingMinor = sumAccountNet(`CREATOR_PENDING:${b.creator_username}`, b.currency);
    const expectedAvailableMinor = sumAccountNet(`CREATOR_AVAILABLE:${b.creator_username}`, b.currency);
    const expectedReservedMinor = sumAccountNet(`CREATOR_RESERVED:${b.creator_username}`, b.currency);
    const expectedPayoutHoldMinor = sumAccountNet(`CREATOR_PAYOUT_HOLD:${b.creator_username}`, b.currency);
    const expectedWithdrawnMinor = sumAccountNet(`CREATOR_WITHDRAWN:${b.creator_username}`, b.currency);
    const actualPayoutHoldMinor = b.payout_hold_minor ?? 0;

    if (
      expectedPendingMinor !== b.pending_minor ||
      expectedAvailableMinor !== b.available_minor ||
      expectedReservedMinor !== b.reserved_minor ||
      expectedPayoutHoldMinor !== actualPayoutHoldMinor ||
      expectedWithdrawnMinor !== b.withdrawn_minor
    ) {
      balanceMismatches.push({
        ownerType: 'creator',
        creatorUsername: b.creator_username,
        currency: b.currency,
        expectedAvailableMinor,
        actualAvailableMinor: b.available_minor,
        expectedPendingMinor,
        actualPendingMinor: b.pending_minor,
        expectedReservedMinor,
        actualReservedMinor: b.reserved_minor,
        expectedPayoutHoldMinor,
        actualPayoutHoldMinor,
        expectedWithdrawnMinor,
        actualWithdrawnMinor: b.withdrawn_minor,
      });
    }
  }

  const orgBalances = db.raw
    .prepare('SELECT * FROM organisation_balances')
    .all() as Array<{
    org_id: string;
    currency: CurrencyCode;
    pending_minor: number;
    available_minor: number;
    reserved_minor: number;
    payout_hold_minor: number;
    withdrawn_minor: number;
  }>;

  for (const ob of orgBalances) {
    const expectedPendingMinor = sumAccountNet(`ORG_PENDING:${ob.org_id}`, ob.currency);
    const expectedAvailableMinor = sumAccountNet(`ORG_AVAILABLE:${ob.org_id}`, ob.currency);
    const expectedReservedMinor = sumAccountNet(`ORG_RESERVED:${ob.org_id}`, ob.currency);
    const expectedPayoutHoldMinor = sumAccountNet(`ORG_PAYOUT_HOLD:${ob.org_id}`, ob.currency);
    const expectedWithdrawnMinor = sumAccountNet(`ORG_WITHDRAWN:${ob.org_id}`, ob.currency);

    if (
      expectedPendingMinor !== ob.pending_minor ||
      expectedAvailableMinor !== ob.available_minor ||
      expectedReservedMinor !== ob.reserved_minor ||
      expectedPayoutHoldMinor !== ob.payout_hold_minor ||
      expectedWithdrawnMinor !== ob.withdrawn_minor
    ) {
      balanceMismatches.push({
        ownerType: 'organisation',
        creatorUsername: ob.org_id,
        currency: ob.currency,
        expectedAvailableMinor,
        actualAvailableMinor: ob.available_minor,
        expectedPendingMinor,
        actualPendingMinor: ob.pending_minor,
        expectedReservedMinor,
        actualReservedMinor: ob.reserved_minor,
        expectedPayoutHoldMinor,
        actualPayoutHoldMinor: ob.payout_hold_minor,
        expectedWithdrawnMinor,
        actualWithdrawnMinor: ob.withdrawn_minor,
      });
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    totalTransactions: txs.length,
    unbalancedTransactions,
    balanceMismatches,
    allBalanced: unbalancedTransactions === 0 && balanceMismatches.length === 0,
  };
}

export function fetchLedgerTransactionsWithEntries(
  db: TipstarsDb,
  filter: { creatorUsername?: string; organisationId?: string; limit?: number } = {}
): LedgerTransactionRecord[] {
  const limit = filter.limit ?? 50;
  const txRows = filter.organisationId
    ? (db.raw
        .prepare(
          'SELECT * FROM ledger_transactions WHERE organisation_id = ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(filter.organisationId, limit) as any[])
    : filter.creatorUsername
    ? (db.raw
        .prepare(
          'SELECT * FROM ledger_transactions WHERE creator_username = ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(filter.creatorUsername, limit) as any[])
    : (db.raw
        .prepare('SELECT * FROM ledger_transactions ORDER BY created_at DESC LIMIT ?')
        .all(limit) as any[]);

  return txRows.map((tx) => {
    const entries = db.raw
      .prepare('SELECT * FROM ledger_entries WHERE transaction_id = ? ORDER BY direction ASC')
      .all(tx.id) as any[];
    return {
      id: tx.id,
      reference: tx.reference,
      entryType: tx.entry_type,
      currency: tx.currency,
      creatorUsername: tx.creator_username,
      organisationId: tx.organisation_id || null,
      intentId: tx.intent_id,
      reversesTransactionId: tx.reverses_transaction_id,
      description: tx.description,
      isTest: tx.is_test === 1,
      totalDebitMinor: tx.total_debit_minor,
      totalCreditMinor: tx.total_credit_minor,
      balanced: tx.total_debit_minor === tx.total_credit_minor,
      createdAt: tx.created_at,
      entries: entries.map(
        (e): LedgerEntryRecord => ({
          id: e.id,
          transactionId: e.transaction_id,
          accountCode: e.account_code,
          currency: e.currency,
          direction: e.direction,
          amountMinor: e.amount_minor,
          createdAt: e.created_at,
        })
      ),
    };
  });
}

// ============================================================================
// SIGNED WEBHOOK PROCESSOR & PROVIDER VERIFICATION PIPELINE
// ============================================================================

export interface WebhookProcessResult {
  statusCode: number;
  accepted: boolean;
  duplicate?: boolean;
  processingStatus: ProviderEventLog['processingStatus'];
  detail: string;
  intent?: PaymentIntentRecord;
  receipt?: TipReceipt;
}

export async function reconcileAllProviders(db: TipstarsDb): Promise<ProviderReconciliationResult[]> {
  const adapters = Object.values(ADAPTERS) as PaymentProviderAdapter[];
  return Promise.all(adapters.map((adapter) => adapter.reconcile({ db })));
}

export async function processSignedPaymentWebhook(params: {
  db: TipstarsDb;
  provider: PaymentProviderId;
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
  payload: Record<string, unknown>;
}): Promise<WebhookProcessResult> {
  const { db, provider, rawBody, headers, payload } = params;
  const adapter = getProviderAdapter(provider);
  const now = new Date().toISOString();

  const parsed = adapter.processWebhook({ rawBody, headers, payload });
  const { eventId, eventType, providerReference } = parsed;

  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

  if (!eventId) {
    return {
      statusCode: 400,
      accepted: false,
      processingStatus: 'failed',
      detail: 'Webhook eventId is required.',
    };
  }

  // 1. Verify cryptographic webhook signature via provider adapter
  if (!parsed.signatureValid) {
    const rejEventId = `sigfail-${crypto.randomUUID()}-${eventId}`.slice(0, 120);
    db.raw
      .prepare(
        `INSERT OR IGNORE INTO provider_event_logs
         (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 'signature_rejected', ?, ?, ?)`
      )
      .run(
        `pel-${crypto.randomUUID()}`,
        provider,
        rejEventId,
        eventType,
        providerReference,
        payloadHash,
        'Rejected webhook with invalid cryptographic signature.',
        now
      );

    return {
      statusCode: 401,
      accepted: false,
      processingStatus: 'signature_rejected',
      detail: 'Invalid webhook signature.',
    };
  }

  // 2. Reject duplicate webhook events deterministically via UNIQUE(provider, event_id)
  const existingEvent = db.raw
    .prepare('SELECT id, processing_status FROM provider_event_logs WHERE provider = ? AND event_id = ?')
    .get(provider, eventId) as { id: string; processing_status: string } | undefined;

  if (existingEvent) {
    return {
      statusCode: 200,
      accepted: false,
      duplicate: true,
      processingStatus: 'duplicate_rejected',
      detail: `Duplicate webhook event '${eventId}' ignored; already processed.`,
    };
  }

  if (!providerReference) {
    db.raw
      .prepare(
        `INSERT INTO provider_event_logs
         (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
         VALUES (?, ?, ?, ?, NULL, 1, 'ignored', ?, ?, ?)`
      )
      .run(
        `pel-${crypto.randomUUID()}`,
        provider,
        eventId,
        eventType,
        payloadHash,
        'Webhook missing providerReference.',
        now
      );
    return {
      statusCode: 400,
      accepted: false,
      processingStatus: 'ignored',
      detail: 'Webhook missing providerReference.',
    };
  }

  const intentRow = db.raw
    .prepare('SELECT * FROM payment_intents WHERE provider = ? AND provider_reference = ?')
    .get(provider, providerReference) as unknown as DbIntentRow | undefined;

  if (!intentRow) {
    db.raw
      .prepare(
        `INSERT INTO provider_event_logs
         (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
         VALUES (?, ?, ?, ?, ?, 1, 'ignored', ?, ?, ?)`
      )
      .run(
        `pel-${crypto.randomUUID()}`,
        provider,
        eventId,
        eventType,
        providerReference,
        payloadHash,
        'No matching payment intent found for provider reference.',
        now
      );
    return {
      statusCode: 404,
      accepted: false,
      processingStatus: 'ignored',
      detail: 'No payment intent matches this provider reference.',
    };
  }

  // 3. Always verify transaction independently with provider API before crediting
  const verifyResult = await adapter.verifyTransaction({
    db,
    providerReference,
    expectedCurrency: intentRow.currency,
    expectedAmountMinor: intentRow.gross_amount_minor,
  });

  if (eventType === 'payment.succeeded' || eventType === 'charge.success') {
    if (!verifyResult.verified || verifyResult.status !== 'succeeded') {
      db.raw
        .prepare(
          `INSERT INTO provider_event_logs
           (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 'failed', ?, ?, ?)`
        )
        .run(
          `pel-${crypto.randomUUID()}`,
          provider,
          eventId,
          eventType,
          providerReference,
          payloadHash,
          verifyResult.failureReason || 'Provider API verification rejected settlement.',
          now
        );
      return {
        statusCode: 422,
        accepted: false,
        processingStatus: 'failed',
        detail: verifyResult.failureReason || 'Provider transaction verification failed.',
      };
    }

    // Reserve event_id and post double-entry ledger settlement inside ONE atomic transaction
    try {
      const settled = runDbTransaction(db, () => {
        db.raw
          .prepare(
            `INSERT INTO provider_event_logs
             (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
             VALUES (?, ?, ?, ?, ?, 1, 'processed', ?, ?, ?)`
          )
          .run(
            `pel-${crypto.randomUUID()}`,
            provider,
            eventId,
            eventType,
            providerReference,
            payloadHash,
            `Verified and settled ${intentRow.transaction_ref}.`,
            now
          );
        return postTipSettlementInTx(db, {
          intentId: intentRow.id,
          verifiedFeeMinor: verifyResult.providerFeeMinor,
        });
      });
      return {
        statusCode: 200,
        accepted: true,
        processingStatus: 'processed',
        detail: `Payment verified and posted to ledger (${intentRow.transaction_ref}).`,
        intent: settled.intent,
        receipt: settled.receipt,
      };
    } catch (err) {
      // Unique constraint collision from concurrent identical webhook event
      if (err instanceof Error && err.message.includes('UNIQUE')) {
        return {
          statusCode: 200,
          accepted: false,
          duplicate: true,
          processingStatus: 'duplicate_rejected',
          detail: `Duplicate webhook event '${eventId}' rejected.`,
        };
      }
      throw err;
    }
  }

  if (eventType === 'payment.failed' || eventType === 'charge.failed') {
    const reason =
      verifyResult.failureReason ||
      (typeof payload.failureReason === 'string' ? payload.failureReason : 'Payment declined by provider.');
    try {
      const failedIntent = runDbTransaction(db, () => {
        db.raw
          .prepare(
            `INSERT INTO provider_event_logs
             (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
             VALUES (?, ?, ?, ?, ?, 1, 'processed', ?, ?, ?)`
          )
          .run(
            `pel-${crypto.randomUUID()}`,
            provider,
            eventId,
            eventType,
            providerReference,
            payloadHash,
            `Recorded failed payment for ${intentRow.transaction_ref}: ${reason}`,
            now
          );
        return markPaymentIntentFailedInTx(db, {
          intentId: intentRow.id,
          failureReason: reason,
        });
      });
      return {
        statusCode: 200,
        accepted: true,
        processingStatus: 'processed',
        detail: `Payment marked failed: ${reason}`,
        intent: failedIntent,
      };
    } catch (err) {
      if (err instanceof Error && err.message.includes('UNIQUE')) {
        return {
          statusCode: 200,
          accepted: false,
          duplicate: true,
          processingStatus: 'duplicate_rejected',
          detail: `Duplicate webhook event '${eventId}' rejected.`,
        };
      }
      throw err;
    }
  }

  db.raw
    .prepare(
      `INSERT OR IGNORE INTO provider_event_logs
       (id, provider, event_id, event_type, provider_reference, signature_verified, processing_status, payload_hash, detail, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 'ignored', ?, ?, ?)`
    )
    .run(
      `pel-${crypto.randomUUID()}`,
      provider,
      eventId,
      eventType,
      providerReference,
      payloadHash,
      `Unhandled event type ${eventType}`,
      now
    );

  return {
    statusCode: 200,
    accepted: true,
    processingStatus: 'ignored',
    detail: `Event type ${eventType} logged.`,
  };
}

// ============================================================================
// PHASE 5: PAYOUT PROVIDER INTERFACES & WITHDRAWAL ENGINE
// ============================================================================

export function isValidPayoutProvider(id: unknown): id is PayoutProviderId {
  return (
    id === 'simulated_test' ||
    id === 'paystack_transfer' ||
    id === 'flutterwave_transfer' ||
    id === 'international_wire'
  );
}

export function isValidPayoutAccountType(val: unknown): val is PayoutAccountType {
  return val === 'bank_transfer' || val === 'mobile_money' || val === 'international_bank';
}

export interface PayoutProviderAdapter {
  id: PayoutProviderId;
  name: string;
  description: string;
  supportedCurrencies: CurrencyCode[];
  getCapability(config: PlatformFinancialConfig): PayoutProviderCapability;
  initiateTransfer(params: {
    payoutRef: string;
    currency: CurrencyCode;
    netPayoutMinor: number;
    accountLast4: string;
    bankName: string;
  }): { providerTransferRef: string; immediateTestSettle: boolean };
}

class SimulatedTestPayoutAdapter implements PayoutProviderAdapter {
  id: PayoutProviderId = 'simulated_test';
  name = 'TIPSTARS Test Payout Rail';
  description =
    'Simulated payout adapter for testing withdrawal flows, approvals, and failed payout reversals without moving real funds.';
  supportedCurrencies: CurrencyCode[] = ['USD', 'GBP', 'EUR', 'NGN', 'KES', 'GHS', 'ZAR'];

  getCapability(): PayoutProviderCapability {
    return {
      id: this.id,
      name: this.name,
      mode: 'TEST',
      liveEnabled: false,
      supportedCurrencies: this.supportedCurrencies,
      description: this.description,
    };
  }

  initiateTransfer(params: { payoutRef: string }): { providerTransferRef: string; immediateTestSettle: boolean } {
    return {
      providerTransferRef: `SIM-PO-${params.payoutRef.replace(/^PO-/, '')}`,
      immediateTestSettle: false,
    };
  }
}

class PaystackTransferAdapter implements PayoutProviderAdapter {
  id: PayoutProviderId = 'paystack_transfer';
  name = 'Paystack Transfers (Integration Ready — Disabled Until Live Approval)';
  description = 'Prepared Paystack transfer interface for NGN, KES, GHS, and ZAR payouts.';
  supportedCurrencies: CurrencyCode[] = ['NGN', 'KES', 'GHS', 'ZAR'];

  getCapability(config: PlatformFinancialConfig): PayoutProviderCapability {
    const liveEnabled =
      Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()) &&
      config.liveProcessingApproved &&
      config.complianceVerified &&
      process.env.PAYSTACK_INTEGRATION_TESTED === 'true';
    return {
      id: this.id,
      name: this.name,
      mode: liveEnabled ? 'LIVE' : 'TEST',
      liveEnabled,
      supportedCurrencies: this.supportedCurrencies,
      description: this.description,
    };
  }

  initiateTransfer(): { providerTransferRef: string; immediateTestSettle: boolean } {
    throw new PaymentDomainError(403, 'Live Paystack transfer payouts are disabled until live approval completes.');
  }
}

class FlutterwaveTransferAdapter implements PayoutProviderAdapter {
  id: PayoutProviderId = 'flutterwave_transfer';
  name = 'Flutterwave Transfers (Integration Ready — Disabled Until Live Approval)';
  description = 'Prepared Flutterwave transfer rail for multi-currency payouts.';
  supportedCurrencies: CurrencyCode[] = ['USD', 'GBP', 'EUR', 'NGN', 'KES', 'GHS', 'ZAR'];

  getCapability(config: PlatformFinancialConfig): PayoutProviderCapability {
    const liveEnabled =
      Boolean(process.env.FLUTTERWAVE_SECRET_KEY?.trim()) &&
      config.liveProcessingApproved &&
      config.complianceVerified &&
      process.env.FLUTTERWAVE_INTEGRATION_TESTED === 'true';
    return {
      id: this.id,
      name: this.name,
      mode: liveEnabled ? 'LIVE' : 'TEST',
      liveEnabled,
      supportedCurrencies: this.supportedCurrencies,
      description: this.description,
    };
  }

  initiateTransfer(): { providerTransferRef: string; immediateTestSettle: boolean } {
    throw new PaymentDomainError(403, 'Live Flutterwave transfer payouts are disabled until live approval completes.');
  }
}

class InternationalWireAdapter implements PayoutProviderAdapter {
  id: PayoutProviderId = 'international_wire';
  name = 'International Bank Payouts (Integration Ready — Disabled Until Live Approval)';
  description = 'Prepared international bank / ACH / SEPA payout adapter for USD, GBP, and EUR.';
  supportedCurrencies: CurrencyCode[] = ['USD', 'GBP', 'EUR'];

  getCapability(config: PlatformFinancialConfig): PayoutProviderCapability {
    const liveEnabled =
      Boolean(process.env.INTERNATIONAL_PAYMENT_SECRET_KEY?.trim()) &&
      config.liveProcessingApproved &&
      config.complianceVerified &&
      process.env.INTERNATIONAL_INTEGRATION_TESTED === 'true';
    return {
      id: this.id,
      name: this.name,
      mode: liveEnabled ? 'LIVE' : 'TEST',
      liveEnabled,
      supportedCurrencies: this.supportedCurrencies,
      description: this.description,
    };
  }

  initiateTransfer(): { providerTransferRef: string; immediateTestSettle: boolean } {
    throw new PaymentDomainError(403, 'Live international wire payouts are disabled until live approval completes.');
  }
}

const PAYOUT_ADAPTERS: Record<PayoutProviderId, PayoutProviderAdapter> = {
  simulated_test: new SimulatedTestPayoutAdapter(),
  paystack_transfer: new PaystackTransferAdapter(),
  flutterwave_transfer: new FlutterwaveTransferAdapter(),
  international_wire: new InternationalWireAdapter(),
};

export function getPayoutProviderAdapter(id: PayoutProviderId): PayoutProviderAdapter {
  return PAYOUT_ADAPTERS[id];
}

export function listPayoutProviderCapabilities(db: TipstarsDb): PayoutProviderCapability[] {
  const config = getPlatformFinancialConfig(db);
  return Object.values(PAYOUT_ADAPTERS).map((adapter) => adapter.getCapability(config));
}

export function mapPayoutAccountRow(row: {
  id: string;
  owner_type: PayoutOwnerType;
  owner_id: string;
  provider: PayoutProviderId;
  account_type: PayoutAccountType;
  currency: CurrencyCode;
  country: string;
  bank_name: string;
  account_holder_name: string;
  account_number_last4: string;
  account_number_masked: string;
  verification_status: PayoutAccountVerificationStatus;
  verification_note: string | null;
  verified_at: string | null;
  is_default: number;
  is_test: number;
  created_at: string;
  updated_at: string;
}): PayoutAccountRecord {
  // Strictly never emit raw account numbers, IBANs, or routing numbers
  return {
    id: row.id,
    ownerType: row.owner_type,
    ownerId: row.owner_id,
    provider: row.provider,
    accountType: row.account_type,
    currency: row.currency,
    country: row.country,
    bankName: row.bank_name,
    accountHolderName: row.account_holder_name,
    accountNumberLast4: row.account_number_last4,
    accountNumberMasked: row.account_number_masked,
    verificationStatus: row.verification_status,
    verificationNote: row.verification_note,
    verifiedAt: row.verified_at,
    isDefault: row.is_default === 1,
    isTest: row.is_test === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapWithdrawalRow(row: {
  id: string;
  payout_ref: string;
  owner_type: PayoutOwnerType;
  owner_id: string;
  requested_by_user_id: string;
  payout_account_id: string;
  payout_account_masked?: string;
  bank_name?: string;
  currency: CurrencyCode;
  amount_minor: number;
  fee_minor: number;
  net_payout_minor: number;
  min_withdrawal_minor: number;
  provider: PayoutProviderId;
  provider_transfer_ref: string | null;
  status: WithdrawalStatus;
  requires_admin_approval: number;
  approved_by_user_id: string | null;
  failure_reason: string | null;
  is_test: number;
  ledger_hold_tx_id: string | null;
  ledger_settle_tx_id: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}): WithdrawalRequestRecord {
  return {
    id: row.id,
    payoutRef: row.payout_ref,
    ownerType: row.owner_type,
    ownerId: row.owner_id,
    requestedByUserId: row.requested_by_user_id,
    payoutAccountId: row.payout_account_id,
    payoutAccountMasked: row.payout_account_masked || '••••',
    bankName: row.bank_name || 'Payout Account',
    currency: row.currency,
    amountMinor: row.amount_minor,
    feeMinor: row.fee_minor,
    netPayoutMinor: row.net_payout_minor,
    minWithdrawalMinor: row.min_withdrawal_minor,
    provider: row.provider,
    providerTransferRef: row.provider_transfer_ref,
    status: row.status,
    requiresAdminApproval: row.requires_admin_approval === 1,
    approvedByUserId: row.approved_by_user_id,
    failureReason: row.failure_reason,
    isTest: row.is_test === 1,
    ledgerHoldTxId: row.ledger_hold_tx_id,
    ledgerSettleTxId: row.ledger_settle_tx_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    paidAt: row.paid_at,
  };
}

function maskAndHashPayoutAccount(rawAccountNumber: string, routingCode: string): {
  last4: string;
  masked: string;
  fingerprint: string;
} {
  const cleaned = rawAccountNumber.replace(/[\s-]+/g, '').toUpperCase();
  if (cleaned.length < 6 || cleaned.length > 34 || !/^[A-Z0-9]+$/.test(cleaned)) {
    throw new PaymentDomainError(
      400,
      'Account number or IBAN must be 6 to 34 alphanumeric characters.'
    );
  }
  const last4 = cleaned.slice(-4);
  const masked = `${'•'.repeat(Math.max(4, Math.min(8, cleaned.length - 4)))}${last4}`;
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${cleaned}:${routingCode.trim().toUpperCase()}`)
    .digest('hex');
  return { last4, masked, fingerprint };
}

function recordPayoutOwnerNotification(
  db: TipstarsDb,
  params: {
    ownerType: PayoutOwnerType;
    ownerId: string;
    requestedByUserId?: string;
    creatorType: CreatorNotification['type'];
    title: string;
    message: string;
    reference: string;
    isTest: boolean;
    now: string;
  }
): void {
  if (params.ownerType === 'creator') {
    db.raw
      .prepare(
        `INSERT INTO creator_notifications
         (id, creator_username, type, title, message, transaction_ref, is_test, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        `ntf-${crypto.randomUUID()}`,
        params.ownerId,
        params.creatorType,
        params.title,
        params.message,
        params.reference,
        params.isTest ? 1 : 0,
        params.now
      );
  }
  if (params.requestedByUserId) {
    db.raw
      .prepare(
        `INSERT INTO user_notifications
         (id, user_id, type, title, message, reference, is_test, is_read, created_at)
         VALUES (?, ?, 'payout_update', ?, ?, ?, ?, 0, ?)`
      )
      .run(
        `untf-${crypto.randomUUID()}`,
        params.requestedByUserId,
        params.title,
        params.message,
        params.reference,
        params.isTest ? 1 : 0,
        params.now
      );
  }
}

export function registerPayoutAccount(
  db: TipstarsDb,
  params: {
    ownerType: PayoutOwnerType;
    ownerId: string;
    ownerUserId: string;
    provider: PayoutProviderId;
    accountType: PayoutAccountType;
    currency: CurrencyCode;
    country: string;
    bankName: string;
    accountHolderName: string;
    accountNumber: string;
    routingCode?: string;
    isDefault?: boolean;
  }
): PayoutAccountRecord {
  if (!isValidCurrency(params.currency)) {
    throw new PaymentDomainError(400, `Unsupported payout currency '${params.currency}'.`);
  }
  if (!isValidPayoutProvider(params.provider)) {
    throw new PaymentDomainError(400, `Unsupported payout provider '${params.provider}'.`);
  }
  if (!isValidPayoutAccountType(params.accountType)) {
    throw new PaymentDomainError(400, `Unsupported payout account type '${params.accountType}'.`);
  }

  const adapter = getPayoutProviderAdapter(params.provider);
  if (!adapter.supportedCurrencies.includes(params.currency)) {
    throw new PaymentDomainError(
      400,
      `Payout provider '${params.provider}' does not support ${params.currency}.`
    );
  }

  const bankName = params.bankName.trim().slice(0, 100);
  const accountHolderName = params.accountHolderName.trim().slice(0, 120);
  const country = params.country.trim().slice(0, 80);
  if (bankName.length < 2 || accountHolderName.length < 2 || country.length < 2) {
    throw new PaymentDomainError(
      400,
      'Bank or provider name, account holder name, and country are required.'
    );
  }

  const { last4, masked, fingerprint } = maskAndHashPayoutAccount(
    params.accountNumber,
    params.routingCode || ''
  );

  const config = getPlatformFinancialConfig(db);
  const capability = adapter.getCapability(config);
  const isTest = capability.mode === 'TEST' ? 1 : 0;
  const now = new Date().toISOString();
  const id = `poa-${crypto.randomUUID()}`;

  return runDbTransaction(db, () => {
    const existingCount = (
      db.raw
        .prepare('SELECT COUNT(*) as cnt FROM payout_accounts WHERE owner_type = ? AND owner_id = ?')
        .get(params.ownerType, params.ownerId) as { cnt: number }
    ).cnt;

    const makeDefault = params.isDefault !== false || existingCount === 0;
    if (makeDefault) {
      db.raw
        .prepare('UPDATE payout_accounts SET is_default = 0 WHERE owner_type = ? AND owner_id = ?')
        .run(params.ownerType, params.ownerId);
    }

    db.raw
      .prepare(
        `INSERT INTO payout_accounts
         (id, owner_type, owner_id, owner_user_id, provider, account_type, currency, country, bank_name, account_holder_name, account_number_last4, account_number_masked, account_fingerprint, verification_status, verification_note, verified_at, is_default, is_test, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'Awaiting verification check', NULL, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.ownerType,
        params.ownerId,
        params.ownerUserId,
        params.provider,
        params.accountType,
        params.currency,
        country,
        bankName,
        accountHolderName,
        last4,
        masked,
        fingerprint,
        makeDefault ? 1 : 0,
        isTest,
        now,
        now
      );

    const created = db.raw.prepare('SELECT * FROM payout_accounts WHERE id = ?').get(id) as any;
    return mapPayoutAccountRow(created);
  });
}

export function verifyPayoutAccount(
  db: TipstarsDb,
  params: {
    payoutAccountId: string;
    status: 'verified' | 'rejected';
    note?: string;
  }
): PayoutAccountRecord {
  return runDbTransaction(db, () => {
    const row = db.raw
      .prepare('SELECT * FROM payout_accounts WHERE id = ?')
      .get(params.payoutAccountId) as any;
    if (!row) {
      throw new PaymentDomainError(404, 'Payout account not found.');
    }
    const now = new Date().toISOString();
    const verifiedAt = params.status === 'verified' ? now : null;
    const note =
      params.note?.trim().slice(0, 200) ||
      (params.status === 'verified'
        ? row.is_test === 1
          ? 'Verified in TEST payout rail'
          : 'Verified by compliance check'
        : 'Verification rejected');

    db.raw
      .prepare(
        `UPDATE payout_accounts
         SET verification_status = ?, verification_note = ?, verified_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(params.status, note, verifiedAt, now, row.id);

    if (params.status === 'verified') {
      recordPayoutOwnerNotification(db, {
        ownerType: row.owner_type,
        ownerId: row.owner_id,
        requestedByUserId: row.owner_user_id,
        creatorType: 'payout_account_verified',
        title: `${row.is_test === 1 ? '[TEST] ' : ''}Payout account verified (${row.account_number_masked})`,
        message: `Your ${row.currency} payout account at ${row.bank_name} (${row.account_number_masked}) is now verified for withdrawals.`,
        reference: row.id,
        isTest: row.is_test === 1,
        now,
      });
    }

    const updated = db.raw.prepare('SELECT * FROM payout_accounts WHERE id = ?').get(row.id) as any;
    return mapPayoutAccountRow(updated);
  });
}

export function requestWithdrawal(
  db: TipstarsDb,
  params: {
    ownerType: PayoutOwnerType;
    ownerId: string;
    requestedByUserId: string;
    payoutAccountId: string;
    currency: CurrencyCode;
    amountMinor: number;
  }
): WithdrawalRequestRecord {
  if (!isValidCurrency(params.currency)) {
    throw new PaymentDomainError(400, `Unsupported currency '${params.currency}'.`);
  }
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    throw new PaymentDomainError(400, 'Withdrawal amount must be a positive integer in minor units.');
  }

  return runDbTransaction(db, () => {
    const account = db.raw
      .prepare('SELECT * FROM payout_accounts WHERE id = ?')
      .get(params.payoutAccountId) as any;

    if (!account || account.owner_type !== params.ownerType || account.owner_id !== params.ownerId) {
      throw new PaymentDomainError(404, 'Selected payout account was not found for this workspace.');
    }
    if (account.verification_status !== 'verified') {
      throw new PaymentDomainError(
        400,
        'Payout account must be verified before requesting a withdrawal.'
      );
    }
    if (account.currency !== params.currency) {
      throw new PaymentDomainError(
        400,
        `Currency eligibility mismatch: payout account accepts ${account.currency}, not ${params.currency}.`
      );
    }

    const dbCurrCfg = getCurrencyConfig(db, params.currency);
    const minMinor = dbCurrCfg?.minWithdrawalMinor ?? MIN_WITHDRAWAL_MINOR[params.currency];
    if (params.amountMinor < minMinor) {
      throw new PaymentDomainError(
        400,
        `Minimum withdrawal for ${params.currency} is ${formatMoneyForNotice(params.currency, minMinor)}.`
      );
    }

    const config = getPlatformFinancialConfig(db);
    const capability = getPayoutProviderAdapter(account.provider as PayoutProviderId).getCapability(config);
    if (account.provider !== 'simulated_test' && !capability.liveEnabled) {
      throw new PaymentDomainError(
        403,
        `Live payouts via ${account.provider} are disabled until provider approval and compliance checks complete.`
      );
    }

    const complianceCheck = evaluateWithdrawalCompliance(db, {
      ownerType: params.ownerType,
      ownerId: params.ownerId,
      requestedByUserId: params.requestedByUserId,
      isLive: account.is_test !== 1 && capability.mode === 'LIVE',
      country: String(account.country || ''),
      currency: params.currency,
      amountMinor: params.amountMinor,
    });
    if (!complianceCheck.allowed) {
      throw new PaymentDomainError(
        complianceCheck.statusCode,
        complianceCheck.reason || 'Withdrawal blocked by compliance policy.'
      );
    }

    const balRow =
      params.ownerType === 'organisation'
        ? (db.raw
            .prepare('SELECT * FROM organisation_balances WHERE org_id = ? AND currency = ?')
            .get(params.ownerId, params.currency) as any)
        : (db.raw
            .prepare('SELECT * FROM creator_balances WHERE creator_username = ? AND currency = ?')
            .get(params.ownerId, params.currency) as any);

    const availableMinor = balRow?.available_minor ?? 0;
    const pendingMinor = balRow?.pending_minor ?? 0;
    const reservedMinor = balRow?.reserved_minor ?? 0;

    if (availableMinor < params.amountMinor) {
      const heldHint =
        pendingMinor > 0 || reservedMinor > 0
          ? ` Pending (${formatMoneyForNotice(params.currency, pendingMinor)}) and reserved (${formatMoneyForNotice(params.currency, reservedMinor)}) balances cannot be withdrawn.`
          : '';
      throw new PaymentDomainError(
        409,
        `Insufficient available ${params.currency} balance (${formatMoneyForNotice(params.currency, availableMinor)} available).${heldHint}`
      );
    }

    const now = new Date().toISOString();
    const id = `wdr-${crypto.randomUUID()}`;
    const payoutRef = `PO-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const prefix = params.ownerType === 'organisation' ? 'ORG' : 'CREATOR';
    const isTest = account.is_test === 1 || capability.mode === 'TEST';

    const requiresAdminApproval =
      config.requireAdminPayoutApproval ||
      params.amountMinor > config.payoutAutoApproveMaxMinor ||
      account.provider !== 'simulated_test';

    const initialStatus: WithdrawalStatus = requiresAdminApproval ? 'pending_approval' : 'processing';
    let providerTransferRef: string | null = null;
    if (!requiresAdminApproval) {
      const initiated = getPayoutProviderAdapter(account.provider as PayoutProviderId).initiateTransfer({
        payoutRef,
        currency: params.currency,
        netPayoutMinor: params.amountMinor,
        accountLast4: account.account_number_last4,
        bankName: account.bank_name,
      });
      providerTransferRef = initiated.providerTransferRef;
    }

    const holdTxId = insertBalancedTransaction(db, {
      entryType: 'withdrawal_hold',
      currency: params.currency,
      creatorUsername: params.ownerType === 'creator' ? params.ownerId : null,
      organisationId: params.ownerType === 'organisation' ? params.ownerId : null,
      intentId: null,
      description: `${isTest ? '[TEST] ' : ''}Withdrawal hold ${payoutRef} -> ${account.bank_name} (${account.account_number_masked})`,
      isTest,
      lines: [
        {
          accountCode: `${prefix}_AVAILABLE:${params.ownerId}`,
          direction: 'debit',
          amountMinor: params.amountMinor,
        },
        {
          accountCode: `${prefix}_PAYOUT_HOLD:${params.ownerId}`,
          direction: 'credit',
          amountMinor: params.amountMinor,
        },
      ],
      createdAt: now,
    });

    if (params.ownerType === 'organisation') {
      db.raw
        .prepare(
          `UPDATE organisation_balances
           SET available_minor = available_minor - ?, payout_hold_minor = payout_hold_minor + ?, updated_at = ?
           WHERE org_id = ? AND currency = ?`
        )
        .run(params.amountMinor, params.amountMinor, now, params.ownerId, params.currency);
    } else {
      db.raw
        .prepare(
          `UPDATE creator_balances
           SET available_minor = available_minor - ?, payout_hold_minor = payout_hold_minor + ?, updated_at = ?
           WHERE creator_username = ? AND currency = ?`
        )
        .run(params.amountMinor, params.amountMinor, now, params.ownerId, params.currency);
    }

    db.raw
      .prepare(
        `INSERT INTO withdrawal_requests
         (id, payout_ref, owner_type, owner_id, requested_by_user_id, payout_account_id, currency, amount_minor, fee_minor, net_payout_minor, min_withdrawal_minor, provider, provider_transfer_ref, status, requires_admin_approval, approved_by_user_id, failure_reason, is_test, ledger_hold_tx_id, ledger_settle_tx_id, created_at, updated_at, paid_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, ?, NULL)`
      )
      .run(
        id,
        payoutRef,
        params.ownerType,
        params.ownerId,
        params.requestedByUserId,
        account.id,
        params.currency,
        params.amountMinor,
        params.amountMinor,
        minMinor,
        account.provider,
        providerTransferRef,
        initialStatus,
        requiresAdminApproval ? 1 : 0,
        isTest ? 1 : 0,
        holdTxId,
        now,
        now
      );

    const amountText = formatMoneyForNotice(params.currency, params.amountMinor);
    recordPayoutOwnerNotification(db, {
      ownerType: params.ownerType,
      ownerId: params.ownerId,
      requestedByUserId: params.requestedByUserId,
      creatorType: 'payout_requested',
      title: `${isTest ? '[TEST] ' : ''}Withdrawal requested (${amountText})`,
      message: `${payoutRef} for ${amountText} to ${account.bank_name} (${account.account_number_masked}) is ${
        requiresAdminApproval ? 'pending administrative approval' : 'processing'
      }.`,
      reference: payoutRef,
      isTest,
      now,
    });

    const created = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.id = ?`
      )
      .get(id) as any;

    return mapWithdrawalRow(created);
  });
}

export function approveWithdrawalRequest(
  db: TipstarsDb,
  params: { withdrawalId: string; adminUserId: string }
): WithdrawalRequestRecord {
  return runDbTransaction(db, () => {
    const row = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.account_number_last4 AS account_number_last4, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.id = ?`
      )
      .get(params.withdrawalId) as any;

    if (!row) {
      throw new PaymentDomainError(404, 'Withdrawal request not found.');
    }
    if (row.status !== 'pending_approval') {
      throw new PaymentDomainError(
        409,
        `Only pending_approval withdrawals can be approved (current: ${row.status}).`
      );
    }

    const adapter = getPayoutProviderAdapter(row.provider as PayoutProviderId);
    const initiated = adapter.initiateTransfer({
      payoutRef: row.payout_ref,
      currency: row.currency,
      netPayoutMinor: row.net_payout_minor,
      accountLast4: row.account_number_last4,
      bankName: row.bank_name,
    });

    const now = new Date().toISOString();
    db.raw
      .prepare(
        `UPDATE withdrawal_requests
         SET status = 'processing', approved_by_user_id = ?, provider_transfer_ref = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(params.adminUserId, initiated.providerTransferRef, now, row.id);

    const updated = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.id = ?`
      )
      .get(row.id) as any;

    return mapWithdrawalRow(updated);
  });
}

export function resolveWithdrawalOutcome(
  db: TipstarsDb,
  params: {
    withdrawalId: string;
    outcome: 'paid' | 'failed' | 'cancelled';
    actorUserId: string;
    failureReason?: string;
  }
): WithdrawalRequestRecord {
  return runDbTransaction(db, () => {
    const row = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.id = ?`
      )
      .get(params.withdrawalId) as any;

    if (!row) {
      throw new PaymentDomainError(404, 'Withdrawal request not found.');
    }

    if (params.outcome === 'cancelled' && row.status !== 'pending_approval') {
      throw new PaymentDomainError(409, 'Only withdrawals awaiting approval can be cancelled.');
    }
    if (
      params.outcome !== 'cancelled' &&
      row.status !== 'processing' &&
      row.status !== 'approved' &&
      row.status !== 'pending_approval'
    ) {
      throw new PaymentDomainError(
        409,
        `Withdrawal ${row.payout_ref} is already finalized (${row.status}).`
      );
    }

    const prefix = row.owner_type === 'organisation' ? 'ORG' : 'CREATOR';
    const isTest = row.is_test === 1;
    const now = new Date().toISOString();
    const amountText = formatMoneyForNotice(row.currency, row.amount_minor);

    if (params.outcome === 'paid') {
      const settleTxId = insertBalancedTransaction(db, {
        entryType: 'creator_withdrawal',
        currency: row.currency,
        creatorUsername: row.owner_type === 'creator' ? row.owner_id : null,
        organisationId: row.owner_type === 'organisation' ? row.owner_id : null,
        intentId: null,
        description: `${isTest ? '[TEST] ' : ''}Payout settled ${row.payout_ref} to ${row.bank_name} (${row.payout_account_masked})`,
        isTest,
        lines: [
          {
            accountCode: `${prefix}_PAYOUT_HOLD:${row.owner_id}`,
            direction: 'debit',
            amountMinor: row.amount_minor,
          },
          {
            accountCode: `${prefix}_WITHDRAWN:${row.owner_id}`,
            direction: 'credit',
            amountMinor: row.amount_minor,
          },
        ],
        createdAt: now,
      });

      if (row.owner_type === 'organisation') {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET payout_hold_minor = payout_hold_minor - ?, withdrawn_minor = withdrawn_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(row.amount_minor, row.amount_minor, now, row.owner_id, row.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE creator_balances
             SET payout_hold_minor = payout_hold_minor - ?, withdrawn_minor = withdrawn_minor + ?, updated_at = ?
             WHERE creator_username = ? AND currency = ?`
          )
          .run(row.amount_minor, row.amount_minor, now, row.owner_id, row.currency);
      }

      db.raw
        .prepare(
          `UPDATE withdrawal_requests
           SET status = 'paid', approved_by_user_id = COALESCE(approved_by_user_id, ?), provider_transfer_ref = COALESCE(provider_transfer_ref, ?), ledger_settle_tx_id = ?, paid_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          params.actorUserId,
          `SIM-PO-${row.payout_ref.replace(/^PO-/, '')}`,
          settleTxId,
          now,
          now,
          row.id
        );

      recordPayoutOwnerNotification(db, {
        ownerType: row.owner_type,
        ownerId: row.owner_id,
        requestedByUserId: row.requested_by_user_id,
        creatorType: 'payout_paid',
        title: `${isTest ? '[TEST] ' : ''}Payout completed (${amountText})`,
        message: `${row.payout_ref} for ${amountText} was paid to ${row.bank_name} (${row.payout_account_masked}).`,
        reference: row.payout_ref,
        isTest,
        now,
      });
    } else {
      const reason =
        params.failureReason?.trim().slice(0, 240) ||
        (params.outcome === 'cancelled'
          ? 'Cancelled by workspace owner prior to payout dispatch.'
          : 'Simulated payout transfer failure — funds returned to available balance.');

      const reversalTxId = insertBalancedTransaction(db, {
        entryType: 'withdrawal_failed_reversal',
        currency: row.currency,
        creatorUsername: row.owner_type === 'creator' ? row.owner_id : null,
        organisationId: row.owner_type === 'organisation' ? row.owner_id : null,
        intentId: null,
        reversesTransactionId: row.ledger_hold_tx_id || null,
        description: `${isTest ? '[TEST] ' : ''}Payout ${params.outcome} reversal ${row.payout_ref}: ${reason}`,
        isTest,
        lines: [
          {
            accountCode: `${prefix}_PAYOUT_HOLD:${row.owner_id}`,
            direction: 'debit',
            amountMinor: row.amount_minor,
          },
          {
            accountCode: `${prefix}_AVAILABLE:${row.owner_id}`,
            direction: 'credit',
            amountMinor: row.amount_minor,
          },
        ],
        createdAt: now,
      });

      if (row.owner_type === 'organisation') {
        db.raw
          .prepare(
            `UPDATE organisation_balances
             SET payout_hold_minor = payout_hold_minor - ?, available_minor = available_minor + ?, updated_at = ?
             WHERE org_id = ? AND currency = ?`
          )
          .run(row.amount_minor, row.amount_minor, now, row.owner_id, row.currency);
      } else {
        db.raw
          .prepare(
            `UPDATE creator_balances
             SET payout_hold_minor = payout_hold_minor - ?, available_minor = available_minor + ?, updated_at = ?
             WHERE creator_username = ? AND currency = ?`
          )
          .run(row.amount_minor, row.amount_minor, now, row.owner_id, row.currency);
      }

      db.raw
        .prepare(
          `UPDATE withdrawal_requests
           SET status = ?, failure_reason = ?, ledger_settle_tx_id = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(params.outcome, reason, reversalTxId, now, row.id);

      recordPayoutOwnerNotification(db, {
        ownerType: row.owner_type,
        ownerId: row.owner_id,
        requestedByUserId: row.requested_by_user_id,
        creatorType: 'payout_failed',
        title: `${isTest ? '[TEST] ' : ''}Payout ${params.outcome} (${amountText} restored)`,
        message: `${row.payout_ref} ${params.outcome} (${reason}). ${amountText} was returned to available balance.`,
        reference: row.payout_ref,
        isTest,
        now,
      });
    }

    const updated = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.id = ?`
      )
      .get(row.id) as any;

    return mapWithdrawalRow(updated);
  });
}
