import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Globe2,
  Lock,
  Receipt,
  Repeat,
  Share2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Link } from '../lib/router';
import { useAuth } from '../lib/authContext';
import { formatMinorCurrency, minorToMajorInput, parseMajorToMinor } from '../lib/currency';
import {
  SUPPORTED_CURRENCIES,
  type ConfigurableCurrencyRecord,
  type CurrencyCode,
  type FeeBreakdown,
  type PaymentIntentRecord,
  type PaymentProviderId,
  type ProviderCapability,
  type TipFrequency,
  type TipReceipt,
} from '../types/tipstars';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
  recipientName: string;
  creatorUsername: string;
  projectSlug?: string;
  shareUrl: string;
  contextLabel: string;
  supportMessage?: string;
  supportEnabled?: boolean;
  onTipSuccess?: () => void;
}

type ModalStep = 'configure' | 'gateway' | 'receipt' | 'failed';

const FALLBACK_CURRENCIES: ConfigurableCurrencyRecord[] = (
  ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS', 'ZAR'] as CurrencyCode[]
).map((code, idx) => {
  const c = SUPPORTED_CURRENCIES[code];
  return {
    code: c.code,
    name: c.name,
    symbol: c.symbol,
    minorUnitName: c.minorUnitName,
    minorUnitsPerMajor: c.minorUnitsPerMajor,
    isInitialDefault: idx === 0,
    isEnabled: true,
    minTipMinor: c.minTipMinor,
    maxTipMinor: c.maxTipMinor,
    minWithdrawalMinor: c.minTipMinor * 10,
    presetMinorAmounts: c.presetMinorAmounts,
    supportedProviders: c.supportedProviders,
    allowedCountries: ['GLOBAL'],
    unitsPerUsd: code === 'NGN' ? 1600 : 1,
    fxConversionFeeBps: 150,
    updatedAt: '',
  };
});

export function SupportModal({
  open,
  onClose,
  recipientName,
  creatorUsername,
  projectSlug,
  shareUrl,
  contextLabel,
  supportMessage,
  supportEnabled = true,
  onTipSuccess,
}: SupportModalProps) {
  const { user, authFetch } = useAuth();

  const [step, setStep] = useState<ModalStep>('configure');
  const [providers, setProviders] = useState<ProviderCapability[]>([]);
  const [currencies, setCurrencies] = useState<ConfigurableCurrencyRecord[]>(FALLBACK_CURRENCIES);
  const [currency, setCurrency] = useState<string>('NGN');
  const [referenceCurrency, setReferenceCurrency] = useState<string>('NGN');
  const [supporterCountry, setSupporterCountry] = useState<string>('');
  const [provider, setProvider] = useState<PaymentProviderId>('simulated_test');
  const [frequency, setFrequency] = useState<TipFrequency>('one_time');
  const [amountInput, setAmountInput] = useState<string>('2500.00');
  const [supporterName, setSupporterName] = useState<string>('');
  const [isAnonymous, setIsAnonymous] = useState<boolean>(false);
  const [note, setNote] = useState<string>('');

  const [breakdown, setBreakdown] = useState<FeeBreakdown | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [intent, setIntent] = useState<PaymentIntentRecord | null>(null);
  const [receipt, setReceipt] = useState<TipReceipt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const idempotencyKeyRef = useRef<string>('');

  useEffect(() => {
    if (!open) return;
    setStep('configure');
    setIntent(null);
    setReceipt(null);
    setActionError(null);
    setQuoteError(null);
    setSupporterName(user?.fullName || '');
    setSupporterCountry(user?.country || '');
    idempotencyKeyRef.current =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `tip-${crypto.randomUUID()}`
        : `tip-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    fetch('/api/payments/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          d: {
            providers?: ProviderCapability[];
            currencies?: ConfigurableCurrencyRecord[];
            defaultCurrency?: string;
          } | null
        ) => {
          if (d?.providers) setProviders(d.providers);
          if (Array.isArray(d?.currencies) && d.currencies.length > 0) {
            setCurrencies(d.currencies);
            const defCode = d.defaultCurrency || d.currencies[0].code;
            const defMeta = d.currencies.find((c) => c.code === defCode) || d.currencies[0];
            setCurrency(defMeta.code);
            setReferenceCurrency(defMeta.code);
            setAmountInput(
              minorToMajorInput(
                defMeta.presetMinorAmounts[1] || defMeta.minTipMinor,
                defMeta.code,
                d.currencies
              )
            );
          }
        }
      )
      .catch(() => {});
  }, [open, user?.fullName, user?.country]);

  const grossMinor = parseMajorToMinor(amountInput, currency, currencies);

  useEffect(() => {
    if (!open || !supportEnabled || !creatorUsername || !grossMinor) {
      setBreakdown(null);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError(null);

    const timer = setTimeout(() => {
      authFetch('/api/tips/quote', {
        method: 'POST',
        body: JSON.stringify({
          creatorUsername,
          currency,
          referenceCurrency,
          grossAmountMinor: grossMinor,
          provider,
          frequency,
        }),
      })
        .then(async (res) => {
          const json = (await res.json()) as { breakdown?: FeeBreakdown; error?: string };
          if (cancelled) return;
          if (!res.ok || !json.breakdown) {
            setBreakdown(null);
            setQuoteError(json.error || 'Unable to compute fee breakdown.');
          } else {
            setBreakdown(json.breakdown);
            setQuoteError(null);
          }
        })
        .catch(() => {
          if (!cancelled) setQuoteError('Unable to reach pricing server.');
        })
        .finally(() => {
          if (!cancelled) setQuoteLoading(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    open,
    supportEnabled,
    creatorUsername,
    currency,
    referenceCurrency,
    grossMinor,
    provider,
    frequency,
    authFetch,
  ]);

  if (!open) return null;

  const currencyMeta =
    currencies.find((c) => c.code === currency) || currencies[0] || FALLBACK_CURRENCIES[0];
  const selectedProviderCap = providers.find((p) => p.id === provider);

  const handleCurrencyChange = (nextCurrency: string) => {
    setCurrency(nextCurrency);
    const meta = currencies.find((c) => c.code === nextCurrency) || currencyMeta;
    setAmountInput(
      minorToMajorInput(meta.presetMinorAmounts[1] || meta.minTipMinor, nextCurrency, currencies)
    );
    if (!meta.supportedProviders.includes(provider)) {
      setProvider('simulated_test');
    }
    idempotencyKeyRef.current =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `tip-${crypto.randomUUID()}`
        : `tip-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  };

  const handleCreateIntent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grossMinor) {
      setActionError('Please enter a valid positive tip amount.');
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await authFetch('/api/tips/intents', {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          creatorUsername,
          projectSlug: projectSlug || undefined,
          currency,
          displayCurrency: referenceCurrency,
          supporterCountry: supporterCountry.trim() || undefined,
          grossAmountMinor: grossMinor,
          provider,
          frequency,
          isAnonymous,
          supporterName: isAnonymous ? undefined : supporterName,
          note,
        }),
      });
      const json = (await res.json()) as {
        intent?: PaymentIntentRecord;
        error?: string;
      };
      if (!res.ok || !json.intent) {
        setActionError(json.error || 'Could not create payment intent.');
        return;
      }
      setIntent(json.intent);
      setStep('gateway');
    } catch {
      setActionError('Network error while creating payment intent.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSimulateGateway = async (outcome: 'succeed' | 'fail') => {
    if (!intent) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/payments/test-simulate/${encodeURIComponent(intent.id)}`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          failureReason:
            outcome === 'fail' ? 'Simulated issuer decline during test payment verification.' : undefined,
        }),
      });
      const json = (await res.json()) as {
        intent?: PaymentIntentRecord;
        receipt?: TipReceipt;
        error?: string;
      };
      if (!res.ok) {
        setActionError(json.error || 'Payment verification failed.');
        return;
      }
      if (json.intent) setIntent(json.intent);
      if (outcome === 'succeed' && json.receipt) {
        const rcptQuery = intent.receiptAccessToken
          ? `?access=${encodeURIComponent(intent.receiptAccessToken)}`
          : '';
        const rcptRes = await authFetch(
          `/api/tips/receipts/${encodeURIComponent(json.receipt.transactionRef)}${rcptQuery}`
        );
        if (rcptRes.ok) {
          const rcptData = (await rcptRes.json()) as { receipt: TipReceipt };
          setReceipt(rcptData.receipt);
        } else {
          setReceipt(json.receipt);
        }
        setStep('receipt');
        onTipSuccess?.();
      } else {
        setStep('failed');
      }
    } catch {
      setActionError('Network error during payment verification.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyReceiptRef = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(`${receipt.receiptNumber} (${receipt.transactionRef})`);
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2500);
    } catch {
      setCopiedReceipt(false);
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${recipientName} on TIPSTARS`,
          text: `See ${recipientName}'s work on TIPSTARS.`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback
      }
    }
    await handleCopyLink();
  };

  const resetForRetry = () => {
    idempotencyKeyRef.current =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `tip-${crypto.randomUUID()}`
        : `tip-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setIntent(null);
    setReceipt(null);
    setActionError(null);
    setStep('configure');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4"
    >
      <div className="my-8 w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl sm:p-7">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-medium text-[#3E8B09]">{contextLabel}</p>
            <h2 id="support-modal-title" className="mt-0.5 text-xl font-bold text-[#0B1D33]">
              Send a Tip to {recipientName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support dialog"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-[#0B1D33] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Test Environment Notice */}
        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">TEST PAYMENT ENVIRONMENT</p>
            <p className="mt-0.5 text-amber-900">
              Transactions stay strictly in their selected original currency ({currency}) with zero
              silent conversion. Live Paystack, Flutterwave, and card rails stay locked until
              credentials, compliance verification, and integration checks pass.
            </p>
          </div>
        </div>

        {supportMessage && step === 'configure' && (
          <blockquote className="mt-4 rounded-lg border-l-4 border-[#4CA60E] bg-slate-50 px-4 py-2.5 text-xs italic text-[#0B1D33]">
            &ldquo;{supportMessage}&rdquo;
          </blockquote>
        )}

        {!supportEnabled ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm leading-relaxed text-slate-600">
              {recipientName} has currently paused direct tip intake, though you can still bookmark and
              share their public page.
            </p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <label
                htmlFor="public-support-link-input"
                className="block text-xs font-medium text-slate-600"
              >
                Public Support Link
              </label>
              <div className="mt-2 flex items-center gap-2">
                <input
                  id="public-support-link-input"
                  type="text"
                  readOnly
                  value={shareUrl}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-[#0B1D33]"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1D33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#65C41D]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        ) : step === 'configure' ? (
          <form onSubmit={handleCreateIntent} className="mt-5 space-y-4">
            {/* Frequency & Settlement Currency */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#0B1D33]">Support Type</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFrequency('one_time')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      frequency === 'one_time'
                        ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                        : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
                    }`}
                  >
                    One-time Tip
                  </button>
                  <button
                    type="button"
                    onClick={() => setFrequency('monthly')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      frequency === 'monthly'
                        ? 'border-[#0B1D33] bg-[#0B1D33] text-white'
                        : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                    Monthly
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="tip-currency-select" className="block text-xs font-semibold text-[#0B1D33]">
                  Transaction Currency
                </label>
                <select
                  id="tip-currency-select"
                  value={currency}
                  onChange={(e) => handleCurrencyChange(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0B1D33]"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} · {c.name}{c.isInitialDefault ? ' (Default)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Optional FX Preview Comparison Currency & Country */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="tip-ref-currency-select"
                  className="flex items-center gap-1 text-xs font-semibold text-[#0B1D33]"
                >
                  <Globe2 className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
                  Display Conversion Preview In
                </label>
                <select
                  id="tip-ref-currency-select"
                  value={referenceCurrency}
                  onChange={(e) => setReferenceCurrency(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0B1D33]"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code === currency ? `${c.code} (No conversion preview)` : `Preview in ${c.code}`}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tip-country-input" className="block text-xs font-semibold text-[#0B1D33]">
                  Country / Jurisdiction (Compliance)
                </label>
                <input
                  id="tip-country-input"
                  type="text"
                  value={supporterCountry}
                  onChange={(e) => setSupporterCountry(e.target.value)}
                  placeholder="e.g. NG, US, GB"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
                />
              </div>
            </div>

            {frequency === 'monthly' && !user && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span>Sign in to set up recurring monthly support mandates.</span>
                <Link to="/login" className="font-semibold text-[#3E8B09] hover:underline whitespace-nowrap">
                  Sign in
                </Link>
              </div>
            )}

            {/* Presets & Custom Amount */}
            <div>
              <label htmlFor="tip-amount-input" className="block text-xs font-semibold text-[#0B1D33]">
                Amount ({currency})
              </label>
              <div className="mt-1.5 grid grid-cols-4 gap-2">
                {currencyMeta.presetMinorAmounts.map((preset) => {
                  const isSelected = grossMinor === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmountInput(minorToMajorInput(preset, currency, currencies))}
                      className={`rounded-lg border px-2 py-2 font-mono text-xs font-semibold tabular-nums cursor-pointer ${
                        isSelected
                          ? 'border-[#3E8B09] bg-[#3E8B09] text-white'
                          : 'border-slate-300 bg-white text-[#0B1D33] hover:bg-slate-50'
                      }`}
                    >
                      {currencyMeta.symbol}
                      {(preset / currencyMeta.minorUnitsPerMajor).toLocaleString()}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 flex items-center rounded-lg border border-slate-300 bg-white px-3">
                <span className="font-mono text-sm font-semibold text-slate-500">
                  {currencyMeta.symbol}
                </span>
                <input
                  id="tip-amount-input"
                  type="number"
                  step="0.01"
                  min={currencyMeta.minTipMinor / currencyMeta.minorUnitsPerMajor}
                  max={currencyMeta.maxTipMinor / currencyMeta.minorUnitsPerMajor}
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-2 py-2 font-mono text-sm font-semibold text-[#0B1D33] tabular-nums focus:outline-none"
                />
                <span className="font-mono text-xs text-slate-500">{currency}</span>
              </div>
            </div>

            {/* Payment Provider */}
            <div>
              <label htmlFor="tip-provider-select" className="block text-xs font-semibold text-[#0B1D33]">
                Payment Rail
              </label>
              <select
                id="tip-provider-select"
                value={provider}
                onChange={(e) => setProvider(e.target.value as PaymentProviderId)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#0B1D33]"
              >
                <option value="simulated_test">
                  TIPSTARS Test Payment Adapter (TEST MODE — Active)
                </option>
                {providers
                  .filter(
                    (p) =>
                      p.id !== 'simulated_test' &&
                      p.supportedCurrencies.includes(currency as CurrencyCode)
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.liveEnabled}>
                      {p.name}
                    </option>
                  ))}
              </select>
              {selectedProviderCap && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Supported countries: {selectedProviderCap.supportedCountries.join(', ')} ·{' '}
                  {selectedProviderCap.payoutNote}
                </p>
              )}
            </div>

            {/* Attribution & Message */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
              <label className="flex items-center gap-2 text-xs font-medium text-[#0B1D33] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAnonymous}
                  onChange={(e) => setIsAnonymous(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#3E8B09]"
                />
                <span>Send anonymously (hide my name from creator &amp; public activity)</span>
              </label>

              {!isAnonymous && (
                <div>
                  <label htmlFor="supporter-name-input" className="block text-xs font-medium text-slate-700">
                    Your Display Name
                  </label>
                  <input
                    id="supporter-name-input"
                    type="text"
                    value={supporterName}
                    onChange={(e) => setSupporterName(e.target.value)}
                    placeholder="Name shown on receipt & attribution"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0B1D33]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="supporter-note-input" className="block text-xs font-medium text-slate-700">
                  Optional Message
                </label>
                <textarea
                  id="supporter-note-input"
                  rows={2}
                  maxLength={400}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Share encouragement or feedback on this build..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#0B1D33]"
                />
              </div>
            </div>

            {/* Full Server-Computed Fee & Conversion Breakdown */}
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-[#0B1D33]">
                <span>Full Fee &amp; Conversion Breakdown</span>
                <span className="font-mono text-[11px] text-slate-500">Original Currency Preserved</span>
              </div>
              {quoteLoading && (
                <p className="mt-2 text-xs text-slate-500">Calculating exact fee breakdown...</p>
              )}
              {quoteError && (
                <p role="alert" className="mt-2 text-xs text-red-700">
                  {quoteError}
                </p>
              )}
              {breakdown && !quoteError && (
                <dl className="mt-2.5 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <dt>Gross tip amount</dt>
                    <dd className="font-mono tabular-nums text-[#0B1D33]">
                      {formatMinorCurrency(breakdown.grossAmountMinor, breakdown.currency, currencies)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>
                      Processing fee ({(breakdown.providerFeeBps / 100).toFixed(2)}%
                      {breakdown.providerFixedFeeMinor > 0
                        ? ` + ${formatMinorCurrency(breakdown.providerFixedFeeMinor, breakdown.currency, currencies)}`
                        : ''}
                      )
                    </dt>
                    <dd className="font-mono tabular-nums">
                      -{formatMinorCurrency(breakdown.providerFeeMinor, breakdown.currency, currencies)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>
                      Platform commission ({(breakdown.platformCommissionBps / 100).toFixed(2)}%)
                    </dt>
                    <dd className="font-mono tabular-nums">
                      -
                      {formatMinorCurrency(
                        breakdown.platformCommissionMinor,
                        breakdown.currency,
                        currencies
                      )}
                    </dd>
                  </div>
                  {breakdown.taxMinor > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <dt>Applicable tax ({(breakdown.taxBps / 100).toFixed(2)}%)</dt>
                      <dd className="font-mono tabular-nums">
                        -{formatMinorCurrency(breakdown.taxMinor, breakdown.currency, currencies)}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-[#0B1D33]">
                    <dt>Creator receives (net)</dt>
                    <dd className="font-mono tabular-nums text-[#3E8B09]">
                      {formatMinorCurrency(breakdown.creatorNetMinor, breakdown.currency, currencies)}
                    </dd>
                  </div>

                  {breakdown.conversionPreview &&
                    breakdown.conversionPreview.referenceCurrency !==
                      breakdown.conversionPreview.chargeCurrency && (
                      <div className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700">
                        <div className="flex justify-between font-semibold text-[#0B1D33]">
                          <span>Conversion Rate</span>
                          <span className="font-mono tabular-nums">
                            1 {breakdown.conversionPreview.chargeCurrency} ={' '}
                            {breakdown.conversionPreview.conversionRate}{' '}
                            {breakdown.conversionPreview.referenceCurrency}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>
                            Conversion Fee (
                            {(breakdown.conversionPreview.conversionFeeBps / 100).toFixed(2)}%)
                          </span>
                          <span className="font-mono tabular-nums">
                            {formatMinorCurrency(
                              breakdown.conversionPreview.conversionFeeMinor,
                              breakdown.conversionPreview.chargeCurrency,
                              currencies
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Indicative Equivalent</span>
                          <span className="font-mono tabular-nums">
                            {formatMinorCurrency(
                              breakdown.conversionPreview.convertedGrossMinor,
                              breakdown.conversionPreview.referenceCurrency,
                              currencies
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between font-semibold text-[#0B1D33]">
                          <span>Final Charge (incl. conversion disclosure)</span>
                          <span className="font-mono tabular-nums">
                            {formatMinorCurrency(
                              breakdown.conversionPreview.finalChargeMinor,
                              breakdown.conversionPreview.chargeCurrency,
                              currencies
                            )}
                          </span>
                        </div>
                        <p className="pt-1 text-[10px] text-slate-500">
                          {breakdown.conversionPreview.disclaimer}
                        </p>
                      </div>
                    )}
                </dl>
              )}
            </div>

            {actionError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {actionError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                {copied ? 'Link Copied' : 'Share Link'}
              </button>
              <button
                type="submit"
                disabled={submitting || !breakdown || Boolean(quoteError) || (frequency === 'monthly' && !user)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#3E8B09] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#327307] disabled:opacity-50 cursor-pointer"
              >
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Creating Payment Intent...' : 'Continue to Test Payment'}
              </button>
            </div>
          </form>
        ) : step === 'gateway' && intent ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0B1D33]">Simulated Test Checkout</span>
                <span className="font-mono font-bold text-amber-800">TEST TRANSACTION</span>
              </div>
              <dl className="mt-3 space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <dt>Transaction Ref</dt>
                  <dd className="font-mono font-semibold text-[#0B1D33]">{intent.transactionRef}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Provider Ref</dt>
                  <dd className="font-mono text-[#0B1D33]">{intent.providerReference}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Original Settlement Amount</dt>
                  <dd className="font-mono font-semibold tabular-nums text-[#0B1D33]">
                    {formatMinorCurrency(intent.grossAmountMinor, intent.currency, currencies)}
                  </dd>
                </div>
                {intent.displayCurrency && intent.displayCurrency !== intent.currency && (
                  <div className="flex justify-between">
                    <dt>Preview Rate ({intent.currency} → {intent.displayCurrency})</dt>
                    <dd className="font-mono tabular-nums text-[#0B1D33]">
                      {intent.conversionRateApplied ?? 1} · Fee{' '}
                      {formatMinorCurrency(intent.conversionFeeMinor ?? 0, intent.currency, currencies)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt>Creator Net Earnings</dt>
                  <dd className="font-mono font-semibold tabular-nums text-[#3E8B09]">
                    {formatMinorCurrency(intent.creatorNetMinor, intent.currency, currencies)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Attribution</dt>
                  <dd className="text-[#0B1D33]">
                    {intent.isAnonymous ? 'Anonymous Supporter' : intent.supporterDisplayName}
                  </dd>
                </div>
              </dl>
            </div>

            <p className="flex items-center gap-2 text-xs text-slate-600">
              <Lock className="h-3.5 w-3.5 text-[#3E8B09]" aria-hidden="true" />
              Confirming runs a signed HMAC webhook + provider verification check before posting to the
              double-entry ledger.
            </p>

            {actionError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {actionError}
              </p>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSimulateGateway('succeed')}
                className="flex-1 rounded-lg bg-[#3E8B09] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#327307] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Verifying & Posting...' : 'Complete Test Payment (Succeed)'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSimulateGateway('fail')}
                className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
              >
                Simulate Failure
              </button>
            </div>
          </div>
        ) : step === 'receipt' && receipt ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#3E8B09]" aria-hidden="true" />
              <div>
                <p className="font-bold">Test Tip Confirmed &amp; Posted to Ledger</p>
                <p className="mt-0.5">
                  Creator earnings and notification were posted after provider verification.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#0B1D33]">
                  <Receipt className="h-4 w-4 text-[#3E8B09]" aria-hidden="true" />
                  Supporter Receipt · {receipt.receiptNumber}
                </span>
                <span className="font-mono font-semibold text-amber-800">
                  {receipt.isTest ? 'TEST TRANSACTION' : 'LIVE'}
                </span>
              </div>
              <dl className="mt-3 space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <dt>Transaction Ref</dt>
                  <dd className="font-mono text-[#0B1D33]">{receipt.transactionRef}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Recipient</dt>
                  <dd className="font-medium text-[#0B1D33]">
                    {receipt.creatorDisplayName} (@{receipt.creatorUsername})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Supporter</dt>
                  <dd className="text-[#0B1D33]">
                    {receipt.isAnonymous ? 'Anonymous Supporter' : receipt.supporterName}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Frequency</dt>
                  <dd className="capitalize text-[#0B1D33]">
                    {receipt.frequency === 'monthly' ? 'Monthly recurring (TEST)' : 'One-time tip'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Original Gross Paid</dt>
                  <dd className="font-mono font-semibold tabular-nums text-[#0B1D33]">
                    {formatMinorCurrency(receipt.grossAmountMinor, receipt.currency, currencies)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Provider Fee</dt>
                  <dd className="font-mono tabular-nums">
                    -{formatMinorCurrency(receipt.providerFeeMinor, receipt.currency, currencies)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Platform Commission</dt>
                  <dd className="font-mono tabular-nums">
                    -
                    {formatMinorCurrency(
                      receipt.platformCommissionMinor,
                      receipt.currency,
                      currencies
                    )}
                  </dd>
                </div>
                {receipt.taxMinor > 0 && (
                  <div className="flex justify-between">
                    <dt>Tax</dt>
                    <dd className="font-mono tabular-nums">
                      -{formatMinorCurrency(receipt.taxMinor, receipt.currency, currencies)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold text-[#0B1D33]">
                  <dt>Creator Net Credited</dt>
                  <dd className="font-mono tabular-nums text-[#3E8B09]">
                    {formatMinorCurrency(receipt.creatorNetMinor, receipt.currency, currencies)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Issued</dt>
                  <dd className="tabular-nums">{new Date(receipt.issuedAt).toLocaleString()}</dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleCopyReceiptRef}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
              >
                {copiedReceipt ? <Check className="h-3.5 w-3.5 text-[#3E8B09]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedReceipt ? 'Reference Copied' : 'Copy Receipt Ref'}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={resetForRetry}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1D33] hover:bg-slate-50 cursor-pointer"
                >
                  Send Another Tip
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#132C4A] cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
              <div>
                <p className="font-bold">Test Payment Failed</p>
                <p className="mt-1">
                  {intent?.failureReason || 'The payment provider declined this test transaction.'}
                </p>
                <p className="mt-1 text-red-800">
                  No ledger entries or creator balance credits were posted.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-[#0B1D33] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={resetForRetry}
                className="rounded-lg bg-[#0B1D33] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
