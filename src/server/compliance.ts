import crypto from 'node:crypto';
import type { TipstarsDb } from './db.ts';
import type {
  AmlRiskLevel,
  ComplianceAlertRecord,
  ComplianceProfileRecord,
  ComplianceRulesConfig,
  KybStatus,
  KycStatus,
  SanctionsStatus,
} from '../types/tipstars.ts';

function safeJsonArray(raw: string | null | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : fallback;
  } catch {
    return fallback;
  }
}

// Known sanctioned names/aliases for deterministic automated screening checks alongside blocked jurisdictions
const WATCHLIST_PATTERNS = [
  'sanctioned_entity',
  'ofac_match',
  'sdn_listed',
  'terror_finance',
];

const COUNTRY_ALIAS_MAP: Record<string, string> = {
  'north korea': 'KP',
  'democratic people\'s republic of korea': 'KP',
  kp: 'KP',
  iran: 'IR',
  ir: 'IR',
  syria: 'SY',
  sy: 'SY',
  cuba: 'CU',
  cu: 'CU',
  belarus: 'BY',
  by: 'BY',
  russia: 'RU',
  'russian federation': 'RU',
  ru: 'RU',
  venezuela: 'VE',
  ve: 'VE',
  nigeria: 'NG',
  ng: 'NG',
  ghana: 'GH',
  gh: 'GH',
  kenya: 'KE',
  ke: 'KE',
  'south africa': 'ZA',
  za: 'ZA',
  'united states': 'US',
  usa: 'US',
  us: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  gb: 'GB',
};

export function normalizeCountryCode(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (COUNTRY_ALIAS_MAP[lower]) return COUNTRY_ALIAS_MAP[lower];
  if (/^[a-zA-Z]{2}$/.test(cleaned)) return cleaned.toUpperCase();
  return cleaned.toUpperCase();
}

export function mapComplianceProfileRow(row: Record<string, any>): ComplianceProfileRecord {
  return {
    id: String(row.id),
    subjectType: row.subject_type === 'organisation' ? 'organisation' : 'user',
    subjectId: String(row.subject_id),
    kycStatus: row.kyc_status as KycStatus,
    kybStatus: row.kyb_status as KybStatus,
    tier: row.tier as ComplianceProfileRecord['tier'],
    country: String(row.country || ''),
    legalName: row.legal_name ? String(row.legal_name) : null,
    registrationNumber: row.registration_number ? String(row.registration_number) : null,
    documentType: row.document_type ? String(row.document_type) : null,
    documentLast4: row.document_last4 ? String(row.document_last4) : null,
    sanctionsStatus: row.sanctions_status as SanctionsStatus,
    sanctionsScreenedAt: row.sanctions_screened_at ? String(row.sanctions_screened_at) : null,
    amlRiskLevel: row.aml_risk_level as AmlRiskLevel,
    reviewNotes: row.review_notes ? String(row.review_notes) : null,
    reviewedByUserId: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapComplianceAlertRow(row: Record<string, any>): ComplianceAlertRecord {
  return {
    id: String(row.id),
    alertType: row.alert_type as ComplianceAlertRecord['alertType'],
    severity: row.severity as ComplianceAlertRecord['severity'],
    subjectType: String(row.subject_type),
    subjectId: String(row.subject_id),
    currency: row.currency ? String(row.currency) : null,
    amountMinor: row.amount_minor != null ? Number(row.amount_minor) : null,
    country: row.country ? String(row.country) : null,
    summary: String(row.summary),
    status: row.status as ComplianceAlertRecord['status'],
    resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : null,
    reviewedByUserId: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getComplianceRulesConfig(db: TipstarsDb): ComplianceRulesConfig {
  const row = db.raw
    .prepare('SELECT * FROM compliance_rules_config WHERE id = ?')
    .get('default') as Record<string, any> | undefined;

  if (!row) {
    const now = new Date().toISOString();
    db.raw.prepare('INSERT OR IGNORE INTO compliance_rules_config (id, updated_at) VALUES (?, ?)').run('default', now);
    return {
      blockedCountries: ['KP', 'IR', 'SY', 'CU'],
      restrictedCountries: ['BY', 'RU', 'VE'],
      sanctionsScreeningEnabled: true,
      amlMonitoringEnabled: true,
      fraudVelocityMaxTips1h: 25,
      amlHighValueThresholdUsdMinor: 100000,
      requireKycForLivePayouts: true,
      requireKybForOrgLivePayouts: true,
      dataProtectionMode: 'gdpr_ndpr_strict',
      retentionDaysTransactions: 2555,
      retentionDaysLogs: 365,
      retentionDaysDeletedAccounts: 30,
      updatedAt: now,
    };
  }

  return {
    blockedCountries: safeJsonArray(row.blocked_countries_json, ['KP', 'IR', 'SY', 'CU']),
    restrictedCountries: safeJsonArray(row.restricted_countries_json, ['BY', 'RU', 'VE']),
    sanctionsScreeningEnabled: row.sanctions_screening_enabled === 1,
    amlMonitoringEnabled: row.aml_monitoring_enabled === 1,
    fraudVelocityMaxTips1h: Number(row.fraud_velocity_max_tips_1h || 25),
    amlHighValueThresholdUsdMinor: Number(row.aml_high_value_threshold_usd_minor || 100000),
    requireKycForLivePayouts: row.require_kyc_for_live_payouts === 1,
    requireKybForOrgLivePayouts: row.require_kyb_for_org_live_payouts === 1,
    dataProtectionMode: String(row.data_protection_mode || 'gdpr_ndpr_strict'),
    retentionDaysTransactions: Number(row.retention_days_transactions || 2555),
    retentionDaysLogs: Number(row.retention_days_logs || 365),
    retentionDaysDeletedAccounts: Number(row.retention_days_deleted_accounts || 30),
    updatedAt: String(row.updated_at),
  };
}

export function updateComplianceRulesConfig(
  db: TipstarsDb,
  patch: Partial<ComplianceRulesConfig>,
  actorUserId: string
): ComplianceRulesConfig {
  const current = getComplianceRulesConfig(db);
  const blocked = Array.isArray(patch.blockedCountries)
    ? patch.blockedCountries.map((c) => normalizeCountryCode(c)).filter(Boolean)
    : current.blockedCountries;
  const restricted = Array.isArray(patch.restrictedCountries)
    ? patch.restrictedCountries.map((c) => normalizeCountryCode(c)).filter(Boolean)
    : current.restrictedCountries;
  const sanctionsEnabled =
    typeof patch.sanctionsScreeningEnabled === 'boolean'
      ? patch.sanctionsScreeningEnabled
      : current.sanctionsScreeningEnabled;
  const amlEnabled =
    typeof patch.amlMonitoringEnabled === 'boolean'
      ? patch.amlMonitoringEnabled
      : current.amlMonitoringEnabled;
  const maxTips1h =
    typeof patch.fraudVelocityMaxTips1h === 'number' && Number.isFinite(patch.fraudVelocityMaxTips1h)
      ? Math.max(1, Math.min(500, Math.round(patch.fraudVelocityMaxTips1h)))
      : current.fraudVelocityMaxTips1h;
  const amlThresholdUsdMinor =
    typeof patch.amlHighValueThresholdUsdMinor === 'number' &&
    Number.isFinite(patch.amlHighValueThresholdUsdMinor)
      ? Math.max(1000, Math.min(100000000, Math.round(patch.amlHighValueThresholdUsdMinor)))
      : current.amlHighValueThresholdUsdMinor;
  const requireKyc =
    typeof patch.requireKycForLivePayouts === 'boolean'
      ? patch.requireKycForLivePayouts
      : current.requireKycForLivePayouts;
  const requireKyb =
    typeof patch.requireKybForOrgLivePayouts === 'boolean'
      ? patch.requireKybForOrgLivePayouts
      : current.requireKybForOrgLivePayouts;
  const dataMode =
    typeof patch.dataProtectionMode === 'string' && patch.dataProtectionMode.trim()
      ? patch.dataProtectionMode.trim().slice(0, 60)
      : current.dataProtectionMode;
  const retentionTx =
    typeof patch.retentionDaysTransactions === 'number' && Number.isFinite(patch.retentionDaysTransactions)
      ? Math.max(365, Math.min(3650, Math.round(patch.retentionDaysTransactions)))
      : current.retentionDaysTransactions;
  const retentionLogs =
    typeof patch.retentionDaysLogs === 'number' && Number.isFinite(patch.retentionDaysLogs)
      ? Math.max(30, Math.min(3650, Math.round(patch.retentionDaysLogs)))
      : current.retentionDaysLogs;
  const retentionDeleted =
    typeof patch.retentionDaysDeletedAccounts === 'number' &&
    Number.isFinite(patch.retentionDaysDeletedAccounts)
      ? Math.max(7, Math.min(365, Math.round(patch.retentionDaysDeletedAccounts)))
      : current.retentionDaysDeletedAccounts;

  const now = new Date().toISOString();
  db.raw
    .prepare(
      `UPDATE compliance_rules_config
       SET blocked_countries_json = ?,
           restricted_countries_json = ?,
           sanctions_screening_enabled = ?,
           aml_monitoring_enabled = ?,
           fraud_velocity_max_tips_1h = ?,
           aml_high_value_threshold_usd_minor = ?,
           require_kyc_for_live_payouts = ?,
           require_kyb_for_org_live_payouts = ?,
           data_protection_mode = ?,
           retention_days_transactions = ?,
           retention_days_logs = ?,
           retention_days_deleted_accounts = ?,
           updated_by_user_id = ?,
           updated_at = ?
       WHERE id = 'default'`
    )
    .run(
      JSON.stringify(Array.from(new Set(blocked))),
      JSON.stringify(Array.from(new Set(restricted))),
      sanctionsEnabled ? 1 : 0,
      amlEnabled ? 1 : 0,
      maxTips1h,
      amlThresholdUsdMinor,
      requireKyc ? 1 : 0,
      requireKyb ? 1 : 0,
      dataMode,
      retentionTx,
      retentionLogs,
      retentionDeleted,
      actorUserId,
      now
    );

  return getComplianceRulesConfig(db);
}

export function getOrCreateComplianceProfile(
  db: TipstarsDb,
  subjectType: 'user' | 'organisation',
  subjectId: string,
  defaultCountry = ''
): ComplianceProfileRecord {
  const existing = db.raw
    .prepare('SELECT * FROM compliance_profiles WHERE subject_type = ? AND subject_id = ?')
    .get(subjectType, subjectId) as Record<string, any> | undefined;

  if (existing) {
    return mapComplianceProfileRow(existing);
  }

  const now = new Date().toISOString();
  const id = `cmp-${crypto.randomUUID()}`;
  const initialKyb: KybStatus = subjectType === 'organisation' ? 'unverified' : 'not_applicable';

  db.raw
    .prepare(
      `INSERT INTO compliance_profiles
       (id, subject_type, subject_id, kyc_status, kyb_status, tier, country, sanctions_status, aml_risk_level, created_at, updated_at)
       VALUES (?, ?, ?, 'unverified', ?, 'tier_0', ?, 'clear', 'low', ?, ?)`
    )
    .run(id, subjectType, subjectId, initialKyb, defaultCountry, now, now);

  const created = db.raw
    .prepare('SELECT * FROM compliance_profiles WHERE id = ?')
    .get(id) as Record<string, any>;
  return mapComplianceProfileRow(created);
}

export function createComplianceAlert(
  db: TipstarsDb,
  params: {
    alertType: ComplianceAlertRecord['alertType'];
    severity: ComplianceAlertRecord['severity'];
    subjectType: string;
    subjectId: string;
    currency?: string | null;
    amountMinor?: number | null;
    country?: string | null;
    summary: string;
  }
): ComplianceAlertRecord {
  const now = new Date().toISOString();
  const id = `cal-${crypto.randomUUID()}`;
  db.raw
    .prepare(
      `INSERT INTO compliance_alerts
       (id, alert_type, severity, subject_type, subject_id, currency, amount_minor, country, summary, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    )
    .run(
      id,
      params.alertType,
      params.severity,
      params.subjectType,
      params.subjectId,
      params.currency || null,
      params.amountMinor ?? null,
      params.country || null,
      params.summary.slice(0, 400),
      now,
      now
    );

  const row = db.raw.prepare('SELECT * FROM compliance_alerts WHERE id = ?').get(id) as Record<string, any>;
  return mapComplianceAlertRow(row);
}

export function runSanctionsScreening(
  db: TipstarsDb,
  params: {
    subjectType: 'user' | 'organisation';
    subjectId: string;
    legalName: string;
    country: string;
  }
): ComplianceProfileRecord {
  const rules = getComplianceRulesConfig(db);
  const profile = getOrCreateComplianceProfile(db, params.subjectType, params.subjectId, params.country);
  const now = new Date().toISOString();

  const normalizedCountry = normalizeCountryCode(params.country);
  const lowerName = params.legalName.trim().toLowerCase();

  const isCountryBlocked = rules.blockedCountries.includes(normalizedCountry);
  const isCountryRestricted = rules.restrictedCountries.includes(normalizedCountry);
  const isWatchlistMatch = WATCHLIST_PATTERNS.some((p) => lowerName.includes(p));

  let sanctionsStatus: SanctionsStatus = 'clear';
  let amlRiskLevel: AmlRiskLevel = profile.amlRiskLevel;

  if (isCountryBlocked || isWatchlistMatch) {
    sanctionsStatus = 'blocked';
    amlRiskLevel = 'blocked';
    createComplianceAlert(db, {
      alertType: isCountryBlocked ? 'blocked_country' : 'sanctions_match',
      severity: 'critical',
      subjectType: params.subjectType,
      subjectId: params.subjectId,
      country: normalizedCountry || params.country,
      summary: isCountryBlocked
        ? `Sanctions/country screening blocked jurisdiction (${normalizedCountry}) for ${params.subjectType}:${params.subjectId}.`
        : `Sanctions watchlist screening matched pattern for '${params.legalName}'.`,
    });
  } else if (isCountryRestricted) {
    sanctionsStatus = 'flagged';
    amlRiskLevel = 'high';
    createComplianceAlert(db, {
      alertType: 'sanctions_match',
      severity: 'high',
      subjectType: params.subjectType,
      subjectId: params.subjectId,
      country: normalizedCountry || params.country,
      summary: `Enhanced due diligence required for restricted jurisdiction (${normalizedCountry}).`,
    });
  }

  db.raw
    .prepare(
      `UPDATE compliance_profiles
       SET country = ?, legal_name = ?, sanctions_status = ?, sanctions_screened_at = ?, aml_risk_level = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      params.country.trim().slice(0, 80),
      params.legalName.trim().slice(0, 120),
      sanctionsStatus,
      now,
      amlRiskLevel,
      now,
      profile.id
    );

  const updated = db.raw
    .prepare('SELECT * FROM compliance_profiles WHERE id = ?')
    .get(profile.id) as Record<string, any>;
  return mapComplianceProfileRow(updated);
}

export function submitKycKybProfile(
  db: TipstarsDb,
  params: {
    subjectType: 'user' | 'organisation';
    subjectId: string;
    legalName: string;
    country: string;
    documentType: string;
    documentNumber: string;
    registrationNumber?: string;
  }
): ComplianceProfileRecord {
  const profile = getOrCreateComplianceProfile(db, params.subjectType, params.subjectId, params.country);
  const cleanedDoc = params.documentNumber.replace(/[\s-]+/g, '').toUpperCase();
  if (cleanedDoc.length < 4 || params.legalName.trim().length < 2 || params.country.trim().length < 2) {
    throw new Error('Legal name, country, and valid verification reference (4+ chars) are required.');
  }
  const docLast4 = cleanedDoc.slice(-4);
  const now = new Date().toISOString();

  // Never store full government ID/passport numbers; retain only last4 + type
  if (params.subjectType === 'organisation') {
    db.raw
      .prepare(
        `UPDATE compliance_profiles
         SET kyb_status = 'pending', legal_name = ?, country = ?, registration_number = ?, document_type = ?, document_last4 = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        params.legalName.trim().slice(0, 120),
        params.country.trim().slice(0, 80),
        params.registrationNumber?.trim().slice(0, 80) || null,
        params.documentType.trim().slice(0, 60) || 'incorporation_certificate',
        docLast4,
        now,
        profile.id
      );
  } else {
    db.raw
      .prepare(
        `UPDATE compliance_profiles
         SET kyc_status = 'pending', legal_name = ?, country = ?, document_type = ?, document_last4 = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        params.legalName.trim().slice(0, 120),
        params.country.trim().slice(0, 80),
        params.documentType.trim().slice(0, 60) || 'government_id',
        docLast4,
        now,
        profile.id
      );
  }

  return runSanctionsScreening(db, {
    subjectType: params.subjectType,
    subjectId: params.subjectId,
    legalName: params.legalName,
    country: params.country,
  });
}

export function reviewKycKybProfile(
  db: TipstarsDb,
  params: {
    profileId: string;
    reviewerUserId: string;
    kycStatus?: KycStatus;
    kybStatus?: KybStatus;
    sanctionsStatus?: SanctionsStatus;
    amlRiskLevel?: AmlRiskLevel;
    tier?: ComplianceProfileRecord['tier'];
    reviewNotes?: string;
  }
): ComplianceProfileRecord {
  const existing = db.raw
    .prepare('SELECT * FROM compliance_profiles WHERE id = ?')
    .get(params.profileId) as Record<string, any> | undefined;
  if (!existing) {
    throw new Error('Compliance profile not found.');
  }
  const now = new Date().toISOString();
  const nextKyc = params.kycStatus || existing.kyc_status;
  const nextKyb = params.kybStatus || existing.kyb_status;
  const nextSanctions = params.sanctionsStatus || existing.sanctions_status;
  const nextRisk = params.amlRiskLevel || existing.aml_risk_level;
  const nextTier =
    params.tier ||
    (nextKyc === 'verified' || nextKyb === 'verified' ? 'tier_2_full' : existing.tier);

  db.raw
    .prepare(
      `UPDATE compliance_profiles
       SET kyc_status = ?, kyb_status = ?, sanctions_status = ?, aml_risk_level = ?, tier = ?, review_notes = ?, reviewed_by_user_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      nextKyc,
      nextKyb,
      nextSanctions,
      nextRisk,
      nextTier,
      params.reviewNotes?.trim().slice(0, 400) || existing.review_notes,
      params.reviewerUserId,
      now,
      existing.id
    );

  const updated = db.raw
    .prepare('SELECT * FROM compliance_profiles WHERE id = ?')
    .get(existing.id) as Record<string, any>;
  return mapComplianceProfileRow(updated);
}

export interface ComplianceCheckOutcome {
  allowed: boolean;
  statusCode: number;
  reason?: string;
  alertsTriggered: string[];
}

export function evaluatePaymentCompliance(
  db: TipstarsDb,
  params: {
    supporterUserId: string | null;
    supporterCountry?: string | null;
    supporterName?: string | null;
    creatorUsername: string;
    organisationId?: string | null;
    currency: string;
    grossAmountMinor: number;
    unitsPerUsd: number;
    minorUnitsPerMajor: number;
    isLive: boolean;
  }
): ComplianceCheckOutcome {
  const rules = getComplianceRulesConfig(db);
  const alertsTriggered: string[] = [];

  // 1. Country / jurisdiction restrictions (sanctioned jurisdictions)
  const suppCountryCode = normalizeCountryCode(params.supporterCountry);
  if (suppCountryCode && rules.blockedCountries.includes(suppCountryCode)) {
    const alert = createComplianceAlert(db, {
      alertType: 'blocked_country',
      severity: 'critical',
      subjectType: params.supporterUserId ? 'user' : 'guest',
      subjectId: params.supporterUserId || params.supporterName || 'anonymous',
      currency: params.currency,
      amountMinor: params.grossAmountMinor,
      country: suppCountryCode,
      summary: `Blocked payment attempt from sanctioned jurisdiction (${suppCountryCode}).`,
    });
    alertsTriggered.push(alert.id);
    return {
      allowed: false,
      statusCode: 403,
      reason: `Payments from jurisdiction '${suppCountryCode}' are prohibited under compliance rules.`,
      alertsTriggered,
    };
  }

  // 2. Sanctions watchlist screening on supporter or recipient
  if (rules.sanctionsScreeningEnabled) {
    if (
      params.supporterName &&
      WATCHLIST_PATTERNS.some((p) => params.supporterName!.toLowerCase().includes(p))
    ) {
      const alert = createComplianceAlert(db, {
        alertType: 'sanctions_match',
        severity: 'critical',
        subjectType: params.supporterUserId ? 'user' : 'guest',
        subjectId: params.supporterUserId || params.supporterName,
        currency: params.currency,
        amountMinor: params.grossAmountMinor,
        summary: `Sanctions match triggered by supporter identifier '${params.supporterName}'.`,
      });
      alertsTriggered.push(alert.id);
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Transaction blocked by compliance sanctions screening.',
        alertsTriggered,
      };
    }

    const creatorRow = db.raw
      .prepare('SELECT user_id, country FROM creators WHERE username = ?')
      .get(params.creatorUsername) as { user_id: string | null; country: string | null } | undefined;

    if (creatorRow?.user_id) {
      const creatorProfile = db.raw
        .prepare('SELECT sanctions_status, aml_risk_level FROM compliance_profiles WHERE subject_type = ? AND subject_id = ?')
        .get('user', creatorRow.user_id) as { sanctions_status: string; aml_risk_level: string } | undefined;
      if (creatorProfile?.sanctions_status === 'blocked' || creatorProfile?.aml_risk_level === 'blocked') {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'Recipient account is currently restricted by compliance controls.',
          alertsTriggered,
        };
      }
    }

    if (params.supporterUserId) {
      const suppProfile = db.raw
        .prepare('SELECT sanctions_status, aml_risk_level FROM compliance_profiles WHERE subject_type = ? AND subject_id = ?')
        .get('user', params.supporterUserId) as { sanctions_status: string; aml_risk_level: string } | undefined;
      if (suppProfile?.sanctions_status === 'blocked' || suppProfile?.aml_risk_level === 'blocked') {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'Your account is restricted by compliance controls.',
          alertsTriggered,
        };
      }
    }
  }

  // 3. Fraud velocity check (1h window for authenticated supporter)
  if (params.supporterUserId) {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentCount = (
      db.raw
        .prepare(
          'SELECT COUNT(*) as cnt FROM payment_intents WHERE supporter_user_id = ? AND created_at >= ?'
        )
        .get(params.supporterUserId, oneHourAgo) as { cnt: number }
    ).cnt;

    if (recentCount >= rules.fraudVelocityMaxTips1h) {
      const alert = createComplianceAlert(db, {
        alertType: 'fraud_velocity',
        severity: 'high',
        subjectType: 'user',
        subjectId: params.supporterUserId,
        currency: params.currency,
        amountMinor: params.grossAmountMinor,
        summary: `Velocity limit exceeded (${recentCount} payment intents in 1 hour; max ${rules.fraudVelocityMaxTips1h}).`,
      });
      alertsTriggered.push(alert.id);
      return {
        allowed: false,
        statusCode: 429,
        reason: 'Hourly transaction velocity limit reached for fraud protection. Please try again later.',
        alertsTriggered,
      };
    }
  }

  // 4. AML high-value monitoring (USD-equivalent check using configured currency reference rate)
  if (rules.amlMonitoringEnabled && params.unitsPerUsd > 0 && params.minorUnitsPerMajor > 0) {
    const majorAmount = params.grossAmountMinor / params.minorUnitsPerMajor;
    const usdEquivalentMinor = Math.round((majorAmount / params.unitsPerUsd) * 100);
    if (usdEquivalentMinor >= rules.amlHighValueThresholdUsdMinor) {
      const alert = createComplianceAlert(db, {
        alertType: 'aml_high_value',
        severity: 'medium',
        subjectType: params.supporterUserId ? 'user' : 'creator',
        subjectId: params.supporterUserId || params.creatorUsername,
        currency: params.currency,
        amountMinor: params.grossAmountMinor,
        country: suppCountryCode || null,
        summary: `AML high-value transaction monitoring trigger (~$${(usdEquivalentMinor / 100).toFixed(2)} USD equiv) to @${params.creatorUsername}.`,
      });
      alertsTriggered.push(alert.id);
    }
  }

  return {
    allowed: true,
    statusCode: 200,
    alertsTriggered,
  };
}

export function evaluateWithdrawalCompliance(
  db: TipstarsDb,
  params: {
    ownerType: 'creator' | 'organisation';
    ownerId: string;
    requestedByUserId: string;
    isLive: boolean;
    country: string;
    currency: string;
    amountMinor: number;
  }
): ComplianceCheckOutcome {
  const rules = getComplianceRulesConfig(db);
  const alertsTriggered: string[] = [];
  const normCountry = normalizeCountryCode(params.country);

  if (normCountry && rules.blockedCountries.includes(normCountry)) {
    const alert = createComplianceAlert(db, {
      alertType: 'blocked_country',
      severity: 'critical',
      subjectType: params.ownerType === 'organisation' ? 'organisation' : 'user',
      subjectId: params.ownerType === 'organisation' ? params.ownerId : params.requestedByUserId,
      currency: params.currency,
      amountMinor: params.amountMinor,
      country: normCountry,
      summary: `Blocked withdrawal attempt to sanctioned jurisdiction (${normCountry}).`,
    });
    alertsTriggered.push(alert.id);
    return {
      allowed: false,
      statusCode: 403,
      reason: `Withdrawals to jurisdiction '${normCountry}' are prohibited.`,
      alertsTriggered,
    };
  }

  const subjectType = params.ownerType === 'organisation' ? 'organisation' : 'user';
  const subjectId = params.ownerType === 'organisation' ? params.ownerId : params.requestedByUserId;
  const profile = getOrCreateComplianceProfile(db, subjectType, subjectId, params.country);

  if (profile.sanctionsStatus === 'blocked' || profile.amlRiskLevel === 'blocked') {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Withdrawals are locked due to sanctions or AML compliance hold.',
      alertsTriggered,
    };
  }

  if (params.isLive) {
    if (subjectType === 'user' && rules.requireKycForLivePayouts && profile.kycStatus !== 'verified') {
      const alert = createComplianceAlert(db, {
        alertType: 'kyc_required',
        severity: 'medium',
        subjectType,
        subjectId,
        currency: params.currency,
        amountMinor: params.amountMinor,
        summary: `Live payout blocked until creator KYC verification completes (status: ${profile.kycStatus}).`,
      });
      alertsTriggered.push(alert.id);
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Live withdrawals require verified KYC identity status.',
        alertsTriggered,
      };
    }

    if (
      subjectType === 'organisation' &&
      rules.requireKybForOrgLivePayouts &&
      profile.kybStatus !== 'verified'
    ) {
      const alert = createComplianceAlert(db, {
        alertType: 'kyb_required',
        severity: 'medium',
        subjectType,
        subjectId,
        currency: params.currency,
        amountMinor: params.amountMinor,
        summary: `Live payout blocked until organisation KYB verification completes (status: ${profile.kybStatus}).`,
      });
      alertsTriggered.push(alert.id);
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Live organisation withdrawals require verified KYB business status.',
        alertsTriggered,
      };
    }
  }

  return {
    allowed: true,
    statusCode: 200,
    alertsTriggered,
  };
}

export function listComplianceProfiles(db: TipstarsDb, limit = 100): ComplianceProfileRecord[] {
  const rows = db.raw
    .prepare('SELECT * FROM compliance_profiles ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, any>>;
  return rows.map(mapComplianceProfileRow);
}

export function listComplianceAlerts(
  db: TipstarsDb,
  statusFilter = 'all',
  limit = 100
): ComplianceAlertRecord[] {
  const rows =
    statusFilter && statusFilter !== 'all'
      ? (db.raw
          .prepare('SELECT * FROM compliance_alerts WHERE status = ? ORDER BY created_at DESC LIMIT ?')
          .all(statusFilter, limit) as Array<Record<string, any>>)
      : (db.raw
          .prepare('SELECT * FROM compliance_alerts ORDER BY created_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, any>>);
  return rows.map(mapComplianceAlertRow);
}

export function resolveComplianceAlert(
  db: TipstarsDb,
  params: {
    alertId: string;
    status: 'reviewing' | 'cleared' | 'blocked';
    resolutionNotes?: string;
    reviewerUserId: string;
  }
): ComplianceAlertRecord {
  const existing = db.raw
    .prepare('SELECT * FROM compliance_alerts WHERE id = ?')
    .get(params.alertId) as Record<string, any> | undefined;
  if (!existing) {
    throw new Error('Compliance alert not found.');
  }
  const now = new Date().toISOString();
  db.raw
    .prepare(
      `UPDATE compliance_alerts
       SET status = ?, resolution_notes = ?, reviewed_by_user_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      params.status,
      params.resolutionNotes?.trim().slice(0, 400) || null,
      params.reviewerUserId,
      now,
      existing.id
    );
  const updated = db.raw
    .prepare('SELECT * FROM compliance_alerts WHERE id = ?')
    .get(existing.id) as Record<string, any>;
  return mapComplianceAlertRow(updated);
}

export function getDataProtectionAndRetentionReport(db: TipstarsDb) {
  const rules = getComplianceRulesConfig(db);
  const logCutoff = new Date(
    Date.now() - rules.retentionDaysLogs * 24 * 60 * 60 * 1000
  ).toISOString();
  const txCount = (db.raw.prepare('SELECT COUNT(*) as cnt FROM ledger_transactions').get() as { cnt: number }).cnt;
  const expiredSecurityLogs = (
    db.raw.prepare('SELECT COUNT(*) as cnt FROM security_events WHERE created_at < ?').get(logCutoff) as {
      cnt: number;
    }
  ).cnt;
  const deletionQueue = (
    db.raw
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE account_status = 'deletion_requested'")
      .get() as { cnt: number }
  ).cnt;
  return {
    dataProtectionMode: rules.dataProtectionMode,
    retentionDaysTransactions: rules.retentionDaysTransactions,
    retentionDaysLogs: rules.retentionDaysLogs,
    retentionDaysDeletedAccounts: rules.retentionDaysDeletedAccounts,
    immutableFinancialRecordsCount: txCount,
    expiredSecurityLogsEligibleForPurge: expiredSecurityLogs,
    pendingAccountDeletionRequests: deletionQueue,
    checkedAt: new Date().toISOString(),
  };
}
