export type CategoryId = string;

export type AccountType = 'supporter' | 'creator' | 'organisation' | 'administrator';

export type AdminRoleId =
  | 'super_admin'
  | 'finance_admin'
  | 'compliance_admin'
  | 'support_admin'
  | 'content_moderator';

export type AdminPermission =
  | 'users:read'
  | 'users:manage'
  | 'users:suspend'
  | 'users:verify'
  | 'security_logs:read'
  | 'organisations:read'
  | 'creators:financials'
  | 'financials:read'
  | 'financials:manage'
  | 'compliance:manage'
  | 'categories:manage'
  | 'content:manage'
  | 'reports:export'
  | 'audit_logs:read'
  | 'admins:manage';

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'users:read',
  'users:manage',
  'users:suspend',
  'users:verify',
  'security_logs:read',
  'organisations:read',
  'creators:financials',
  'financials:read',
  'financials:manage',
  'compliance:manage',
  'categories:manage',
  'content:manage',
  'reports:export',
  'audit_logs:read',
  'admins:manage',
];

export const ADMIN_ROLE_PRESETS: Record<
  AdminRoleId,
  { label: string; description: string; permissions: AdminPermission[] }
> = {
  super_admin: {
    label: 'Super Administrator',
    description: 'Full platform governance, administrator role assignment, financials, compliance, and audit logs.',
    permissions: ALL_ADMIN_PERMISSIONS,
  },
  finance_admin: {
    label: 'Finance Administrator',
    description: 'Transaction verification, withdrawal approvals, refunds, disputes, commission settings, reconciliation, and financial exports.',
    permissions: [
      'financials:read',
      'financials:manage',
      'creators:financials',
      'reports:export',
      'audit_logs:read',
    ],
  },
  compliance_admin: {
    label: 'Compliance Administrator',
    description: 'Account verification, suspensions, organisation checks, moderation reviews, security logs, and compliance exports.',
    permissions: [
      'users:read',
      'users:suspend',
      'users:verify',
      'organisations:read',
      'compliance:manage',
      'security_logs:read',
      'audit_logs:read',
      'reports:export',
    ],
  },
  support_admin: {
    label: 'Support Administrator',
    description: 'Account lookup, verification assistance, report triage, and read-only transaction investigation.',
    permissions: [
      'users:read',
      'users:verify',
      'organisations:read',
      'compliance:manage',
      'financials:read',
    ],
  },
  content_moderator: {
    label: 'Content Moderator',
    description: 'Category management, featured creators and projects, homepage editorial copy, and content moderation.',
    permissions: ['categories:manage', 'content:manage', 'compliance:manage', 'users:read'],
  },
};

export interface CategoryInfo {
  id: string;
  slug: string;
  name: string;
  shortLabel: string;
  description: string;
  isActive: boolean;
  sortOrder: number;
}

export interface SocialLinks {
  website?: string;
  github?: string;
  x?: string;
  linkedin?: string;
  youtube?: string;
}

export interface PortfolioItem {
  id: string;
  title: string;
  summary: string;
  url?: string;
}

export interface CreatorProfile {
  id: string;
  userId?: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  coverImageUrl?: string;
  bio: string;
  country?: string;
  location?: string;
  category: CategoryId;
  portfolio: PortfolioItem[];
  socialLinks: SocialLinks;
  supportMessage?: string;
  supportEnabled: boolean;
  publicSupportActivityEnabled: boolean;
  isFeatured: boolean;
  isTrending: boolean;
  isHidden?: boolean;
  createdAt: string;
}

export interface ProjectUpdate {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
}

export interface PublicSupportEntry {
  id: string;
  supporterName: string;
  note: string;
  createdAt: string;
}

export type ProjectStatus = 'published' | 'archived';

export interface ProjectRecord {
  id: string;
  slug: string;
  creatorUsername: string;
  organisationId?: string | null;
  title: string;
  summary: string;
  description: string;
  category: CategoryId;
  status: ProjectStatus;
  images: string[];
  updates: ProjectUpdate[];
  publicSupportActivityPermitted: boolean;
  publicSupportActivity: PublicSupportEntry[];
  isTrending: boolean;
  isFeatured?: boolean;
  isHidden?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface CreatorDetailResponse {
  creator: CreatorProfile;
  projects: ProjectRecord[];
  recentPublicSupport: PublicSupportEntry[];
}

export interface ProjectDetailResponse {
  project: ProjectRecord;
  creator: CreatorProfile | null;
}

export interface UserPreferences {
  productUpdatesEmail: boolean;
  creatorDigestEmail: boolean;
  securityAlertsEmail: boolean;
  inAppTips: boolean;
  inAppProjectUpdates: boolean;
}

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  username: string;
  email: string;
  country: string;
  accountType: AccountType;
  adminRole?: AdminRoleId | null;
  adminPermissions: AdminPermission[];
  emailVerified: boolean;
  mfaEnabled: boolean;
  googleLinked: boolean;
  accountStatus: 'active' | 'suspended' | 'deletion_requested';
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  deletionRequestedAt: string | null;
  termsAcceptedAt: string;
  privacyAcceptedAt: string;
  createdAt: string;
  preferences: UserPreferences;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface OrganisationMemberInfo {
  userId: string;
  fullName: string;
  username: string;
  memberRole: 'owner' | 'manager' | 'member';
  addedAt: string;
}

export interface OrganisationWorkspace {
  id: string;
  name: string;
  slug: string;
  country: string;
  description: string;
  category?: string;
  website?: string;
  avatarUrl?: string;
  coverImageUrl?: string;
  isVerified: boolean;
  ownerUserId: string;
  memberRole: 'owner' | 'manager' | 'member';
  createdAt: string;
}

export interface ModerationReport {
  id: string;
  reporterUserId: string | null;
  reporterLabel: string;
  targetType: 'creator' | 'project';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'under_review' | 'resolved_action_taken' | 'dismissed';
  resolutionNotes: string | null;
  reviewedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityEventRecord {
  id: string;
  userId: string | null;
  eventType: string;
  outcome: 'success' | 'failure' | 'blocked';
  ipAddress: string;
  detail: string;
  createdAt: string;
}

export type TtsVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export const DEFAULT_TIPSTARS_CATEGORIES: CategoryInfo[] = [
  {
    id: 'technology',
    slug: 'technology',
    name: 'Technology',
    shortLabel: 'Technology',
    description: 'Hardware prototypes, embedded systems, robotics, and emerging technical builds.',
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'software',
    slug: 'software',
    name: 'Software',
    shortLabel: 'Software',
    description: 'Developer tools, open-source libraries, web utilities, and independent apps.',
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'design',
    slug: 'design',
    name: 'Design',
    shortLabel: 'Design',
    description: 'Industrial design, interfaces, typography, and architectural visual systems.',
    isActive: true,
    sortOrder: 3,
  },
  {
    id: 'art',
    slug: 'art',
    name: 'Art',
    shortLabel: 'Art',
    description: 'Illustration, visual storytelling, digital sculpture, and fine creative craft.',
    isActive: true,
    sortOrder: 4,
  },
  {
    id: 'music',
    slug: 'music',
    name: 'Music',
    shortLabel: 'Music',
    description: 'Independent composition, sound libraries, audio synthesis, and live production.',
    isActive: true,
    sortOrder: 5,
  },
  {
    id: 'education',
    slug: 'education',
    name: 'Education',
    shortLabel: 'Education',
    description: 'Interactive explainers, open curricula, study guides, and learning resources.',
    isActive: true,
    sortOrder: 6,
  },
  {
    id: 'entrepreneurship',
    slug: 'entrepreneurship',
    name: 'Entrepreneurship',
    shortLabel: 'Entrepreneurship',
    description: 'Bootstrapped ventures, independent products, and founder-led initiatives.',
    isActive: true,
    sortOrder: 7,
  },
  {
    id: 'innovation',
    slug: 'innovation',
    name: 'Innovation',
    shortLabel: 'Innovation',
    description: 'Applied research, experimental tooling, climate engineering, and novel prototypes.',
    isActive: true,
    sortOrder: 8,
  },
  {
    id: 'community-development',
    slug: 'community-development',
    name: 'Community development',
    shortLabel: 'Community',
    description: 'Civic tools, local initiatives, accessibility projects, and public-interest work.',
    isActive: true,
    sortOrder: 9,
  },
  {
    id: 'other',
    slug: 'other',
    name: 'Other',
    shortLabel: 'Other',
    description: 'Cross-disciplinary builds and independent creative projects of all kinds.',
    isActive: true,
    sortOrder: 10,
  },
];

// Alias kept for Phase 1 components while dynamic DB categories load
export const TIPSTARS_CATEGORIES = DEFAULT_TIPSTARS_CATEGORIES;

export const OFFICIAL_LOGO_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-08-03_at_23.14.53_a208dcd6.jpeg';

// ============================================================================
// PHASE 4: TIPPING, PAYMENTS, AND DOUBLE-ENTRY LEDGER TYPES
// ============================================================================

export type CurrencyCode = 'USD' | 'GBP' | 'EUR' | 'NGN' | 'KES' | 'GHS' | 'ZAR';

export interface CurrencyConfig {
  code: CurrencyCode;
  name: string;
  symbol: string;
  minorUnitName: string;
  minorUnitsPerMajor: number;
  minTipMinor: number;
  maxTipMinor: number;
  presetMinorAmounts: number[];
  supportedProviders: PaymentProviderId[];
}

export type TipFrequency = 'one_time' | 'monthly';

export type PaymentProviderId =
  | 'simulated_test'
  | 'paystack'
  | 'flutterwave'
  | 'international_card';

export type PaymentIntentStatus =
  | 'requires_payment'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'refunded'
  | 'disputed';

export interface ConversionPreview {
  chargeCurrency: string;
  referenceCurrency: string;
  conversionRate: number;
  conversionFeeBps: number;
  conversionFeeMinor: number;
  convertedGrossMinor: number;
  finalChargeMinor: number;
  rateSource: string;
  disclaimer: string;
}

export interface FeeBreakdown {
  currency: CurrencyCode;
  grossAmountMinor: number;
  providerFeeMinor: number;
  platformCommissionMinor: number;
  taxMinor: number;
  creatorNetMinor: number;
  platformCommissionBps: number;
  providerFeeBps: number;
  providerFixedFeeMinor: number;
  taxBps: number;
  conversionPreview?: ConversionPreview | null;
}

export interface ProviderCapability {
  id: PaymentProviderId;
  name: string;
  mode: 'TEST' | 'LIVE';
  liveEnabled: boolean;
  readinessChecks: {
    hasCredentials: boolean;
    providerApproved: boolean;
    complianceChecked: boolean;
    integrationTested: boolean;
  };
  supportedCurrencies: CurrencyCode[];
  supportedCountries: string[];
  supportsRefunds: boolean;
  supportsPayouts: boolean;
  supportsMarketplacePayouts: boolean;
  payoutNote: string;
  description: string;
}

export interface PaymentIntentRecord {
  id: string;
  transactionRef: string;
  idempotencyKey: string;
  provider: PaymentProviderId;
  providerReference: string;
  environment: 'TEST' | 'LIVE';
  isTest: boolean;
  creatorUsername: string;
  organisationId?: string | null;
  projectSlug: string | null;
  supporterUserId: string | null;
  supporterDisplayName: string;
  isAnonymous: boolean;
  note: string;
  frequency: TipFrequency;
  mandateId: string | null;
  currency: CurrencyCode;
  grossAmountMinor: number;
  providerFeeMinor: number;
  platformCommissionMinor: number;
  taxMinor: number;
  creatorNetMinor: number;
  status: PaymentIntentStatus;
  failureReason: string | null;
  verifiedWithProvider: boolean;
  displayCurrency?: string | null;
  conversionRateApplied?: number | null;
  conversionFeeMinor?: number;
  receiptAccessToken?: string;
  createdAt: string;
  updatedAt: string;
  settledAt: string | null;
}

export interface TipReceipt {
  id: string;
  receiptNumber: string;
  transactionRef: string;
  intentId: string;
  provider: PaymentProviderId;
  providerReference: string;
  isTest: boolean;
  creatorUsername: string;
  creatorDisplayName: string;
  projectSlug: string | null;
  supporterName: string;
  isAnonymous: boolean;
  frequency: TipFrequency;
  note: string;
  currency: CurrencyCode;
  grossAmountMinor: number;
  providerFeeMinor: number;
  platformCommissionMinor: number;
  taxMinor: number;
  creatorNetMinor: number;
  displayCurrency?: string | null;
  conversionRateApplied?: number | null;
  conversionFeeMinor?: number;
  status: PaymentIntentStatus;
  issuedAt: string;
}

export interface LedgerEntryRecord {
  id: string;
  transactionId: string;
  accountCode: string;
  currency: CurrencyCode;
  direction: 'debit' | 'credit';
  amountMinor: number;
  createdAt: string;
}

export interface LedgerTransactionRecord {
  id: string;
  reference: string;
  entryType:
    | 'tip_settlement'
    | 'tip_refund'
    | 'dispute_reserve'
    | 'dispute_release'
    | 'dispute_loss_reversal'
    | 'pending_clear'
    | 'creator_withdrawal'
    | 'withdrawal_hold'
    | 'withdrawal_failed_reversal';
  currency: CurrencyCode;
  creatorUsername: string | null;
  organisationId?: string | null;
  intentId: string | null;
  reversesTransactionId: string | null;
  description: string;
  isTest: boolean;
  totalDebitMinor: number;
  totalCreditMinor: number;
  balanced: boolean;
  createdAt: string;
  entries?: LedgerEntryRecord[];
}

export interface CreatorBalanceRecord {
  creatorUsername: string;
  currency: CurrencyCode;
  pendingMinor: number;
  availableMinor: number;
  reservedMinor: number;
  payoutHoldMinor: number;
  withdrawnMinor: number;
  updatedAt: string;
}

export interface CreatorNotification {
  id: string;
  creatorUsername: string;
  type:
    | 'tip_received'
    | 'tip_refunded'
    | 'dispute_opened'
    | 'dispute_resolved'
    | 'payout_requested'
    | 'payout_paid'
    | 'payout_failed'
    | 'payout_account_verified';
  title: string;
  message: string;
  transactionRef: string | null;
  isTest: boolean;
  isRead: boolean;
  createdAt: string;
}

export interface RecurringMandateRecord {
  id: string;
  supporterUserId: string;
  creatorUsername: string;
  projectSlug: string | null;
  provider: PaymentProviderId;
  currency: CurrencyCode;
  grossAmountMinor: number;
  frequency: 'monthly';
  isAnonymous: boolean;
  note: string;
  status: 'active' | 'paused' | 'cancelled';
  isTest: boolean;
  nextBillingAt: string;
  lastBilledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeRecord {
  id: string;
  intentId: string;
  transactionRef: string;
  creatorUsername: string;
  currency: CurrencyCode;
  amountMinor: number;
  reason: string;
  status: 'open' | 'won' | 'lost';
  resolutionNotes: string | null;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderEventLog {
  id: string;
  provider: PaymentProviderId;
  eventId: string;
  eventType: string;
  providerReference: string | null;
  signatureVerified: boolean;
  processingStatus: 'processed' | 'duplicate_rejected' | 'signature_rejected' | 'ignored' | 'failed';
  detail: string;
  createdAt: string;
}

export interface PlatformFinancialConfig {
  commissionBps: number;
  taxBps: number;
  holdNewTipsPending: boolean;
  liveProcessingApproved: boolean;
  complianceVerified: boolean;
  requireAdminPayoutApproval: boolean;
  payoutAutoApproveMaxMinor: number;
  updatedAt: string;
}

export interface ReconciliationSummary {
  checkedAt: string;
  totalTransactions: number;
  unbalancedTransactions: number;
  balanceMismatches: Array<{
    ownerType?: 'creator' | 'organisation';
    creatorUsername: string;
    currency: CurrencyCode;
    expectedAvailableMinor: number;
    actualAvailableMinor: number;
    expectedPendingMinor: number;
    actualPendingMinor: number;
    expectedReservedMinor: number;
    actualReservedMinor: number;
    expectedPayoutHoldMinor?: number;
    actualPayoutHoldMinor?: number;
    expectedWithdrawnMinor: number;
    actualWithdrawnMinor: number;
  }>;
  allBalanced: boolean;
}

export const SUPPORTED_CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  USD: {
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    minorUnitName: 'cents',
    minorUnitsPerMajor: 100,
    minTipMinor: 100,
    maxTipMinor: 500000,
    presetMinorAmounts: [500, 1000, 2500, 5000],
    supportedProviders: ['simulated_test', 'international_card', 'flutterwave'],
  },
  GBP: {
    code: 'GBP',
    name: 'British Pound',
    symbol: '£',
    minorUnitName: 'pence',
    minorUnitsPerMajor: 100,
    minTipMinor: 100,
    maxTipMinor: 500000,
    presetMinorAmounts: [500, 1000, 2000, 5000],
    supportedProviders: ['simulated_test', 'international_card', 'flutterwave'],
  },
  EUR: {
    code: 'EUR',
    name: 'Euro',
    symbol: '€',
    minorUnitName: 'cents',
    minorUnitsPerMajor: 100,
    minTipMinor: 100,
    maxTipMinor: 500000,
    presetMinorAmounts: [500, 1000, 2500, 5000],
    supportedProviders: ['simulated_test', 'international_card', 'flutterwave'],
  },
  NGN: {
    code: 'NGN',
    name: 'Nigerian Naira',
    symbol: '₦',
    minorUnitName: 'kobo',
    minorUnitsPerMajor: 100,
    minTipMinor: 50000,
    maxTipMinor: 500000000,
    presetMinorAmounts: [100000, 250000, 500000, 1000000],
    supportedProviders: ['simulated_test', 'paystack', 'flutterwave'],
  },
  KES: {
    code: 'KES',
    name: 'Kenyan Shilling',
    symbol: 'KSh',
    minorUnitName: 'cents',
    minorUnitsPerMajor: 100,
    minTipMinor: 10000,
    maxTipMinor: 50000000,
    presetMinorAmounts: [25000, 50000, 100000, 250000],
    supportedProviders: ['simulated_test', 'paystack', 'flutterwave'],
  },
  GHS: {
    code: 'GHS',
    name: 'Ghanaian Cedi',
    symbol: 'GH₵',
    minorUnitName: 'pesewas',
    minorUnitsPerMajor: 100,
    minTipMinor: 500,
    maxTipMinor: 5000000,
    presetMinorAmounts: [2000, 5000, 10000, 25000],
    supportedProviders: ['simulated_test', 'paystack', 'flutterwave'],
  },
  ZAR: {
    code: 'ZAR',
    name: 'South African Rand',
    symbol: 'R',
    minorUnitName: 'cents',
    minorUnitsPerMajor: 100,
    minTipMinor: 2000,
    maxTipMinor: 10000000,
    presetMinorAmounts: [5000, 10000, 25000, 50000],
    supportedProviders: ['simulated_test', 'paystack', 'flutterwave'],
  },
};

// ============================================================================
// PHASE 5: DASHBOARDS & WITHDRAWAL SYSTEM TYPES
// ============================================================================

export type PayoutOwnerType = 'creator' | 'organisation';
export type PayoutProviderId = 'simulated_test' | 'paystack_transfer' | 'flutterwave_transfer' | 'international_wire';
export type PayoutAccountType = 'bank_transfer' | 'mobile_money' | 'international_bank';
export type PayoutAccountVerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type WithdrawalStatus =
  | 'pending_approval'
  | 'approved'
  | 'processing'
  | 'paid'
  | 'failed'
  | 'cancelled';

export const MIN_WITHDRAWAL_MINOR: Record<CurrencyCode, number> = {
  USD: 1000, // $10.00
  GBP: 1000, // £10.00
  EUR: 1000, // €10.00
  NGN: 500000, // ₦5,000.00
  KES: 100000, // KSh 1,000.00
  GHS: 5000, // GH₵50.00
  ZAR: 10000, // R100.00
};

export interface PayoutAccountRecord {
  id: string;
  ownerType: PayoutOwnerType;
  ownerId: string;
  provider: PayoutProviderId;
  accountType: PayoutAccountType;
  currency: CurrencyCode;
  country: string;
  bankName: string;
  accountHolderName: string;
  accountNumberLast4: string;
  accountNumberMasked: string;
  verificationStatus: PayoutAccountVerificationStatus;
  verificationNote: string | null;
  verifiedAt: string | null;
  isDefault: boolean;
  isTest: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawalRequestRecord {
  id: string;
  payoutRef: string;
  ownerType: PayoutOwnerType;
  ownerId: string;
  requestedByUserId: string;
  payoutAccountId: string;
  payoutAccountMasked: string;
  bankName: string;
  currency: CurrencyCode;
  amountMinor: number;
  feeMinor: number;
  netPayoutMinor: number;
  minWithdrawalMinor: number;
  provider: PayoutProviderId;
  providerTransferRef: string | null;
  status: WithdrawalStatus;
  requiresAdminApproval: boolean;
  approvedByUserId: string | null;
  failureReason: string | null;
  isTest: boolean;
  ledgerHoldTxId: string | null;
  ledgerSettleTxId: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
}

export interface PayoutProviderCapability {
  id: PayoutProviderId;
  name: string;
  mode: 'TEST' | 'LIVE';
  liveEnabled: boolean;
  supportedCurrencies: CurrencyCode[];
  description: string;
}

export interface UserNotificationRecord {
  id: string;
  userId: string;
  type: 'tip_sent' | 'receipt_issued' | 'recurring_update' | 'payout_update' | 'security_alert';
  title: string;
  message: string;
  reference: string | null;
  isTest: boolean;
  isRead: boolean;
  createdAt: string;
}

export interface SupportedCreatorSummary {
  creator: CreatorProfile;
  tipCount: number;
  totalsByCurrency: Array<{ currency: CurrencyCode; grossMinor: number }>;
  lastSupportedAt: string;
}

export interface DashboardTimeSeriesPoint {
  date: string;
  label: string;
  grossMinor: number;
  netMinor: number;
  tipCount: number;
}

export interface SupporterDashboardData {
  overview: {
    totalTipsSent: number;
    uniqueCreatorsSupported: number;
    savedCreatorsCount: number;
    activeRecurringCount: number;
    totalsByCurrency: Array<{ currency: CurrencyCode; grossMinor: number }>;
  };
  myTips: PaymentIntentRecord[];
  supportedCreators: SupportedCreatorSummary[];
  savedCreators: Array<{ savedAt: string; creator: CreatorProfile }>;
  recurringSupport: RecurringMandateRecord[];
  receipts: TipReceipt[];
  notifications: UserNotificationRecord[];
  unreadNotificationCount: number;
}

export interface CreatorDashboardData {
  creator: CreatorProfile;
  overview: {
    totalTipsCount: number;
    uniqueSupportersCount: number;
    publishedProjectsCount: number;
    archivedProjectsCount: number;
    verifiedPayoutAccountsCount: number;
  };
  balances: CreatorBalanceRecord[];
  earningsByCurrency: Array<{
    currency: CurrencyCode;
    grossMinor: number;
    feesAndCommissionMinor: number;
    netMinor: number;
    availableMinor: number;
    pendingMinor: number;
    reservedMinor: number;
    payoutHoldMinor: number;
    withdrawnMinor: number;
  }>;
  supporterActivity: Array<{
    id: string;
    transactionRef: string;
    supporterName: string;
    isAnonymous: boolean;
    note: string;
    currency: CurrencyCode;
    grossAmountMinor: number;
    creatorNetMinor: number;
    projectSlug: string | null;
    status: PaymentIntentStatus;
    isTest: boolean;
    createdAt: string;
  }>;
  tipHistory: PaymentIntentRecord[];
  projects: ProjectRecord[];
  analytics: {
    seriesByCurrency: Record<CurrencyCode, DashboardTimeSeriesPoint[]>;
    currencyMix: Array<{ currency: CurrencyCode; netMinor: number; tipCount: number }>;
    topProjects: Array<{ projectSlug: string; tipCount: number; currencies: CurrencyCode[] }>;
  };
  payoutAccounts: PayoutAccountRecord[];
  withdrawals: WithdrawalRequestRecord[];
  payoutProviders: PayoutProviderCapability[];
  minWithdrawalByCurrency: Record<CurrencyCode, number>;
  accountVerification: {
    emailVerified: boolean;
    mfaEnabled: boolean;
    hasPayoutAccount: boolean;
    hasVerifiedPayoutAccount: boolean;
    profileComplete: boolean;
    accountStatus: string;
  };
  notifications: CreatorNotification[];
  unreadNotificationCount: number;
  ledgerTransactions: LedgerTransactionRecord[];
}

export interface OrganisationStatementLine {
  period: string;
  currency: CurrencyCode;
  tipCount: number;
  grossMinor: number;
  feesAndCommissionMinor: number;
  netMinor: number;
  withdrawnMinor: number;
}

export interface OrganisationDashboardData {
  organisation: OrganisationWorkspace;
  currentMemberRole: 'owner' | 'manager' | 'member' | 'admin_observer';
  overview: {
    teamMembersCount: number;
    projectsCount: number;
    supportReceivedCount: number;
    totalsByCurrency: Array<{
      currency: CurrencyCode;
      grossMinor: number;
      netMinor: number;
      availableMinor: number;
      pendingMinor: number;
      reservedMinor: number;
      payoutHoldMinor: number;
      withdrawnMinor: number;
    }>;
  };
  members: OrganisationMemberInfo[];
  projects: ProjectRecord[];
  supportReceived: PaymentIntentRecord[];
  balances: CreatorBalanceRecord[];
  ledgerTransactions: LedgerTransactionRecord[];
  statements: OrganisationStatementLine[];
  payoutAccounts: PayoutAccountRecord[];
  withdrawals: WithdrawalRequestRecord[];
  payoutProviders: PayoutProviderCapability[];
  minWithdrawalByCurrency: Record<CurrencyCode, number>;
  permissionsMatrix: Array<{
    role: 'owner' | 'manager' | 'member';
    manageProfile: boolean;
    manageTeam: boolean;
    publishProjects: boolean;
    viewFinancialsAndStatements: boolean;
    managePayoutAccountsAndWithdrawals: boolean;
  }>;
}

// ============================================================================
// PHASE 6: ADMINISTRATION PORTAL & IMMUTABLE AUDIT LOG TYPES
// ============================================================================

export interface HomepageContentConfig {
  heroKicker: string;
  heroHeadline: string;
  heroSubheadline: string;
  primaryCtaLabel: string;
  secondaryCtaLabel: string;
  whyHeadline: string;
  becomeCreatorHeadline: string;
  announcementBanner: string | null;
  updatedAt: string;
}

export interface AdminAuditLogRecord {
  id: string;
  actorUserId: string;
  actorUsername: string;
  actorRole: string;
  actionType: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata: Record<string, unknown>;
  confirmationUsed: boolean;
  ipAddress: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface AdminUserListItem {
  id: string;
  fullName: string;
  username: string;
  emailMasked: string;
  country: string;
  accountType: AccountType;
  adminRole: AdminRoleId | null;
  adminPermissions: AdminPermission[];
  emailVerified: boolean;
  mfaEnabled: boolean;
  accountStatus: 'active' | 'suspended' | 'deletion_requested';
  suspendedAt: string | null;
  suspensionReason: string | null;
  createdAt: string;
}

export interface AdminUserDetailResponse {
  user: AdminUserListItem;
  creatorProfile: CreatorProfile | null;
  organisations: Array<{
    id: string;
    name: string;
    slug: string;
    memberRole: 'owner' | 'manager' | 'member';
    isVerified: boolean;
  }>;
  reportsAgainstUser: ModerationReport[];
  recentSecurityEventsCount: number;
}

export interface AdminPortalOverview {
  metrics: {
    registeredUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    activeCreators: number;
    organisations: number;
    verifiedOrganisations: number;
    totalTipsCount: number;
    succeededTipsCount: number;
    failedTipsCount: number;
    pendingWithdrawalsCount: number;
    openDisputesCount: number;
    openReportsCount: number;
    suspiciousEventsCount: number;
  };
  grossTransactionByCurrency: Array<{
    currency: CurrencyCode;
    grossMinor: number;
    netMinor: number;
    tipCount: number;
  }>;
  platformRevenueByCurrency: Array<{
    currency: CurrencyCode;
    commissionMinor: number;
    taxMinor: number;
  }>;
  pendingWithdrawalsByCurrency: Array<{
    currency: CurrencyCode;
    amountMinor: number;
    count: number;
  }>;
  recentSuspiciousEvents: SecurityEventRecord[];
}

// ============================================================================
// PHASE 7: INTERNATIONAL EXPANSION & COMPLIANCE READINESS
// ============================================================================

export interface ConfigurableCurrencyRecord {
  code: string;
  name: string;
  symbol: string;
  minorUnitName: string;
  minorUnitsPerMajor: number;
  isInitialDefault: boolean;
  isEnabled: boolean;
  minTipMinor: number;
  maxTipMinor: number;
  minWithdrawalMinor: number;
  presetMinorAmounts: number[];
  supportedProviders: PaymentProviderId[];
  allowedCountries: string[];
  unitsPerUsd: number;
  fxConversionFeeBps: number;
  updatedAt: string;
}

export interface ProviderReconciliationResult {
  provider: PaymentProviderId;
  checkedAt: string;
  intentsChecked: number;
  matchedCount: number;
  discrepancies: Array<{
    intentId: string;
    transactionRef: string;
    providerReference: string;
    reason: string;
  }>;
  healthy: boolean;
}

export type KycStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type KybStatus = 'not_applicable' | 'unverified' | 'pending' | 'verified' | 'rejected';
export type SanctionsStatus = 'clear' | 'pending' | 'flagged' | 'blocked';
export type AmlRiskLevel = 'low' | 'medium' | 'high' | 'blocked';

export interface ComplianceProfileRecord {
  id: string;
  subjectType: 'user' | 'organisation';
  subjectId: string;
  kycStatus: KycStatus;
  kybStatus: KybStatus;
  tier: 'tier_0' | 'tier_1_basic' | 'tier_2_full';
  country: string;
  legalName: string | null;
  registrationNumber: string | null;
  documentType: string | null;
  documentLast4: string | null;
  sanctionsStatus: SanctionsStatus;
  sanctionsScreenedAt: string | null;
  amlRiskLevel: AmlRiskLevel;
  reviewNotes: string | null;
  reviewedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ComplianceRulesConfig {
  blockedCountries: string[];
  restrictedCountries: string[];
  sanctionsScreeningEnabled: boolean;
  amlMonitoringEnabled: boolean;
  fraudVelocityMaxTips1h: number;
  amlHighValueThresholdUsdMinor: number;
  requireKycForLivePayouts: boolean;
  requireKybForOrgLivePayouts: boolean;
  dataProtectionMode: string;
  retentionDaysTransactions: number;
  retentionDaysLogs: number;
  retentionDaysDeletedAccounts: number;
  updatedAt: string;
}

export interface ComplianceAlertRecord {
  id: string;
  alertType:
    | 'sanctions_match'
    | 'aml_high_value'
    | 'fraud_velocity'
    | 'blocked_country'
    | 'kyc_required'
    | 'kyb_required';
  severity: 'low' | 'medium' | 'high' | 'critical';
  subjectType: string;
  subjectId: string;
  currency: string | null;
  amountMinor: number | null;
  country: string | null;
  summary: string;
  status: 'open' | 'reviewing' | 'cleared' | 'blocked';
  resolutionNotes: string | null;
  reviewedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MobileDeviceRecord {
  id: string;
  userId: string;
  platform: 'android' | 'ios';
  deviceLabel: string;
  appVersion: string;
  biometricReady: boolean;
  lastSeenAt: string;
  createdAt: string;
}




