import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { openTipstarsDb, type TipstarsDb } from './db.ts';
import {
  buildOtpAuthUri,
  createRateLimiter,
  detectImageMimeFromMagicBytes,
  extensionForMime,
  generateOpaqueToken,
  generateTotpSecret,
  getClientIp,
  hashPassword,
  hashToken,
  isValidEmail,
  isValidUsername,
  logSecurityEvent,
  normalizeUsername,
  sanitizeHttpUrl,
  sanitizeImageUrl,
  verifyPassword,
  verifyTotpCode,
} from './security.ts';
import {
  ALL_ADMIN_PERMISSIONS,
  MIN_WITHDRAWAL_MINOR,
  SUPPORTED_CURRENCIES,
  type AccountType,
  type AdminPermission,
  type AdminRoleId,
  type AuthenticatedUser,
  type CategoryId,
  type CategoryInfo,
  type CreatorDashboardData,
  type CreatorProfile,
  type CurrencyCode,
  type DashboardTimeSeriesPoint,
  type ModerationReport,
  type OrganisationDashboardData,
  type OrganisationMemberInfo,
  type OrganisationStatementLine,
  type OrganisationWorkspace,
  type PaymentProviderId,
  type PayoutAccountType,
  type PayoutOwnerType,
  type PayoutProviderId,
  type PortfolioItem,
  type ProjectRecord,
  type ProjectStatus,
  type ProjectUpdate,
  type PublicSupportEntry,
  type SecurityEventRecord,
  type SessionInfo,
  type SocialLinks,
  type SupporterDashboardData,
  type SupportedCreatorSummary,
  type TipFrequency,
  type TtsVoiceName,
  type UserNotificationRecord,
  type UserPreferences,
} from '../types/tipstars.ts';
import {
  PaymentDomainError,
  ProviderAdapterError,
  approveWithdrawalRequest,
  calculateFeeBreakdown,
  clearCreatorPendingBalance,
  ensureProviderSimulationTable,
  fetchLedgerTransactionsWithEntries,
  getCurrencyConfig,
  getPlatformFinancialConfig,
  getProviderAdapter,
  isValidCurrency,
  isValidPayoutAccountType,
  isValidPayoutProvider,
  isValidProvider,
  listCurrencyConfigs,
  listPayoutProviderCapabilities,
  listProviderCapabilities,
  mapBalanceRow,
  mapDisputeRow,
  mapIntentRow,
  mapMandateRow,
  mapNotificationRow,
  mapPayoutAccountRow,
  mapProviderEventRow,
  mapReceiptRow,
  mapWithdrawalRow,
  openTipDispute,
  postTipRefund,
  processSignedPaymentWebhook,
  recordCreatorWithdrawal,
  registerPayoutAccount,
  requestWithdrawal,
  resolveTipDispute,
  resolveWithdrawalOutcome,
  runLedgerReconciliation,
  verifyPayoutAccount,
  type DbIntentRow,
} from './payments.ts';
import {
  evaluatePaymentCompliance,
  getOrCreateComplianceProfile,
  submitKycKybProfile,
} from './compliance.ts';
import { mountAdminPortalRoutes } from './adminPortal.ts';

const VALID_VOICES: TtsVoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
const PUBLIC_ACCOUNT_TYPES: AccountType[] = ['supporter', 'creator', 'organisation'];

interface DbUserRow {
  id: string;
  full_name: string;
  username: string;
  email: string;
  password_hash: string | null;
  country: string;
  account_type: AccountType;
  admin_role: AdminRoleId | null;
  admin_permissions: string;
  email_verified: number;
  google_uid: string | null;
  mfa_enabled: number;
  mfa_secret: string | null;
  mfa_backup_hashes: string;
  terms_accepted_at: string;
  privacy_accepted_at: string;
  account_status: 'active' | 'suspended' | 'deletion_requested';
  suspended_at: string | null;
  suspension_reason: string | null;
  deletion_requested_at: string | null;
  deletion_reason: string | null;
  created_at: string;
  updated_at: string;
}

interface DbPrefRow {
  user_id: string;
  product_updates_email: number;
  creator_digest_email: number;
  security_alerts_email: number;
  in_app_tips: number;
  in_app_project_updates: number;
}

interface DbCategoryRow {
  id: string;
  slug: string;
  name: string;
  short_label: string;
  description: string;
  is_active: number;
  sort_order: number;
  created_at: string;
}

interface DbCreatorRow {
  id: string;
  user_id: string | null;
  username: string;
  display_name: string;
  avatar_url: string | null;
  cover_image_url: string | null;
  bio: string;
  country: string | null;
  location: string | null;
  category: string;
  portfolio_json: string;
  social_links_json: string;
  support_message: string | null;
  support_enabled: number;
  public_support_activity_enabled: number;
  is_featured: number;
  is_trending: number;
  is_hidden: number;
  created_at: string;
}

interface DbProjectRow {
  id: string;
  slug: string;
  creator_username: string;
  organisation_id: string | null;
  title: string;
  summary: string;
  description: string;
  category: string;
  status: ProjectStatus;
  images_json: string;
  updates_json: string;
  public_support_activity_permitted: number;
  public_support_activity_json: string;
  is_trending: number;
  is_featured: number;
  is_hidden: number;
  created_at: string;
  updated_at: string | null;
}

interface DbOrgRow {
  id: string;
  name: string;
  slug: string;
  country: string;
  description: string;
  category: string;
  website: string | null;
  avatar_url: string | null;
  cover_image_url: string | null;
  is_verified: number;
  owner_user_id: string;
  member_role?: 'owner' | 'manager' | 'member';
  created_at: string;
}

interface DbReportRow {
  id: string;
  reporter_user_id: string | null;
  reporter_label: string;
  target_type: 'creator' | 'project';
  target_id: string;
  reason: string;
  details: string;
  status: 'open' | 'under_review' | 'resolved_action_taken' | 'dismissed';
  resolution_notes: string | null;
  reviewed_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
  authSessionId?: string;
}

export interface CreateAppOptions {
  dbPath?: string;
  loginRateLimitMax?: number;
  authRateLimitMax?: number;
  trustProxy?: boolean;
  verifyGoogleIdToken?: (idToken: string) => Promise<{
    uid: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>;
}

function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCategoryRow(row: DbCategoryRow): CategoryInfo {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortLabel: row.short_label,
    description: row.description,
    isActive: row.is_active === 1,
    sortOrder: row.sort_order,
  };
}

function mapCreatorRow(row: DbCreatorRow): CreatorProfile {
  return {
    id: row.id,
    userId: row.user_id || undefined,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url || undefined,
    coverImageUrl: row.cover_image_url || undefined,
    bio: row.bio,
    country: row.country || undefined,
    location: row.location || undefined,
    category: (row.category || 'other') as CategoryId,
    portfolio: safeJsonParse<PortfolioItem[]>(row.portfolio_json, []),
    socialLinks: safeJsonParse<SocialLinks>(row.social_links_json, {}),
    supportMessage: row.support_message || undefined,
    supportEnabled: row.support_enabled !== 0,
    publicSupportActivityEnabled: row.public_support_activity_enabled === 1,
    isFeatured: row.is_featured === 1,
    isTrending: row.is_trending === 1,
    isHidden: row.is_hidden === 1,
    createdAt: row.created_at,
  };
}

function mapProjectRow(row: DbProjectRow): ProjectRecord {
  return {
    id: row.id,
    slug: row.slug,
    creatorUsername: row.creator_username,
    organisationId: row.organisation_id || null,
    title: row.title,
    summary: row.summary,
    description: row.description,
    category: (row.category || 'other') as CategoryId,
    status: row.status === 'archived' ? 'archived' : 'published',
    images: safeJsonParse<string[]>(row.images_json, []),
    updates: safeJsonParse<ProjectUpdate[]>(row.updates_json, []),
    publicSupportActivityPermitted: row.public_support_activity_permitted === 1,
    publicSupportActivity: safeJsonParse<PublicSupportEntry[]>(row.public_support_activity_json, []),
    isTrending: row.is_trending === 1,
    isFeatured: row.is_featured === 1,
    isHidden: row.is_hidden === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at || undefined,
  };
}

function mapOrgRow(row: DbOrgRow): OrganisationWorkspace {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    country: row.country,
    description: row.description || '',
    category: row.category || 'community-development',
    website: row.website || undefined,
    avatarUrl: row.avatar_url || undefined,
    coverImageUrl: row.cover_image_url || undefined,
    isVerified: row.is_verified !== 0,
    ownerUserId: row.owner_user_id,
    memberRole: row.member_role || 'member',
    createdAt: row.created_at,
  };
}

function mapReportRow(row: DbReportRow): ModerationReport {
  return {
    id: row.id,
    reporterUserId: row.reporter_user_id,
    reporterLabel: row.reporter_label,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    details: row.details,
    status: row.status,
    resolutionNotes: row.resolution_notes,
    reviewedByUserId: row.reviewed_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapUserRow(row: DbUserRow, prefRow?: DbPrefRow): AuthenticatedUser {
  const preferences: UserPreferences = prefRow
    ? {
        productUpdatesEmail: prefRow.product_updates_email === 1,
        creatorDigestEmail: prefRow.creator_digest_email === 1,
        securityAlertsEmail: prefRow.security_alerts_email === 1,
        inAppTips: prefRow.in_app_tips === 1,
        inAppProjectUpdates: prefRow.in_app_project_updates === 1,
      }
    : {
        productUpdatesEmail: false,
        creatorDigestEmail: true,
        securityAlertsEmail: true,
        inAppTips: true,
        inAppProjectUpdates: true,
      };

  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    country: row.country,
    accountType: row.account_type,
    adminRole: row.admin_role || (row.account_type === 'administrator' ? 'super_admin' : null),
    adminPermissions: safeJsonParse<AdminPermission[]>(row.admin_permissions, []),
    emailVerified: row.email_verified === 1,
    mfaEnabled: row.mfa_enabled === 1,
    googleLinked: Boolean(row.google_uid),
    accountStatus: row.account_status,
    suspendedAt: row.suspended_at || null,
    suspensionReason: row.suspension_reason || null,
    deletionRequestedAt: row.deletion_requested_at,
    termsAcceptedAt: row.terms_accepted_at,
    privacyAcceptedAt: row.privacy_accepted_at,
    createdAt: row.created_at,
    preferences,
  };
}

function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw.projectId;
  } catch {
    return null;
  }
}

function verifyFirebaseGoogleToken(idToken: string) {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project is not configured.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAdminAuth(app).verifyIdToken(idToken);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function createTipstarsApp(options: CreateAppOptions = {}): {
  app: express.Express;
  db: TipstarsDb;
} {
  const db = openTipstarsDb(options.dbPath);
  const app = express();
  app.disable('x-powered-by');
  const shouldTrustProxy =
    typeof options.trustProxy === 'boolean'
      ? options.trustProxy
      : process.env.TIPSTARS_TRUST_PROXY === 'true' || Boolean(process.env.K_SERVICE);
  if (shouldTrustProxy) {
    app.set('trust proxy', 1);
  } else {
    app.set('trust proxy', false);
  }
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(
    '/api/media/upload',
    express.raw({
      type: ['image/*', 'application/octet-stream'],
      limit: '6mb',
    })
  );
  app.use(
    express.json({
      limit: '8mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  const resolveCategoryId = (raw: unknown, fallback = 'technology'): string => {
    const candidate = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (candidate) {
      const row = db.raw
        .prepare('SELECT id FROM categories WHERE (id = ? OR slug = ?) AND is_active = 1')
        .get(candidate, candidate) as { id: string } | undefined;
      if (row) return row.id;
    }
    const fallbackRow = db.raw
      .prepare('SELECT id FROM categories WHERE id = ? OR slug = ?')
      .get(fallback, fallback) as { id: string } | undefined;
    if (fallbackRow) return fallbackRow.id;
    const anyRow = db.raw
      .prepare('SELECT id FROM categories WHERE is_active = 1 ORDER BY sort_order ASC LIMIT 1')
      .get() as { id: string } | undefined;
    return anyRow?.id || 'other';
  };

  const sanitizePortfolioInput = (raw: unknown): PortfolioItem[] => {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p, idx) => ({
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `port-${Date.now()}-${idx}`,
        title: typeof p.title === 'string' ? p.title.trim().slice(0, 120) : '',
        summary: typeof p.summary === 'string' ? p.summary.trim().slice(0, 500) : '',
        url: sanitizeHttpUrl(p.url),
      }))
      .filter((p) => p.title.length > 0);
  };

  const sanitizeSocialLinksInput = (raw: unknown): SocialLinks => {
    const socialRaw = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
      website: sanitizeHttpUrl(socialRaw.website),
      github: sanitizeHttpUrl(socialRaw.github),
      x: sanitizeHttpUrl(socialRaw.x),
      linkedin: sanitizeHttpUrl(socialRaw.linkedin),
      youtube: sanitizeHttpUrl(socialRaw.youtube),
    };
  };

  const resolveOptionalAuthUser = (req: Request): AuthenticatedUser | null => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    const rawToken = header.slice('Bearer '.length).trim();
    if (!rawToken) return null;
    const sessionRow = db.raw
      .prepare('SELECT user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(hashToken(rawToken)) as
      | { user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;
    if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      return null;
    }
    return loadAuthenticatedUser(sessionRow.user_id);
  };

  const loginLimiter = createRateLimiter(db, {
    windowMs: 5 * 60 * 1000,
    maxRequests: options.loginRateLimitMax ?? 10,
    bucketPrefix: 'auth_login',
    keyExtractor: (req) => {
      const body = req.body as Record<string, unknown> | undefined;
      const ident = typeof body?.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
      return `${getClientIp(req)}:${ident}`;
    },
  });

  const authFlowLimiter = createRateLimiter(db, {
    windowMs: 5 * 60 * 1000,
    maxRequests: options.authRateLimitMax ?? 15,
    bucketPrefix: 'auth_flow',
  });

  const loadAuthenticatedUser = (userId: string): AuthenticatedUser | null => {
    const userRow = db.raw
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as unknown as DbUserRow | undefined;
    if (!userRow) return null;
    const prefRow = db.raw
      .prepare('SELECT * FROM user_preferences WHERE user_id = ?')
      .get(userId) as unknown as DbPrefRow | undefined;
    return mapUserRow(userRow, prefRow);
  };

  const issueSession = (userId: string, req: Request): { token: string; sessionId: string } => {
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const sessionId = `sess-${crypto.randomUUID()}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const ua = String(req.headers['user-agent'] || 'Web Client').slice(0, 240);
    const ip = getClientIp(req);

    db.raw
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, created_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(sessionId, userId, tokenHash, ua, ip, now.toISOString(), expiresAt.toISOString());

    return { token: rawToken, sessionId };
  };

  const createAuthToken = (
    userId: string,
    purpose: 'verify_email' | 'password_reset' | 'account_recovery' | 'mfa_challenge',
    ttlMinutes: number
  ): string => {
    const raw = generateOpaqueToken(24);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
    db.raw
      .prepare(
        `INSERT INTO auth_tokens (id, user_id, token_hash, purpose, expires_at, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(`tok-${crypto.randomUUID()}`, userId, hashToken(raw), purpose, expiresAt.toISOString(), now.toISOString());
    return raw;
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawToken = header.slice('Bearer '.length).trim();
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const sessionRow = db.raw
      .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as
      | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
      | undefined;

    if (!sessionRow || sessionRow.revoked_at || new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      res.status(401).json({ error: 'Session is invalid or expired. Please log in again.' });
      return;
    }

    const user = loadAuthenticatedUser(sessionRow.user_id);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    if (user.accountStatus === 'suspended') {
      res.status(403).json({
        error: 'This account has been suspended. Please contact TIPSTARS support.',
      });
      return;
    }

    req.authUser = user;
    req.authSessionId = sessionRow.id;
    next();
  };

  const requireRole = (allowed: AccountType[]) => {
    return (req: AuthedRequest, res: Response, next: NextFunction): void => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!allowed.includes(req.authUser.accountType)) {
        logSecurityEvent(db, {
          userId: req.authUser.id,
          eventType: 'rbac_role_denied',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `Role ${req.authUser.accountType} denied access to ${req.path}`,
        });
        res.status(403).json({ error: 'You do not have permission to access this resource.' });
        return;
      }
      next();
    };
  };

  const requireAdminPermission = (permission: AdminPermission) => {
    return (req: AuthedRequest, res: Response, next: NextFunction): void => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (
        req.authUser.accountType !== 'administrator' ||
        !req.authUser.adminPermissions.includes(permission)
      ) {
        logSecurityEvent(db, {
          userId: req.authUser.id,
          eventType: 'admin_permission_denied',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `Missing admin permission ${permission} for ${req.path}`,
        });
        res.status(403).json({
          error: `Administrative permission '${permission}' is required.`,
        });
        return;
      }
      next();
    };
  };

  // Health
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'tipstars-web' });
  });

  // --------------------------------------------------------------------------
  // PHASE 2: AUTHENTICATION, REGISTRATION, RECOVERY & SESSION MANAGEMENT
  // --------------------------------------------------------------------------

  app.post('/api/auth/register', authFlowLimiter, async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const usernameRaw = typeof body.username === 'string' ? body.username : '';
    const username = normalizeUsername(usernameRaw);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const country = typeof body.country === 'string' ? body.country.trim() : '';
    const requestedType =
      typeof body.accountType === 'string' ? body.accountType.trim().toLowerCase() : 'supporter';
    const acceptTerms = body.acceptTerms === true;
    const acceptPrivacy = body.acceptPrivacy === true;
    const ip = getClientIp(req);

    // Block privilege escalation: browser cannot self-assign administrator
    if (requestedType === 'administrator' || !PUBLIC_ACCOUNT_TYPES.includes(requestedType as AccountType)) {
      logSecurityEvent(db, {
        userId: null,
        eventType: 'privilege_escalation_attempt',
        outcome: 'blocked',
        ipAddress: ip,
        detail: `Rejected disallowed registration role: ${requestedType}`,
      });
      res.status(403).json({
        error: 'Selected account type is not permitted for self-registration.',
      });
      return;
    }

    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
      return;
    }
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Username must be 3-40 characters using lowercase letters, numbers, hyphens, or underscores.',
      });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }
    if (country.length < 2 || country.length > 80) {
      res.status(400).json({ error: 'Please enter your country.' });
      return;
    }
    if (!acceptTerms || !acceptPrivacy) {
      res.status(400).json({
        error: 'You must accept both the TIPSTARS Terms of Service and Privacy Policy.',
      });
      return;
    }

    const existingUsername = db.raw
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(username);
    if (existingUsername) {
      res.status(409).json({ error: 'That username is already taken. Please choose another.' });
      return;
    }

    const existingEmail = db.raw.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingEmail) {
      res.status(409).json({
        error: 'Unable to complete registration with these details. Please sign in or recover your account.',
      });
      return;
    }

    const userId = `usr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(password);
    const accountType = requestedType as AccountType;

    db.raw
      .prepare(
        `INSERT INTO users (
          id, full_name, username, email, password_hash, country, account_type,
          admin_permissions, email_verified, google_uid, mfa_enabled, mfa_secret,
          mfa_backup_hashes, terms_accepted_at, privacy_accepted_at, account_status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 0, NULL, 0, NULL, '[]', ?, ?, 'active', ?, ?)`
      )
      .run(userId, fullName, username, email, passwordHash, country, accountType, now, now, now, now);

    db.raw
      .prepare(
        `INSERT INTO user_preferences (user_id, product_updates_email, creator_digest_email, security_alerts_email, in_app_tips, in_app_project_updates, updated_at)
         VALUES (?, 0, 1, 1, 1, 1, ?)`
      )
      .run(userId, now);

    // If registering as a creator, create a public creator profile
    if (accountType === 'creator') {
      const bio = typeof body.bio === 'string' && body.bio.trim().length >= 10
        ? body.bio.trim()
        : `${fullName} is building projects on TIPSTARS.`;
      const category = resolveCategoryId(body.category, 'technology');
      const location = typeof body.location === 'string' && body.location.trim() ? body.location.trim() : country;
      const avatarUrl = sanitizeImageUrl(body.avatarUrl) || null;
      const coverImageUrl = sanitizeImageUrl(body.coverImageUrl) || null;
      const supportMessage =
        typeof body.supportMessage === 'string' && body.supportMessage.trim()
          ? body.supportMessage.trim().slice(0, 400)
          : null;
      const socialLinks = sanitizeSocialLinksInput(body.socialLinks);
      const portfolio = sanitizePortfolioInput(body.portfolio);
      const publicSupport = body.publicSupportActivityEnabled === true ? 1 : 0;

      db.raw
        .prepare(
          `INSERT INTO creators (id, user_id, username, display_name, avatar_url, cover_image_url, bio, country, location, category, portfolio_json, social_links_json, support_message, support_enabled, public_support_activity_enabled, is_featured, is_trending, is_hidden, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 0, 0, ?)`
        )
        .run(
          `creator-${crypto.randomUUID()}`,
          userId,
          username,
          fullName,
          avatarUrl,
          coverImageUrl,
          bio,
          country,
          location,
          category,
          JSON.stringify(portfolio),
          JSON.stringify(socialLinks),
          supportMessage,
          publicSupport,
          now
        );

      if (body.initialProject && typeof body.initialProject === 'object') {
        const proj = body.initialProject as Record<string, unknown>;
        const projTitle = typeof proj.title === 'string' ? proj.title.trim() : '';
        const projDesc = typeof proj.description === 'string' ? proj.description.trim() : '';
        if (projTitle.length >= 3 && projDesc.length >= 15) {
          const baseSlug = slugify(projTitle) || `project-${Date.now()}`;
          const existsSlug = db.raw.prepare('SELECT id FROM projects WHERE slug = ?').get(baseSlug);
          const finalSlug = existsSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
          db.raw
            .prepare(
              `INSERT INTO projects (id, slug, creator_username, organisation_id, title, summary, description, category, status, images_json, updates_json, public_support_activity_permitted, public_support_activity_json, is_trending, is_hidden, created_at, updated_at)
               VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 'published', '[]', '[]', ?, '[]', 0, 0, ?, ?)`
            )
            .run(
              `proj-${crypto.randomUUID()}`,
              finalSlug,
              username,
              projTitle,
              projDesc.slice(0, 140),
              projDesc,
              category,
              publicSupport,
              now,
              now
            );
        }
      }
    }

    // If registering as an organisation, create its isolated workspace
    if (accountType === 'organisation') {
      const orgName =
        typeof body.organisationName === 'string' && body.organisationName.trim().length >= 2
          ? body.organisationName.trim()
          : `${fullName} Organisation`;
      const baseOrgSlug = slugify(orgName) || `org-${Date.now()}`;
      const existingOrg = db.raw.prepare('SELECT id FROM organisations WHERE slug = ?').get(baseOrgSlug);
      const finalOrgSlug = existingOrg ? `${baseOrgSlug}-${Date.now().toString().slice(-4)}` : baseOrgSlug;
      const orgId = `org-${crypto.randomUUID()}`;
      db.raw
        .prepare(
          `INSERT INTO organisations (id, name, slug, country, description, category, website, avatar_url, cover_image_url, is_verified, owner_user_id, created_at)
           VALUES (?, ?, ?, ?, '', 'community-development', NULL, NULL, NULL, 1, ?, ?)`
        )
        .run(orgId, orgName, finalOrgSlug, country, userId, now);
      db.raw
        .prepare(
          `INSERT INTO organisation_members (org_id, user_id, member_role, added_at)
           VALUES (?, ?, 'owner', ?)`
        )
        .run(orgId, userId, now);
    }

    const verificationToken = createAuthToken(userId, 'verify_email', 24 * 60);
    const { token } = issueSession(userId, req);
    const user = loadAuthenticatedUser(userId);

    logSecurityEvent(db, {
      userId,
      eventType: 'user_registered',
      outcome: 'success',
      ipAddress: ip,
      detail: `Registered ${accountType} account (@${username})`,
    });

    res.status(201).json({
      token,
      user,
      verificationPreviewToken: process.env.SMTP_HOST ? undefined : verificationToken,
    });
  });

  app.post('/api/auth/login', loginLimiter, async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const ip = getClientIp(req);

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email or username and password are required.' });
      return;
    }

    const normalizedUser = normalizeUsername(identifier);
    const userRow = db.raw
      .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
      .get(identifier, normalizedUser) as unknown as DbUserRow | undefined;

    const valid = userRow ? await verifyPassword(password, userRow.password_hash) : false;
    if (!userRow || !valid) {
      logSecurityEvent(db, {
        userId: userRow?.id ?? null,
        eventType: 'login_failed',
        outcome: 'failure',
        ipAddress: ip,
        detail: 'Invalid login credentials supplied',
      });
      // Identical generic message prevents account enumeration
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    if (userRow.account_status === 'suspended') {
      logSecurityEvent(db, {
        userId: userRow.id,
        eventType: 'login_blocked_suspended',
        outcome: 'blocked',
        ipAddress: ip,
        detail: 'Blocked login attempt on suspended account',
      });
      res.status(403).json({
        error: 'This account has been suspended. Please contact TIPSTARS support.',
      });
      return;
    }

    if (userRow.mfa_enabled === 1 && userRow.mfa_secret) {
      const challengeToken = createAuthToken(userRow.id, 'mfa_challenge', 5);
      logSecurityEvent(db, {
        userId: userRow.id,
        eventType: 'mfa_challenge_issued',
        outcome: 'success',
        ipAddress: ip,
        detail: 'Primary credentials verified; awaiting MFA verification',
      });
      res.json({
        mfaRequired: true,
        mfaChallengeToken: challengeToken,
      });
      return;
    }

    const { token } = issueSession(userRow.id, req);
    const user = loadAuthenticatedUser(userRow.id);

    logSecurityEvent(db, {
      userId: userRow.id,
      eventType: 'login_success',
      outcome: 'success',
      ipAddress: ip,
      detail: 'Authenticated with password',
    });

    res.json({ token, user });
  });

  app.post('/api/auth/mfa/verify-login', authFlowLimiter, (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const challengeToken = typeof body.mfaChallengeToken === 'string' ? body.mfaChallengeToken.trim() : '';
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const ip = getClientIp(req);

    if (!challengeToken || !code) {
      res.status(400).json({ error: 'MFA challenge token and verification code are required.' });
      return;
    }

    const tokenRow = db.raw
      .prepare(
        `SELECT id, user_id, expires_at, used_at FROM auth_tokens
         WHERE token_hash = ? AND purpose = 'mfa_challenge'`
      )
      .get(hashToken(challengeToken)) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!tokenRow || tokenRow.used_at || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
      res.status(401).json({ error: 'MFA challenge expired or invalid. Please log in again.' });
      return;
    }

    const userRow = db.raw
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(tokenRow.user_id) as unknown as DbUserRow | undefined;

    if (!userRow || !userRow.mfa_secret) {
      res.status(401).json({ error: 'MFA is not active on this account.' });
      return;
    }
    if (userRow.account_status === 'suspended') {
      res.status(403).json({
        error: 'This account has been suspended. Please contact TIPSTARS support.',
      });
      return;
    }

    let verified = verifyTotpCode(userRow.mfa_secret, code);
    if (!verified) {
      const backupHashes = safeJsonParse<string[]>(userRow.mfa_backup_hashes, []);
      const candidateHash = hashToken(code.toUpperCase());
      const idx = backupHashes.indexOf(candidateHash);
      if (idx !== -1) {
        verified = true;
        backupHashes.splice(idx, 1);
        db.raw
          .prepare('UPDATE users SET mfa_backup_hashes = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(backupHashes), new Date().toISOString(), userRow.id);
      }
    }

    if (!verified) {
      logSecurityEvent(db, {
        userId: userRow.id,
        eventType: 'mfa_login_failed',
        outcome: 'failure',
        ipAddress: ip,
        detail: 'Invalid TOTP or backup code during login',
      });
      res.status(401).json({ error: 'Invalid verification code.' });
      return;
    }

    db.raw
      .prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?')
      .run(new Date().toISOString(), tokenRow.id);

    const { token } = issueSession(userRow.id, req);
    const user = loadAuthenticatedUser(userRow.id);

    logSecurityEvent(db, {
      userId: userRow.id,
      eventType: 'mfa_login_success',
      outcome: 'success',
      ipAddress: ip,
      detail: 'Authenticated with MFA',
    });

    res.json({ token, user });
  });

  app.post('/api/auth/google', authFlowLimiter, async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
    const requestedType =
      typeof body.accountType === 'string' ? body.accountType.trim().toLowerCase() : 'supporter';
    const country =
      typeof body.country === 'string' && body.country.trim().length >= 2
        ? body.country.trim()
        : 'International';
    const ip = getClientIp(req);

    if (!idToken) {
      res.status(400).json({ error: 'Google ID token is required.' });
      return;
    }

    try {
      const verifyGoogleToken = options.verifyGoogleIdToken || verifyFirebaseGoogleToken;
      const decoded = await verifyGoogleToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();
      if (!email || !decoded.email_verified) {
        res.status(403).json({ error: 'Verified Google email is required to sign in.' });
        return;
      }

      let userRow = db.raw
        .prepare('SELECT * FROM users WHERE google_uid = ? OR email = ?')
        .get(decoded.uid, email) as unknown as DbUserRow | undefined;

      if (!userRow) {
        const isBootAdmin = email === 'tipstars18@gmail.com';
        const safeAccountType: AccountType = isBootAdmin
          ? 'administrator'
          : PUBLIC_ACCOUNT_TYPES.includes(requestedType as AccountType)
            ? (requestedType as AccountType)
            : 'supporter';

        const adminPerms: AdminPermission[] = isBootAdmin ? ALL_ADMIN_PERMISSIONS : [];
        const baseName = (decoded.name || email.split('@')[0] || 'Member').trim();
        let baseUsername = normalizeUsername(email.split('@')[0] || 'member');
        if (baseUsername.length < 3) baseUsername = `member${baseUsername}`;
        const taken = db.raw.prepare('SELECT id FROM users WHERE username = ?').get(baseUsername);
        const finalUsername = taken ? `${baseUsername.slice(0, 32)}-${Date.now().toString().slice(-4)}` : baseUsername;

        const userId = `usr-${crypto.randomUUID()}`;
        const now = new Date().toISOString();

        db.raw
          .prepare(
            `INSERT INTO users (
              id, full_name, username, email, password_hash, country, account_type,
              admin_permissions, email_verified, google_uid, mfa_enabled, mfa_secret,
              mfa_backup_hashes, terms_accepted_at, privacy_accepted_at, account_status,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 1, ?, 0, NULL, '[]', ?, ?, 'active', ?, ?)`
          )
          .run(
            userId,
            baseName,
            finalUsername,
            email,
            country,
            safeAccountType,
            JSON.stringify(adminPerms),
            decoded.uid,
            now,
            now,
            now,
            now
          );

        db.raw
          .prepare(
            `INSERT INTO user_preferences (user_id, product_updates_email, creator_digest_email, security_alerts_email, in_app_tips, in_app_project_updates, updated_at)
             VALUES (?, 0, 1, 1, 1, 1, ?)`
          )
          .run(userId, now);

        if (safeAccountType === 'creator') {
          db.raw
            .prepare(
              `INSERT INTO creators (id, user_id, username, display_name, avatar_url, cover_image_url, bio, country, location, category, portfolio_json, social_links_json, support_message, support_enabled, public_support_activity_enabled, is_featured, is_trending, is_hidden, created_at)
               VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, 'technology', '[]', '{}', NULL, 1, 0, 0, 0, 0, ?)`
            )
            .run(
              `creator-${crypto.randomUUID()}`,
              userId,
              finalUsername,
              baseName,
              `${baseName} is building projects on TIPSTARS.`,
              country,
              country,
              now
            );
        } else if (safeAccountType === 'organisation') {
          const orgName = `${baseName} Organisation`;
          const baseOrgSlug = slugify(orgName) || `org-${Date.now()}`;
          const existingOrg = db.raw.prepare('SELECT id FROM organisations WHERE slug = ?').get(baseOrgSlug);
          const finalOrgSlug = existingOrg ? `${baseOrgSlug}-${Date.now().toString().slice(-4)}` : baseOrgSlug;
          const orgId = `org-${crypto.randomUUID()}`;
          db.raw
            .prepare(
              `INSERT INTO organisations (id, name, slug, country, description, category, website, avatar_url, cover_image_url, is_verified, owner_user_id, created_at)
               VALUES (?, ?, ?, ?, '', 'community-development', NULL, NULL, NULL, 1, ?, ?)`
            )
            .run(orgId, orgName, finalOrgSlug, country, userId, now);
          db.raw
            .prepare(
              `INSERT INTO organisation_members (org_id, user_id, member_role, added_at)
               VALUES (?, ?, 'owner', ?)`
            )
            .run(orgId, userId, now);
        }

        userRow = db.raw
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(userId) as unknown as DbUserRow;

        logSecurityEvent(db, {
          userId,
          eventType: 'google_account_created',
          outcome: 'success',
          ipAddress: ip,
          detail: `Created ${safeAccountType} account via verified Google Sign-In`,
        });
      } else {
        if (userRow.account_status === 'suspended') {
          logSecurityEvent(db, {
            userId: userRow.id,
            eventType: 'google_login_blocked_suspended',
            outcome: 'blocked',
            ipAddress: ip,
            detail: 'Blocked Google Sign-In attempt on suspended account',
          });
          res.status(403).json({
            error: 'This account has been suspended. Please contact TIPSTARS support.',
          });
          return;
        }

        if (!userRow.google_uid || userRow.email_verified === 0) {
          db.raw
            .prepare('UPDATE users SET google_uid = ?, email_verified = 1, updated_at = ? WHERE id = ?')
            .run(decoded.uid, new Date().toISOString(), userRow.id);
        }

        if (userRow.mfa_enabled === 1 && userRow.mfa_secret) {
          const challengeToken = createAuthToken(userRow.id, 'mfa_challenge', 5);
          logSecurityEvent(db, {
            userId: userRow.id,
            eventType: 'mfa_challenge_issued',
            outcome: 'success',
            ipAddress: ip,
            detail: 'Google Sign-In verified; awaiting MFA verification',
          });
          res.json({
            mfaRequired: true,
            mfaChallengeToken: challengeToken,
          });
          return;
        }
      }

      const { token } = issueSession(userRow.id, req);
      const user = loadAuthenticatedUser(userRow.id);

      logSecurityEvent(db, {
        userId: userRow.id,
        eventType: 'google_login_success',
        outcome: 'success',
        ipAddress: ip,
        detail: 'Authenticated via Firebase Google Sign-In',
      });

      res.json({ token, user });
    } catch (err) {
      logSecurityEvent(db, {
        userId: null,
        eventType: 'google_login_failed',
        outcome: 'failure',
        ipAddress: ip,
        detail: err instanceof Error ? err.message : 'Google token verification failed',
      });
      res.status(401).json({ error: 'Unable to verify Google Sign-In token.' });
    }
  });

  // One-time admin bootstrap route (permanently locked once an admin exists)
  app.get('/api/auth/admin-bootstrap-status', (_req: Request, res: Response) => {
    const adminRow = db.raw
      .prepare("SELECT id FROM users WHERE account_type = 'administrator' LIMIT 1")
      .get();
    res.json({ adminExists: Boolean(adminRow) });
  });

  app.post('/api/auth/bootstrap-admin', authFlowLimiter, async (req: Request, res: Response) => {
    const existingAdmin = db.raw
      .prepare("SELECT id FROM users WHERE account_type = 'administrator' LIMIT 1")
      .get();
    if (existingAdmin) {
      res.status(403).json({ error: 'Administrator account is already claimed.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE || '';
    if (envPasscode) {
      const supplied = typeof body.bootstrapPasscode === 'string' ? body.bootstrapPasscode : '';
      const a = Buffer.from(supplied);
      const b = Buffer.from(envPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({ error: 'Invalid administrator bootstrap passcode.' });
        return;
      }
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : 'TIPSTARS Administrator';
    const username = normalizeUsername(typeof body.username === 'string' ? body.username : 'admin');
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const country = typeof body.country === 'string' ? body.country.trim() : 'Global';

    if (!isValidUsername(username) || !isValidEmail(email) || password.length < 8) {
      res.status(400).json({ error: 'Valid username, email, and password (8+ chars) are required.' });
      return;
    }

    const userId = `usr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const passwordHash = await hashPassword(password);

    db.raw
      .prepare(
        `INSERT INTO users (
          id, full_name, username, email, password_hash, country, account_type, admin_role,
          admin_permissions, email_verified, google_uid, mfa_enabled, mfa_secret,
          mfa_backup_hashes, terms_accepted_at, privacy_accepted_at, account_status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'administrator', 'super_admin', ?, 1, NULL, 0, NULL, '[]', ?, ?, 'active', ?, ?)`
      )
      .run(
        userId,
        fullName,
        username,
        email,
        passwordHash,
        country,
        JSON.stringify(ALL_ADMIN_PERMISSIONS),
        now,
        now,
        now,
        now
      );

    db.raw
      .prepare(
        `INSERT INTO user_preferences (user_id, product_updates_email, creator_digest_email, security_alerts_email, in_app_tips, in_app_project_updates, updated_at)
         VALUES (?, 0, 1, 1, 1, 1, ?)`
      )
      .run(userId, now);

    const { token } = issueSession(userId, req);
    const user = loadAuthenticatedUser(userId);
    logSecurityEvent(db, {
      userId,
      eventType: 'admin_bootstrapped',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Initial administrator account claimed',
    });

    res.status(201).json({ token, user });
  });

  app.post('/api/auth/request-verification', requireAuth, authFlowLimiter, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.emailVerified) {
      res.json({ message: 'Your email address is already verified.' });
      return;
    }
    const token = createAuthToken(user.id, 'verify_email', 24 * 60);
    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'verification_requested',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Email verification token generated for authenticated account',
    });
    res.json({
      message: 'Verification instructions generated for your email address.',
      verificationPreviewToken: process.env.SMTP_HOST ? undefined : token,
    });
  });

  app.post('/api/auth/verify-email', authFlowLimiter, (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token) {
      res.status(400).json({ error: 'Verification token is required.' });
      return;
    }

    const row = db.raw
      .prepare(
        `SELECT id, user_id, expires_at, used_at FROM auth_tokens
         WHERE token_hash = ? AND purpose = 'verify_email'`
      )
      .get(hashToken(token)) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Verification token is invalid or expired.' });
      return;
    }

    const now = new Date().toISOString();
    db.raw.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(now, row.user_id);
    db.raw.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(now, row.id);

    logSecurityEvent(db, {
      userId: row.user_id,
      eventType: 'email_verified',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Email address verified via single-use token',
    });

    res.json({ verified: true, message: 'Your email address has been verified.' });
  });

  app.post('/api/auth/forgot-password', authFlowLimiter, (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const ip = getClientIp(req);

    if (isValidEmail(email)) {
      const userRow = db.raw
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(email) as { id: string } | undefined;
      if (userRow) {
        createAuthToken(userRow.id, 'password_reset', 30);
        logSecurityEvent(db, {
          userId: userRow.id,
          eventType: 'password_reset_requested',
          outcome: 'success',
          ipAddress: ip,
          detail: 'Password reset token created',
        });
      }
    }

    // Strict anti-enumeration: identical response regardless of whether email exists
    res.json({
      message:
        'If an account is registered with that email address, password reset instructions have been issued.',
    });
  });

  app.post('/api/auth/reset-password', authFlowLimiter, async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!token || newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'A valid reset token and a new password (8+ chars) are required.' });
      return;
    }

    const row = db.raw
      .prepare(
        `SELECT id, user_id, expires_at, used_at FROM auth_tokens
         WHERE token_hash = ? AND purpose = 'password_reset'`
      )
      .get(hashToken(token)) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Password reset token is invalid or expired.' });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPassword(newPassword);
    db.raw
      .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(passwordHash, now, row.user_id);
    db.raw.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
    // Revoke all existing sessions on password reset
    db.raw
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(now, row.user_id);

    logSecurityEvent(db, {
      userId: row.user_id,
      eventType: 'password_reset_completed',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Password reset completed and all sessions revoked',
    });

    res.json({ message: 'Password updated successfully. Please log in with your new password.' });
  });

  app.post('/api/auth/recover', authFlowLimiter, (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    if (identifier) {
      const userRow = db.raw
        .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
        .get(identifier, normalizeUsername(identifier)) as { id: string } | undefined;
      if (userRow) {
        createAuthToken(userRow.id, 'account_recovery', 60);
        logSecurityEvent(db, {
          userId: userRow.id,
          eventType: 'account_recovery_requested',
          outcome: 'success',
          ipAddress: getClientIp(req),
          detail: 'Account recovery token created',
        });
      }
    }
    res.json({
      message:
        'If a matching TIPSTARS account exists, account recovery instructions have been issued.',
    });
  });

  app.post('/api/auth/recover/confirm', authFlowLimiter, async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!token || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid recovery token and password (8+ chars) are required.' });
      return;
    }

    const row = db.raw
      .prepare(
        `SELECT id, user_id, expires_at, used_at FROM auth_tokens
         WHERE token_hash = ? AND purpose = 'account_recovery'`
      )
      .get(hashToken(token)) as
      | { id: string; user_id: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Recovery token is invalid or expired.' });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPassword(newPassword);
    db.raw
      .prepare(
        `UPDATE users
         SET password_hash = ?, account_status = 'active', deletion_requested_at = NULL, deletion_reason = NULL, updated_at = ?
         WHERE id = ?`
      )
      .run(passwordHash, now, row.user_id);
    db.raw.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').run(now, row.id);
    db.raw
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(now, row.user_id);

    logSecurityEvent(db, {
      userId: row.user_id,
      eventType: 'account_recovered',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Account recovered and sessions reset',
    });

    res.json({ message: 'Account recovered successfully. You may now sign in.' });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    const now = new Date().toISOString();
    db.raw.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(now, req.authSessionId!);
    logSecurityEvent(db, {
      userId: req.authUser!.id,
      eventType: 'logout',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Session revoked on logout',
    });
    res.json({ loggedOut: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const creatorRow = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
      .get(user.id, user.username) as unknown as DbCreatorRow | undefined;

    const orgRows = db.raw
      .prepare(
        `SELECT o.*, m.member_role FROM organisations o
         JOIN organisation_members m ON m.org_id = o.id
         WHERE m.user_id = ?`
      )
      .all(user.id) as unknown as DbOrgRow[];

    const organisations: OrganisationWorkspace[] = orgRows.map(mapOrgRow);

    res.json({
      user,
      creator: creatorRow ? mapCreatorRow(creatorRow) : null,
      organisations,
    });
  });

  // --------------------------------------------------------------------------
  // ACCOUNT SETTINGS, SESSIONS, MFA, EXPORT & DELETION REQUESTS
  // --------------------------------------------------------------------------

  app.get('/api/account/sessions', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db.raw
      .prepare(
        `SELECT id, user_agent, ip_address, created_at, expires_at
         FROM sessions
         WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY created_at DESC`
      )
      .all(req.authUser!.id, new Date().toISOString()) as Array<{
      id: string;
      user_agent: string;
      ip_address: string;
      created_at: string;
      expires_at: string;
    }>;

    const sessions: SessionInfo[] = rows.map((r) => ({
      id: r.id,
      userAgent: r.user_agent,
      ipAddress: r.ip_address,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      isCurrent: r.id === req.authSessionId,
    }));

    res.json({ sessions });
  });

  app.delete('/api/account/sessions/:sessionId', requireAuth, (req: AuthedRequest, res: Response) => {
    const sessionId = String(req.params.sessionId || '');
    const result = db.raw
      .prepare(
        'UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL'
      )
      .run(new Date().toISOString(), sessionId, req.authUser!.id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Session not found for this account.' });
      return;
    }

    logSecurityEvent(db, {
      userId: req.authUser!.id,
      eventType: 'session_revoked',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: `Revoked session ${sessionId}`,
    });

    res.json({ revoked: true });
  });

  app.post('/api/account/sessions/revoke-others', requireAuth, (req: AuthedRequest, res: Response) => {
    const now = new Date().toISOString();
    db.raw
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL')
      .run(now, req.authUser!.id, req.authSessionId!);

    logSecurityEvent(db, {
      userId: req.authUser!.id,
      eventType: 'other_sessions_revoked',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Revoked all other active sessions',
    });

    res.json({ revokedOthers: true });
  });

  app.patch('/api/account/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const user = req.authUser!;

    // Reject attempts to submit privileged fields from the browser
    if ('accountType' in body || 'role' in body || 'adminPermissions' in body || 'emailVerified' in body) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'privilege_escalation_attempt',
        outcome: 'blocked',
        ipAddress: getClientIp(req),
        detail: 'Blocked forbidden role/permission field in profile update',
      });
      res.status(403).json({ error: 'Account roles and permissions cannot be modified here.' });
      return;
    }

    const fullName =
      typeof body.fullName === 'string' ? body.fullName.trim() : user.fullName;
    const country = typeof body.country === 'string' ? body.country.trim() : user.country;

    if (fullName.length < 2 || fullName.length > 120 || country.length < 2 || country.length > 80) {
      res.status(400).json({ error: 'Full name and country must be valid.' });
      return;
    }

    const now = new Date().toISOString();
    db.raw
      .prepare('UPDATE users SET full_name = ?, country = ?, updated_at = ? WHERE id = ?')
      .run(fullName, country, now, user.id);

    // Update linked creator profile fields if user is a creator
    if (user.accountType === 'creator') {
      const creatorRow = db.raw
        .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
        .get(user.id, user.username) as unknown as DbCreatorRow | undefined;

      if (creatorRow) {
        const bio = typeof body.bio === 'string' && body.bio.trim().length >= 10 ? body.bio.trim() : creatorRow.bio;
        const location = typeof body.location === 'string' ? body.location.trim() || null : creatorRow.location;
        const category =
          typeof body.category === 'string' ? resolveCategoryId(body.category, creatorRow.category) : creatorRow.category;
        const avatarUrl =
          typeof body.avatarUrl === 'string'
            ? sanitizeImageUrl(body.avatarUrl) || null
            : creatorRow.avatar_url;

        db.raw
          .prepare(
            'UPDATE creators SET display_name = ?, bio = ?, country = ?, location = ?, category = ?, avatar_url = ? WHERE id = ?'
          )
          .run(fullName, bio, country, location, category, avatarUrl, creatorRow.id);
      }
    }

    res.json({ user: loadAuthenticatedUser(user.id) });
  });

  app.patch('/api/account/preferences', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const user = req.authUser!;
    const current = user.preferences;
    const nextPrefs: UserPreferences = {
      productUpdatesEmail:
        typeof body.productUpdatesEmail === 'boolean'
          ? body.productUpdatesEmail
          : current.productUpdatesEmail,
      creatorDigestEmail:
        typeof body.creatorDigestEmail === 'boolean'
          ? body.creatorDigestEmail
          : current.creatorDigestEmail,
      securityAlertsEmail:
        typeof body.securityAlertsEmail === 'boolean'
          ? body.securityAlertsEmail
          : current.securityAlertsEmail,
      inAppTips: typeof body.inAppTips === 'boolean' ? body.inAppTips : current.inAppTips,
      inAppProjectUpdates:
        typeof body.inAppProjectUpdates === 'boolean'
          ? body.inAppProjectUpdates
          : current.inAppProjectUpdates,
    };

    db.raw
      .prepare(
        `UPDATE user_preferences
         SET product_updates_email = ?, creator_digest_email = ?, security_alerts_email = ?,
             in_app_tips = ?, in_app_project_updates = ?, updated_at = ?
         WHERE user_id = ?`
      )
      .run(
        nextPrefs.productUpdatesEmail ? 1 : 0,
        nextPrefs.creatorDigestEmail ? 1 : 0,
        nextPrefs.securityAlertsEmail ? 1 : 0,
        nextPrefs.inAppTips ? 1 : 0,
        nextPrefs.inAppProjectUpdates ? 1 : 0,
        new Date().toISOString(),
        user.id
      );

    res.json({ user: loadAuthenticatedUser(user.id) });
  });

  app.post('/api/account/password', requireAuth, async (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const user = req.authUser!;

    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const row = db.raw
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(user.id) as { password_hash: string | null } | undefined;

    if (row?.password_hash) {
      const ok = await verifyPassword(currentPassword, row.password_hash);
      if (!ok) {
        logSecurityEvent(db, {
          userId: user.id,
          eventType: 'password_change_failed',
          outcome: 'failure',
          ipAddress: getClientIp(req),
          detail: 'Current password did not match',
        });
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const newHash = await hashPassword(newPassword);
    const now = new Date().toISOString();
    db.raw
      .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(newHash, now, user.id);

    // Revoke other active sessions after password change
    db.raw
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL')
      .run(now, user.id, req.authSessionId!);

    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'password_changed',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Account password updated',
    });

    res.json({ message: 'Password updated successfully.' });
  });

  app.post('/api/account/mfa/setup', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const secret = generateTotpSecret();
    db.raw
      .prepare('UPDATE users SET mfa_secret = ?, updated_at = ? WHERE id = ?')
      .run(secret, new Date().toISOString(), user.id);

    res.json({
      secret,
      otpauthUri: buildOtpAuthUri(user.username, secret),
    });
  });

  app.post('/api/account/mfa/enable', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const user = req.authUser!;

    const row = db.raw
      .prepare('SELECT mfa_secret FROM users WHERE id = ?')
      .get(user.id) as { mfa_secret: string | null } | undefined;

    if (!row?.mfa_secret) {
      res.status(400).json({ error: 'Please initiate MFA setup first.' });
      return;
    }

    if (!verifyTotpCode(row.mfa_secret, code)) {
      res.status(400).json({ error: 'Invalid 6-digit authenticator code.' });
      return;
    }

    const backupCodes = Array.from({ length: 6 }, () =>
      crypto.randomBytes(4).toString('hex').toUpperCase()
    );
    const backupHashes = backupCodes.map((c) => hashToken(c));

    db.raw
      .prepare('UPDATE users SET mfa_enabled = 1, mfa_backup_hashes = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(backupHashes), new Date().toISOString(), user.id);

    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'mfa_enabled',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Two-factor TOTP authentication enabled',
    });

    res.json({
      mfaEnabled: true,
      backupCodes,
      user: loadAuthenticatedUser(user.id),
    });
  });

  app.post('/api/account/mfa/disable', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const user = req.authUser!;

    const row = db.raw
      .prepare('SELECT mfa_secret FROM users WHERE id = ?')
      .get(user.id) as { mfa_secret: string | null } | undefined;

    if (!row?.mfa_secret || !verifyTotpCode(row.mfa_secret, code)) {
      res.status(400).json({ error: 'Valid 6-digit authenticator code is required to disable MFA.' });
      return;
    }

    db.raw
      .prepare(
        "UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, mfa_backup_hashes = '[]', updated_at = ? WHERE id = ?"
      )
      .run(new Date().toISOString(), user.id);

    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'mfa_disabled',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Two-factor TOTP authentication disabled',
    });

    res.json({ user: loadAuthenticatedUser(user.id) });
  });

  app.get('/api/account/export', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const creatorRow = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ?')
      .get(user.id) as unknown as DbCreatorRow | undefined;
    const projectRows = creatorRow
      ? (db.raw
          .prepare('SELECT * FROM projects WHERE creator_username = ?')
          .all(creatorRow.username) as unknown as DbProjectRow[])
      : [];
    const securityRows = db.raw
      .prepare('SELECT id, event_type, outcome, ip_address, detail, created_at FROM security_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(user.id);

    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'data_export_requested',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'Exported personal account archive',
    });

    res.json({
      exportedAt: new Date().toISOString(),
      account: user,
      creatorProfile: creatorRow ? mapCreatorRow(creatorRow) : null,
      projects: projectRows.map(mapProjectRow),
      securityEvents: securityRows,
    });
  });

  app.post('/api/account/deletion-request', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    const now = new Date().toISOString();

    db.raw
      .prepare(
        `UPDATE users
         SET account_status = 'deletion_requested', deletion_requested_at = ?, deletion_reason = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(now, reason || null, now, req.authUser!.id);

    logSecurityEvent(db, {
      userId: req.authUser!.id,
      eventType: 'account_deletion_requested',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'User submitted account deletion request',
    });

    res.json({ user: loadAuthenticatedUser(req.authUser!.id) });
  });

  app.post('/api/account/deletion-cancel', requireAuth, (req: AuthedRequest, res: Response) => {
    const now = new Date().toISOString();
    db.raw
      .prepare(
        `UPDATE users
         SET account_status = 'active', deletion_requested_at = NULL, deletion_reason = NULL, updated_at = ?
         WHERE id = ?`
      )
      .run(now, req.authUser!.id);

    logSecurityEvent(db, {
      userId: req.authUser!.id,
      eventType: 'account_deletion_cancelled',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: 'User cancelled pending deletion request',
    });

    res.json({ user: loadAuthenticatedUser(req.authUser!.id) });
  });

  // --------------------------------------------------------------------------
  // ROLE-BASED ACCESS CONTROL WORKSPACES (CREATOR / ORGANISATION / ADMIN)
  // --------------------------------------------------------------------------

  // Creator Financial Management — Supporter & Organisation strictly blocked (403)
  app.get(
    '/api/creator/financials',
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      const user = req.authUser!;
      if (user.accountType === 'creator') {
        next();
        return;
      }
      if (user.accountType === 'administrator' && user.adminPermissions.includes('creators:financials')) {
        next();
        return;
      }
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'creator_financials_denied',
        outcome: 'blocked',
        ipAddress: getClientIp(req),
        detail: `Account type ${user.accountType} blocked from creator financial management`,
      });
      res.status(403).json({
        error: 'Creator financial management is restricted to Creator accounts.',
      });
    },
    (req: AuthedRequest, res: Response) => {
      const targetUsername =
        req.authUser!.accountType === 'administrator' && typeof req.query.creatorUsername === 'string'
          ? normalizeUsername(req.query.creatorUsername)
          : req.authUser!.username;

      const balanceRows = db.raw
        .prepare('SELECT * FROM creator_balances WHERE creator_username = ? ORDER BY currency ASC')
        .all(targetUsername) as any[];
      const balances = balanceRows.map(mapBalanceRow);

      const ledgerTransactions = fetchLedgerTransactionsWithEntries(db, {
        creatorUsername: targetUsername,
        limit: 50,
      });

      const tipRows = db.raw
        .prepare(
          'SELECT * FROM payment_intents WHERE creator_username = ? ORDER BY created_at DESC LIMIT 50'
        )
        .all(targetUsername) as unknown as DbIntentRow[];
      const receivedTips = tipRows.map((row) => mapIntentRow(row));

      const notificationRows = db.raw
        .prepare(
          'SELECT * FROM creator_notifications WHERE creator_username = ? ORDER BY created_at DESC LIMIT 30'
        )
        .all(targetUsername) as any[];
      const notifications = notificationRows.map(mapNotificationRow);

      const disputeRows = db.raw
        .prepare('SELECT * FROM disputes WHERE creator_username = ? ORDER BY created_at DESC LIMIT 30')
        .all(targetUsername) as any[];
      const disputes = disputeRows.map(mapDisputeRow);

      const primaryUsd = balances.find((b) => b.currency === 'USD');

      res.json({
        creatorUsername: targetUsername,
        payoutStatus: 'test_ledger_active',
        payoutPhaseNotice:
          'Double-entry financial ledger is active in TEST mode. Live payment rails remain disabled until provider approval and compliance checks complete.',
        availableBalanceCents: primaryUsd ? primaryUsd.availableMinor : 0,
        balances,
        ledgerTransactions,
        receivedTips,
        notifications,
        unreadNotificationCount: notifications.filter((n) => !n.isRead).length,
        disputes,
      });
    }
  );

  // Organisation Workspace — strictly isolated to authorised organisation members
  app.get(
    '/api/org',
    requireAuth,
    requireRole(['organisation', 'administrator']),
    (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const rows = db.raw
        .prepare(
          `SELECT o.*, m.member_role FROM organisations o
           JOIN organisation_members m ON m.org_id = o.id
           WHERE m.user_id = ?
           ORDER BY o.created_at DESC`
        )
        .all(user.id) as unknown as DbOrgRow[];

      res.json({
        organisations: rows.map(mapOrgRow),
      });
    }
  );

  // Create a new verified organisation workspace (verified org / admin accounts)
  app.post(
    '/api/org',
    requireAuth,
    requireRole(['organisation', 'administrator']),
    (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      const body = req.body as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const country =
        typeof body.country === 'string' && body.country.trim().length >= 2
          ? body.country.trim()
          : user.country;
      const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1200) : '';
      const category = resolveCategoryId(body.category, 'community-development');
      const website = sanitizeHttpUrl(body.website) || null;
      const avatarUrl = sanitizeImageUrl(body.avatarUrl) || null;
      const coverImageUrl = sanitizeImageUrl(body.coverImageUrl) || null;

      if (name.length < 2 || name.length > 120) {
        res.status(400).json({ error: 'Organisation name must be between 2 and 120 characters.' });
        return;
      }

      const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? slugify(body.slug) : slugify(name);
      const baseSlug = rawSlug || `org-${Date.now()}`;
      const existing = db.raw.prepare('SELECT id FROM organisations WHERE slug = ?').get(baseSlug);
      const finalSlug = existing ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
      const orgId = `org-${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      db.raw
        .prepare(
          `INSERT INTO organisations (id, name, slug, country, description, category, website, avatar_url, cover_image_url, is_verified, owner_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(orgId, name, finalSlug, country, description, category, website, avatarUrl, coverImageUrl, user.id, now);

      db.raw
        .prepare(
          `INSERT INTO organisation_members (org_id, user_id, member_role, added_at)
           VALUES (?, ?, 'owner', ?)`
        )
        .run(orgId, user.id, now);

      const created = db.raw
        .prepare(
          `SELECT o.*, m.member_role FROM organisations o
           JOIN organisation_members m ON m.org_id = o.id
           WHERE o.id = ? AND m.user_id = ?`
        )
        .get(orgId, user.id) as unknown as DbOrgRow;

      res.status(201).json({ organisation: mapOrgRow(created) });
    }
  );

  // Public verified organisation profile page
  app.get('/api/org/public/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const org = db.raw
      .prepare('SELECT * FROM organisations WHERE slug = ?')
      .get(slug) as unknown as DbOrgRow | undefined;

    if (!org || org.is_verified === 0) {
      res.status(404).json({ error: 'Verified organisation profile not found.' });
      return;
    }

    const members = db.raw
      .prepare(
        `SELECT u.id as userId, u.full_name as fullName, u.username, m.member_role as memberRole, m.added_at as addedAt
         FROM organisation_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.org_id = ?
         ORDER BY m.added_at ASC`
      )
      .all(org.id) as unknown as OrganisationMemberInfo[];

    const projectRows = db.raw
      .prepare(
        `SELECT * FROM projects
         WHERE organisation_id = ? AND status = 'published' AND is_hidden = 0
         ORDER BY created_at DESC`
      )
      .all(org.id) as unknown as DbProjectRow[];

    res.json({
      organisation: mapOrgRow(org),
      members,
      projects: projectRows.map(mapProjectRow),
    });
  });

  app.get('/api/org/:orgId', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgId = String(req.params.orgId || '');
    const user = req.authUser!;

    const membership = db.raw
      .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { member_role: 'owner' | 'manager' | 'member' } | undefined;

    const isAdminAllowed =
      user.accountType === 'administrator' && user.adminPermissions.includes('organisations:read');

    if (!membership && !isAdminAllowed) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'organisation_workspace_denied',
        outcome: 'blocked',
        ipAddress: getClientIp(req),
        detail: `User blocked from accessing organisation workspace ${orgId}`,
      });
      res.status(403).json({
        error: 'You are not authorised to access this organisation workspace.',
      });
      return;
    }

    const org = db.raw
      .prepare('SELECT * FROM organisations WHERE id = ?')
      .get(orgId) as unknown as DbOrgRow | undefined;

    if (!org) {
      res.status(404).json({ error: 'Organisation workspace not found.' });
      return;
    }

    const members = db.raw
      .prepare(
        `SELECT u.id as userId, u.full_name as fullName, u.username, m.member_role as memberRole, m.added_at as addedAt
         FROM organisation_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.org_id = ?
         ORDER BY m.added_at ASC`
      )
      .all(orgId) as unknown as OrganisationMemberInfo[];

    res.json({
      organisation: mapOrgRow({ ...org, member_role: membership?.member_role || 'member' }),
      members,
    });
  });

  app.patch('/api/org/:orgId', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgId = String(req.params.orgId || '');
    const user = req.authUser!;

    const membership = db.raw
      .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { member_role: string } | undefined;

    if (!membership || (membership.member_role !== 'owner' && membership.member_role !== 'manager')) {
      res.status(403).json({ error: 'Only verified organisation owners or managers can update this profile.' });
      return;
    }

    const org = db.raw
      .prepare('SELECT * FROM organisations WHERE id = ?')
      .get(orgId) as unknown as DbOrgRow | undefined;

    if (!org) {
      res.status(404).json({ error: 'Organisation workspace not found.' });
      return;
    }
    if (org.is_verified === 0) {
      res.status(403).json({ error: 'Only verified organisations can publish or update public profiles.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === 'string' && body.name.trim().length >= 2 ? body.name.trim().slice(0, 120) : org.name;
    const country = typeof body.country === 'string' && body.country.trim().length >= 2 ? body.country.trim().slice(0, 80) : org.country;
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 1200) : org.description;
    const category = typeof body.category === 'string' ? resolveCategoryId(body.category, org.category) : org.category;
    const website = 'website' in body ? sanitizeHttpUrl(body.website) || null : org.website;
    const avatarUrl = 'avatarUrl' in body ? sanitizeImageUrl(body.avatarUrl) || null : org.avatar_url;
    const coverImageUrl = 'coverImageUrl' in body ? sanitizeImageUrl(body.coverImageUrl) || null : org.cover_image_url;

    db.raw
      .prepare(
        `UPDATE organisations
         SET name = ?, country = ?, description = ?, category = ?, website = ?, avatar_url = ?, cover_image_url = ?
         WHERE id = ?`
      )
      .run(name, country, description, category, website, avatarUrl, coverImageUrl, orgId);

    const updated = db.raw
      .prepare('SELECT * FROM organisations WHERE id = ?')
      .get(orgId) as unknown as DbOrgRow;

    res.json({
      organisation: mapOrgRow({ ...updated, member_role: membership.member_role as 'owner' | 'manager' }),
    });
  });

  app.post('/api/org/:orgId/members', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgId = String(req.params.orgId || '');
    const user = req.authUser!;

    const membership = db.raw
      .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { member_role: string } | undefined;

    if (!membership || membership.member_role !== 'owner') {
      res.status(403).json({ error: 'Only organisation owners can assign team members.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    const requestedRole = typeof body.memberRole === 'string' ? body.memberRole.trim().toLowerCase() : 'member';
    const memberRole: 'manager' | 'member' = requestedRole === 'manager' ? 'manager' : 'member';

    if (!identifier) {
      res.status(400).json({ error: 'Please supply the member username or email address.' });
      return;
    }

    const normalizedUser = normalizeUsername(identifier);
    const targetUser = db.raw
      .prepare('SELECT id, full_name, username FROM users WHERE email = ? OR username = ?')
      .get(identifier, normalizedUser) as { id: string; full_name: string; username: string } | undefined;

    if (!targetUser) {
      res.status(404).json({ error: 'No TIPSTARS account was found for that username or email.' });
      return;
    }

    const now = new Date().toISOString();
    db.raw
      .prepare(
        `INSERT INTO organisation_members (org_id, user_id, member_role, added_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(org_id, user_id) DO UPDATE SET member_role = excluded.member_role`
      )
      .run(orgId, targetUser.id, memberRole, now);

    const members = db.raw
      .prepare(
        `SELECT u.id as userId, u.full_name as fullName, u.username, m.member_role as memberRole, m.added_at as addedAt
         FROM organisation_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.org_id = ?
         ORDER BY m.added_at ASC`
      )
      .all(orgId) as unknown as OrganisationMemberInfo[];

    res.status(201).json({ members });
  });

  app.delete('/api/org/:orgId/members/:memberUserId', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgId = String(req.params.orgId || '');
    const memberUserId = String(req.params.memberUserId || '');
    const user = req.authUser!;

    const membership = db.raw
      .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { member_role: string } | undefined;

    if (!membership || membership.member_role !== 'owner') {
      res.status(403).json({ error: 'Only organisation owners can remove team members.' });
      return;
    }

    if (memberUserId === user.id) {
      res.status(400).json({ error: 'The primary owner cannot remove themselves from the organisation.' });
      return;
    }

    const result = db.raw
      .prepare("DELETE FROM organisation_members WHERE org_id = ? AND user_id = ? AND member_role != 'owner'")
      .run(orgId, memberUserId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Removable team member not found.' });
      return;
    }

    const members = db.raw
      .prepare(
        `SELECT u.id as userId, u.full_name as fullName, u.username, m.member_role as memberRole, m.added_at as addedAt
         FROM organisation_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.org_id = ?
         ORDER BY m.added_at ASC`
      )
      .all(orgId) as unknown as OrganisationMemberInfo[];

    res.json({ members });
  });

  app.patch(
    '/api/admin/organisations/:orgId/verify',
    requireAuth,
    requireAdminPermission('organisations:read'),
    (req: AuthedRequest, res: Response) => {
      const orgId = String(req.params.orgId || '');
      const body = req.body as Record<string, unknown>;
      const isVerified = body.isVerified !== false ? 1 : 0;
      const result = db.raw
        .prepare('UPDATE organisations SET is_verified = ? WHERE id = ?')
        .run(isVerified, orgId);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Organisation not found.' });
        return;
      }
      const org = db.raw.prepare('SELECT * FROM organisations WHERE id = ?').get(orgId) as unknown as DbOrgRow;
      res.json({ organisation: mapOrgRow(org) });
    }
  );

  // Administrator Functions — strictly require administrator role + explicit permissions
  app.get(
    '/api/admin/users',
    requireAuth,
    requireAdminPermission('users:read'),
    (_req: AuthedRequest, res: Response) => {
      const rows = db.raw
        .prepare(
          `SELECT id, full_name, username, email, country, account_type, admin_permissions, email_verified, mfa_enabled, account_status, created_at
           FROM users ORDER BY created_at DESC`
        )
        .all() as Array<Record<string, unknown>>;

      const users = rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        username: r.username,
        email: r.email,
        country: r.country,
        accountType: r.account_type,
        adminPermissions: safeJsonParse<AdminPermission[]>(String(r.admin_permissions || '[]'), []),
        emailVerified: r.email_verified === 1,
        mfaEnabled: r.mfa_enabled === 1,
        accountStatus: r.account_status,
        createdAt: r.created_at,
      }));
      res.json({ users });
    }
  );

  app.get(
    '/api/admin/security-events',
    requireAuth,
    requireAdminPermission('security_logs:read'),
    (_req: AuthedRequest, res: Response) => {
      const rows = db.raw
        .prepare('SELECT * FROM security_events ORDER BY created_at DESC LIMIT 100')
        .all() as Array<{
        id: string;
        user_id: string | null;
        event_type: string;
        outcome: 'success' | 'failure' | 'blocked';
        ip_address: string;
        detail: string;
        created_at: string;
      }>;

      const events: SecurityEventRecord[] = rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        eventType: r.event_type,
        outcome: r.outcome,
        ipAddress: r.ip_address,
        detail: r.detail,
        createdAt: r.created_at,
      }));
      res.json({ events });
    }
  );

  app.patch(
    '/api/admin/users/:userId/permissions',
    requireAuth,
    requireAdminPermission('users:manage'),
    (req: AuthedRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '');
      const body = req.body as Record<string, unknown>;
      const rawPerms = Array.isArray(body.adminPermissions) ? body.adminPermissions : [];
      const sanitized = rawPerms.filter((p): p is AdminPermission =>
        ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission)
      );

      const target = db.raw
        .prepare('SELECT id, account_type FROM users WHERE id = ?')
        .get(targetUserId) as { id: string; account_type: string } | undefined;

      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (target.account_type !== 'administrator') {
        res.status(400).json({ error: 'Explicit admin permissions apply only to administrator accounts.' });
        return;
      }

      db.raw
        .prepare('UPDATE users SET admin_permissions = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(sanitized), new Date().toISOString(), targetUserId);

      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'admin_permissions_updated',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Updated admin permissions for ${targetUserId}`,
      });

      res.json({ userId: targetUserId, adminPermissions: sanitized });
    }
  );

  // --------------------------------------------------------------------------
  // PHASE 3: CATEGORIES, MEDIA UPLOADS, CREATOR TOOLS, MODERATION & DISCOVERY
  // --------------------------------------------------------------------------

  app.get('/api/categories', (req: Request, res: Response) => {
    const includeInactive = req.query.all === 'true';
    let rows: DbCategoryRow[];
    if (includeInactive) {
      const authUser = resolveOptionalAuthUser(req);
      if (authUser?.accountType === 'administrator') {
        rows = db.raw
          .prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC')
          .all() as unknown as DbCategoryRow[];
      } else {
        rows = db.raw
          .prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC')
          .all() as unknown as DbCategoryRow[];
      }
    } else {
      rows = db.raw
        .prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC')
        .all() as unknown as DbCategoryRow[];
    }
    res.json({ categories: rows.map(mapCategoryRow) });
  });

  app.post(
    '/api/admin/categories',
    requireAuth,
    requireAdminPermission('categories:manage'),
    (req: AuthedRequest, res: Response) => {
      const body = req.body as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const shortLabel =
        typeof body.shortLabel === 'string' && body.shortLabel.trim()
          ? body.shortLabel.trim()
          : name;
      const description =
        typeof body.description === 'string' ? body.description.trim().slice(0, 320) : '';
      const sortOrder =
        typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
          ? Math.round(body.sortOrder)
          : 50;

      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Category name must be between 2 and 60 characters.' });
        return;
      }

      const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? slugify(body.slug) : slugify(name);
      const slug = rawSlug || `cat-${Date.now()}`;
      const existing = db.raw
        .prepare('SELECT id FROM categories WHERE id = ? OR slug = ?')
        .get(slug, slug);
      if (existing) {
        res.status(409).json({ error: 'A category with that name or slug already exists.' });
        return;
      }

      const now = new Date().toISOString();
      db.raw
        .prepare(
          `INSERT INTO categories (id, slug, name, short_label, description, is_active, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(slug, slug, name, shortLabel, description || `${name} builds and projects.`, sortOrder, now);

      const created = db.raw
        .prepare('SELECT * FROM categories WHERE id = ?')
        .get(slug) as unknown as DbCategoryRow;
      res.status(201).json({ category: mapCategoryRow(created) });
    }
  );

  app.patch(
    '/api/admin/categories/:id',
    requireAuth,
    requireAdminPermission('categories:manage'),
    (req: AuthedRequest, res: Response) => {
      const catId = String(req.params.id || '').trim().toLowerCase();
      const existing = db.raw
        .prepare('SELECT * FROM categories WHERE id = ?')
        .get(catId) as unknown as DbCategoryRow | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const name =
        typeof body.name === 'string' && body.name.trim().length >= 2
          ? body.name.trim().slice(0, 60)
          : existing.name;
      const shortLabel =
        typeof body.shortLabel === 'string' && body.shortLabel.trim()
          ? body.shortLabel.trim().slice(0, 40)
          : existing.short_label;
      const description =
        typeof body.description === 'string'
          ? body.description.trim().slice(0, 320)
          : existing.description;
      const isActive =
        typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : existing.is_active;
      const sortOrder =
        typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)
          ? Math.round(body.sortOrder)
          : existing.sort_order;

      db.raw
        .prepare(
          `UPDATE categories SET name = ?, short_label = ?, description = ?, is_active = ?, sort_order = ? WHERE id = ?`
        )
        .run(name, shortLabel, description, isActive, sortOrder, catId);

      const updated = db.raw
        .prepare('SELECT * FROM categories WHERE id = ?')
        .get(catId) as unknown as DbCategoryRow;
      res.json({ category: mapCategoryRow(updated) });
    }
  );

  app.delete(
    '/api/admin/categories/:id',
    requireAuth,
    requireAdminPermission('categories:manage'),
    (req: AuthedRequest, res: Response) => {
      const catId = String(req.params.id || '').trim().toLowerCase();
      const result = db.raw.prepare('DELETE FROM categories WHERE id = ?').run(catId);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }
      res.json({ deleted: true });
    }
  );

  // Safe image upload (PNG, JPEG, WEBP verified via magic bytes, confined to db.uploadDir)
  app.post('/api/media/upload', requireAuth, authFlowLimiter, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    let fileBuffer: Buffer | null = null;

    if (Buffer.isBuffer(req.body)) {
      fileBuffer = req.body;
    } else if (req.body && typeof req.body === 'object') {
      const rawB64 = (req.body as Record<string, unknown>).dataBase64;
      if (typeof rawB64 === 'string' && rawB64.trim()) {
        const cleaned = rawB64.trim().replace(/^data:[^;]+;base64,/i, '');
        if (/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
          fileBuffer = Buffer.from(cleaned, 'base64');
        }
      }
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      res.status(400).json({ error: 'Please provide an image file to upload.' });
      return;
    }

    if (fileBuffer.length > 5 * 1024 * 1024) {
      res.status(413).json({ error: 'Uploaded image must be 5 MB or smaller.' });
      return;
    }

    const mime = detectImageMimeFromMagicBytes(fileBuffer);
    if (!mime) {
      res.status(415).json({
        error: 'Unsupported file format. Only valid PNG, JPEG, and WEBP images are allowed.',
      });
      return;
    }

    const ext = extensionForMime(mime);
    const filename = `${crypto.randomUUID()}${ext}`;
    const resolvedUploadRoot = path.resolve(db.uploadDir);
    const destPath = path.resolve(resolvedUploadRoot, filename);

    if (!destPath.startsWith(`${resolvedUploadRoot}${path.sep}`)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }

    fs.writeFileSync(destPath, fileBuffer);
    const now = new Date().toISOString();
    db.raw
      .prepare(
        `INSERT INTO media_assets (id, owner_user_id, filename, mime_type, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(`med-${crypto.randomUUID()}`, user.id, filename, mime, fileBuffer.length, now);

    res.status(201).json({
      url: `/api/media/${filename}`,
      filename,
      mimeType: mime,
      sizeBytes: fileBuffer.length,
    });
  });

  app.get('/api/media/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }

    const resolvedUploadRoot = path.resolve(db.uploadDir);
    const filePath = path.resolve(resolvedUploadRoot, filename);
    if (!filePath.startsWith(`${resolvedUploadRoot}${path.sep}`) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }

    const ext = path.extname(filename).toLowerCase();
    const contentType =
      ext === '.png' ? 'image/png' : ext === '.jpg' ? 'image/jpeg' : 'image/webp';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(filePath);
  });

  // Creator Onboarding & Studio Tools
  app.get('/api/creators/check-username', (req: Request, res: Response) => {
    const raw = typeof req.query.username === 'string' ? req.query.username : '';
    const normalized = normalizeUsername(raw);
    if (!isValidUsername(normalized)) {
      res.json({
        available: false,
        normalized,
        reason: 'Use 3-40 lowercase letters, numbers, hyphens, or underscores.',
      });
      return;
    }
    const authUser = resolveOptionalAuthUser(req);
    const existingUser = db.raw
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(normalized) as { id: string } | undefined;
    const existingCreator = db.raw
      .prepare('SELECT user_id FROM creators WHERE username = ?')
      .get(normalized) as { user_id: string | null } | undefined;

    const takenBySomeoneElse =
      (existingUser && existingUser.id !== authUser?.id) ||
      (existingCreator && existingCreator.user_id !== authUser?.id);

    res.json({
      available: !takenBySomeoneElse,
      normalized,
      reason: takenBySomeoneElse ? 'That handle is already reserved on TIPSTARS.' : undefined,
    });
  });

  app.post('/api/creators/onboard', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.accountType !== 'supporter' && user.accountType !== 'creator') {
      res.status(403).json({
        error: 'Only Supporter or Creator accounts can complete creator onboarding.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim().length >= 2
        ? body.displayName.trim().slice(0, 120)
        : user.fullName;
    const desiredUsername =
      typeof body.username === 'string' && body.username.trim()
        ? normalizeUsername(body.username)
        : user.username;
    const bio = typeof body.bio === 'string' ? body.bio.trim() : '';
    const country =
      typeof body.country === 'string' && body.country.trim().length >= 2
        ? body.country.trim().slice(0, 80)
        : user.country;
    const location = typeof body.location === 'string' ? body.location.trim().slice(0, 120) || null : null;
    const category = resolveCategoryId(body.category, 'technology');
    const avatarUrl = sanitizeImageUrl(body.avatarUrl) || null;
    const coverImageUrl = sanitizeImageUrl(body.coverImageUrl) || null;
    const supportMessage =
      typeof body.supportMessage === 'string' ? body.supportMessage.trim().slice(0, 400) || null : null;
    const supportEnabled = body.supportEnabled !== false ? 1 : 0;
    const publicSupportActivityEnabled = body.publicSupportActivityEnabled === true ? 1 : 0;
    const portfolio = sanitizePortfolioInput(body.portfolio);
    const socialLinks = sanitizeSocialLinksInput(body.socialLinks);

    if (!isValidUsername(desiredUsername)) {
      res.status(400).json({
        error: 'Username must be 3-40 characters using lowercase letters, numbers, hyphens, or underscores.',
      });
      return;
    }
    if (bio.length < 10 || bio.length > 2000) {
      res.status(400).json({ error: 'Biography must be between 10 and 2000 characters.' });
      return;
    }

    const now = new Date().toISOString();
    const existingCreator = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ?')
      .get(user.id) as unknown as DbCreatorRow | undefined;

    const finalUsername = existingCreator ? existingCreator.username : desiredUsername;

    if (!existingCreator && finalUsername !== user.username) {
      const takenUser = db.raw
        .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
        .get(finalUsername, user.id);
      const takenCreator = db.raw
        .prepare('SELECT id FROM creators WHERE username = ?')
        .get(finalUsername);
      if (takenUser || takenCreator) {
        res.status(409).json({ error: 'That username is already taken.' });
        return;
      }
      db.raw
        .prepare('UPDATE users SET username = ?, updated_at = ? WHERE id = ?')
        .run(finalUsername, now, user.id);
    }

    if (user.accountType === 'supporter') {
      db.raw
        .prepare("UPDATE users SET account_type = 'creator', country = ?, updated_at = ? WHERE id = ?")
        .run(country, now, user.id);
    } else {
      db.raw
        .prepare('UPDATE users SET country = ?, updated_at = ? WHERE id = ?')
        .run(country, now, user.id);
    }

    if (existingCreator) {
      db.raw
        .prepare(
          `UPDATE creators
           SET display_name = ?, avatar_url = ?, cover_image_url = ?, bio = ?, country = ?, location = ?,
               category = ?, portfolio_json = ?, social_links_json = ?, support_message = ?,
               support_enabled = ?, public_support_activity_enabled = ?
           WHERE id = ?`
        )
        .run(
          displayName,
          avatarUrl ?? existingCreator.avatar_url,
          coverImageUrl ?? existingCreator.cover_image_url,
          bio,
          country,
          location,
          category,
          JSON.stringify(portfolio),
          JSON.stringify(socialLinks),
          supportMessage,
          supportEnabled,
          publicSupportActivityEnabled,
          existingCreator.id
        );
    } else {
      db.raw
        .prepare(
          `INSERT INTO creators (id, user_id, username, display_name, avatar_url, cover_image_url, bio, country, location, category, portfolio_json, social_links_json, support_message, support_enabled, public_support_activity_enabled, is_featured, is_trending, is_hidden, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)`
        )
        .run(
          `creator-${crypto.randomUUID()}`,
          user.id,
          finalUsername,
          displayName,
          avatarUrl,
          coverImageUrl,
          bio,
          country,
          location,
          category,
          JSON.stringify(portfolio),
          JSON.stringify(socialLinks),
          supportMessage,
          supportEnabled,
          publicSupportActivityEnabled,
          now
        );
    }

    const updatedCreator = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ?')
      .get(user.id) as unknown as DbCreatorRow;

    logSecurityEvent(db, {
      userId: user.id,
      eventType: 'creator_onboarded',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: `Completed creator onboarding (@${finalUsername})`,
    });

    res.status(existingCreator ? 200 : 201).json({
      user: loadAuthenticatedUser(user.id),
      creator: mapCreatorRow(updatedCreator),
    });
  });

  app.patch('/api/creators/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.accountType !== 'creator' && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only Creator accounts can update creator studio settings.' });
      return;
    }

    const existing = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
      .get(user.id, user.username) as unknown as DbCreatorRow | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Creator profile not found. Complete creator onboarding first.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim().length >= 2
        ? body.displayName.trim().slice(0, 120)
        : existing.display_name;
    const bio =
      typeof body.bio === 'string' && body.bio.trim().length >= 10
        ? body.bio.trim().slice(0, 2000)
        : existing.bio;
    const country =
      typeof body.country === 'string' ? body.country.trim().slice(0, 80) || null : existing.country;
    const location =
      typeof body.location === 'string' ? body.location.trim().slice(0, 120) || null : existing.location;
    const category =
      typeof body.category === 'string'
        ? resolveCategoryId(body.category, existing.category)
        : existing.category;
    const avatarUrl =
      'avatarUrl' in body ? sanitizeImageUrl(body.avatarUrl) || null : existing.avatar_url;
    const coverImageUrl =
      'coverImageUrl' in body ? sanitizeImageUrl(body.coverImageUrl) || null : existing.cover_image_url;
    const portfolioJson =
      'portfolio' in body
        ? JSON.stringify(sanitizePortfolioInput(body.portfolio))
        : existing.portfolio_json;
    const socialLinksJson =
      'socialLinks' in body
        ? JSON.stringify(sanitizeSocialLinksInput(body.socialLinks))
        : existing.social_links_json;
    const supportMessage =
      'supportMessage' in body
        ? typeof body.supportMessage === 'string'
          ? body.supportMessage.trim().slice(0, 400) || null
          : null
        : existing.support_message;
    const supportEnabled =
      typeof body.supportEnabled === 'boolean'
        ? body.supportEnabled
          ? 1
          : 0
        : existing.support_enabled;
    const publicSupportActivityEnabled =
      typeof body.publicSupportActivityEnabled === 'boolean'
        ? body.publicSupportActivityEnabled
          ? 1
          : 0
        : existing.public_support_activity_enabled;

    db.raw
      .prepare(
        `UPDATE creators
         SET display_name = ?, avatar_url = ?, cover_image_url = ?, bio = ?, country = ?, location = ?,
             category = ?, portfolio_json = ?, social_links_json = ?, support_message = ?,
             support_enabled = ?, public_support_activity_enabled = ?
         WHERE id = ?`
      )
      .run(
        displayName,
        avatarUrl,
        coverImageUrl,
        bio,
        country,
        location,
        category,
        portfolioJson,
        socialLinksJson,
        supportMessage,
        supportEnabled,
        publicSupportActivityEnabled,
        existing.id
      );

    db.raw
      .prepare('UPDATE projects SET public_support_activity_permitted = ? WHERE creator_username = ?')
      .run(publicSupportActivityEnabled, existing.username);

    const updated = db.raw
      .prepare('SELECT * FROM creators WHERE id = ?')
      .get(existing.id) as unknown as DbCreatorRow;
    res.json({ creator: mapCreatorRow(updated) });
  });

  app.get('/api/creators/me/projects', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.accountType !== 'creator' && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only Creator accounts can access creator project management.' });
      return;
    }
    const creatorRow = db.raw
      .prepare('SELECT username FROM creators WHERE user_id = ? OR username = ?')
      .get(user.id, user.username) as { username: string } | undefined;
    if (!creatorRow) {
      res.json({ projects: [] });
      return;
    }
    const rows = db.raw
      .prepare('SELECT * FROM projects WHERE creator_username = ? ORDER BY created_at DESC')
      .all(creatorRow.username) as unknown as DbProjectRow[];
    res.json({ projects: rows.map(mapProjectRow) });
  });

  app.get('/api/creators/me/supporter-activity', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.accountType !== 'creator' && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only Creator accounts can view creator supporter activity.' });
      return;
    }
    const creatorRow = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
      .get(user.id, user.username) as unknown as DbCreatorRow | undefined;
    if (!creatorRow) {
      res.json({ activity: [], supportEnabled: false, publicSupportActivityEnabled: false });
      return;
    }
    const projRows = db.raw
      .prepare('SELECT * FROM projects WHERE creator_username = ?')
      .all(creatorRow.username) as unknown as DbProjectRow[];
    const activity = projRows
      .map(mapProjectRow)
      .flatMap((p) =>
        p.publicSupportActivity.map((entry) => ({
          ...entry,
          projectTitle: p.title,
          projectSlug: p.slug,
        }))
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({
      activity,
      supportEnabled: creatorRow.support_enabled !== 0,
      publicSupportActivityEnabled: creatorRow.public_support_activity_enabled === 1,
    });
  });

  // Admin Featured & Trending Controls
  app.get('/api/admin/creators', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (
      user.accountType !== 'administrator' ||
      (!user.adminPermissions.includes('users:read') &&
        !user.adminPermissions.includes('users:manage') &&
        !user.adminPermissions.includes('compliance:manage'))
    ) {
      res.status(403).json({ error: 'Administrative permission is required.' });
      return;
    }
    const rows = db.raw
      .prepare('SELECT * FROM creators ORDER BY created_at DESC')
      .all() as unknown as DbCreatorRow[];
    res.json({ creators: rows.map(mapCreatorRow) });
  });

  app.patch(
    '/api/admin/creators/:username/feature',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const user = req.authUser!;
      if (
        user.accountType !== 'administrator' ||
        (!user.adminPermissions.includes('users:manage') &&
          !user.adminPermissions.includes('compliance:manage'))
      ) {
        res.status(403).json({ error: 'Administrative permission is required to feature creators.' });
        return;
      }

      const username = normalizeUsername(String(req.params.username || ''));
      const existing = db.raw
        .prepare('SELECT * FROM creators WHERE username = ?')
        .get(username) as unknown as DbCreatorRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Creator profile not found.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const isFeatured =
        typeof body.isFeatured === 'boolean' ? (body.isFeatured ? 1 : 0) : existing.is_featured;
      const isTrending =
        typeof body.isTrending === 'boolean' ? (body.isTrending ? 1 : 0) : existing.is_trending;

      db.raw
        .prepare('UPDATE creators SET is_featured = ?, is_trending = ? WHERE id = ?')
        .run(isFeatured, isTrending, existing.id);

      const updated = db.raw
        .prepare('SELECT * FROM creators WHERE id = ?')
        .get(existing.id) as unknown as DbCreatorRow;
      res.json({ creator: mapCreatorRow(updated) });
    }
  );

  // Moderation & Reporting Endpoints
  app.post('/api/reports', authFlowLimiter, (req: Request, res: Response) => {
    const authUser = resolveOptionalAuthUser(req);
    const body = req.body as Record<string, unknown>;
    const targetType =
      body.targetType === 'creator' || body.targetType === 'project' ? body.targetType : null;
    const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 120) : '';
    const details = typeof body.details === 'string' ? body.details.trim().slice(0, 1500) : '';

    if (!targetType || !targetId || reason.length < 3) {
      res.status(400).json({ error: 'Target type, target identifier, and reason are required.' });
      return;
    }

    const reportId = `rep-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const reporterLabel = authUser ? `@${authUser.username}` : 'Public visitor';

    db.raw
      .prepare(
        `INSERT INTO moderation_reports (id, reporter_user_id, reporter_label, target_type, target_id, reason, details, status, resolution_notes, reviewed_by_user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL, ?, ?)`
      )
      .run(
        reportId,
        authUser?.id || null,
        reporterLabel,
        targetType,
        targetId,
        reason,
        details,
        now,
        now
      );

    logSecurityEvent(db, {
      userId: authUser?.id || null,
      eventType: 'moderation_report_submitted',
      outcome: 'success',
      ipAddress: getClientIp(req),
      detail: `Reported ${targetType} (${targetId}): ${reason}`,
    });

    const created = db.raw
      .prepare('SELECT * FROM moderation_reports WHERE id = ?')
      .get(reportId) as unknown as DbReportRow;

    res.status(201).json({ report: mapReportRow(created) });
  });

  app.get(
    '/api/admin/reports',
    requireAuth,
    requireAdminPermission('compliance:manage'),
    (_req: AuthedRequest, res: Response) => {
      const rows = db.raw
        .prepare('SELECT * FROM moderation_reports ORDER BY created_at DESC')
        .all() as unknown as DbReportRow[];
      res.json({ reports: rows.map(mapReportRow) });
    }
  );

  app.patch(
    '/api/admin/reports/:reportId',
    requireAuth,
    requireAdminPermission('compliance:manage'),
    (req: AuthedRequest, res: Response) => {
      const reportId = String(req.params.reportId || '');
      const existing = db.raw
        .prepare('SELECT * FROM moderation_reports WHERE id = ?')
        .get(reportId) as unknown as DbReportRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Moderation report not found.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const validStatuses = ['open', 'under_review', 'resolved_action_taken', 'dismissed'];
      const status =
        typeof body.status === 'string' && validStatuses.includes(body.status)
          ? (body.status as DbReportRow['status'])
          : existing.status;
      const resolutionNotes =
        typeof body.resolutionNotes === 'string'
          ? body.resolutionNotes.trim().slice(0, 1000) || null
          : existing.resolution_notes;
      const now = new Date().toISOString();

      db.raw
        .prepare(
          `UPDATE moderation_reports
           SET status = ?, resolution_notes = ?, reviewed_by_user_id = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(status, resolutionNotes, req.authUser!.id, now, reportId);

      if (typeof body.hideTarget === 'boolean') {
        const hideFlag = body.hideTarget ? 1 : 0;
        if (existing.target_type === 'creator') {
          db.raw
            .prepare('UPDATE creators SET is_hidden = ? WHERE username = ? OR id = ?')
            .run(hideFlag, existing.target_id, existing.target_id);
        } else if (existing.target_type === 'project') {
          db.raw
            .prepare('UPDATE projects SET is_hidden = ? WHERE slug = ? OR id = ?')
            .run(hideFlag, existing.target_id, existing.target_id);
        }
      }

      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'moderation_report_updated',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Report ${reportId} updated to ${status}`,
      });

      const updated = db.raw
        .prepare('SELECT * FROM moderation_reports WHERE id = ?')
        .get(reportId) as unknown as DbReportRow;
      res.json({ report: mapReportRow(updated) });
    }
  );

  // Public Discovery: Creators & Projects
  app.get('/api/creators', (req: Request, res: Response) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const location = typeof req.query.location === 'string' ? req.query.location.trim().toLowerCase() : '';
    const tab = typeof req.query.tab === 'string' ? req.query.tab.trim().toLowerCase() : 'all';
    const sort = typeof req.query.sort === 'string' ? req.query.sort.trim().toLowerCase() : 'newest';

    const rows = db.raw
      .prepare('SELECT * FROM creators WHERE is_hidden = 0 ORDER BY created_at DESC')
      .all() as unknown as DbCreatorRow[];
    let results = rows.map(mapCreatorRow);

    if (tab === 'featured') {
      results = results.filter((c) => c.isFeatured);
    } else if (tab === 'trending') {
      results = results.filter((c) => c.isTrending);
    } else if (tab === 'recently-supported') {
      const projRows = db.raw
        .prepare("SELECT * FROM projects WHERE status = 'published' AND is_hidden = 0")
        .all() as unknown as DbProjectRow[];
      const supportedUsernames = new Set(
        projRows
          .map(mapProjectRow)
          .filter((p) => p.publicSupportActivityPermitted && p.publicSupportActivity.length > 0)
          .map((p) => p.creatorUsername)
      );
      results = results.filter((c) => c.publicSupportActivityEnabled && supportedUsernames.has(c.username));
    }

    if (category && category !== 'all') {
      results = results.filter((c) => c.category.toLowerCase() === category);
    }
    if (location && location !== 'all') {
      results = results.filter((c) =>
        `${c.location || ''} ${c.country || ''}`.toLowerCase().includes(location)
      );
    }
    if (search) {
      results = results.filter((c) =>
        [c.displayName, c.username, c.bio, c.location || '', c.country || '']
          .join(' ')
          .toLowerCase()
          .includes(search)
      );
    }

    if (sort === 'oldest') {
      results.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (sort === 'az') {
      results.sort((a, b) => a.displayName.localeCompare(b.displayName));
    } else {
      results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const availableLocations = Array.from(
      new Set(
        rows
          .flatMap((c) => [c.location?.trim(), c.country?.trim()])
          .filter((loc): loc is string => Boolean(loc && loc.length > 0))
      )
    ).sort();

    res.json({
      creators: results,
      availableLocations,
      total: rows.length,
    });
  });

  app.get('/api/creators/:username', (req: Request, res: Response) => {
    const username = normalizeUsername(String(req.params.username || ''));
    const row = db.raw
      .prepare('SELECT * FROM creators WHERE username = ?')
      .get(username) as unknown as DbCreatorRow | undefined;

    if (!row || row.is_hidden === 1) {
      res.status(404).json({ error: 'Creator profile not found.' });
      return;
    }

    const authUser = resolveOptionalAuthUser(req);
    const isOwner = authUser && authUser.username === row.username;

    const creator = mapCreatorRow(row);
    const projectRows = (
      isOwner
        ? db.raw
            .prepare('SELECT * FROM projects WHERE creator_username = ? ORDER BY created_at DESC')
            .all(creator.username)
        : db.raw
            .prepare(
              "SELECT * FROM projects WHERE creator_username = ? AND status = 'published' AND is_hidden = 0 ORDER BY created_at DESC"
            )
            .all(creator.username)
    ) as unknown as DbProjectRow[];
    const creatorProjects = projectRows.map(mapProjectRow);

    const settledPublicTips: PublicSupportEntry[] = creator.publicSupportActivityEnabled
      ? (
          db.raw
            .prepare(
              `SELECT transaction_ref, supporter_display_name, note, gross_amount_minor, currency, is_test, settled_at, created_at
               FROM payment_intents
               WHERE creator_username = ? AND status = 'succeeded' AND is_anonymous = 0
               ORDER BY created_at DESC LIMIT 30`
            )
            .all(creator.username) as Array<{
            transaction_ref: string;
            supporter_display_name: string;
            note: string;
            gross_amount_minor: number;
            currency: CurrencyCode;
            is_test: number;
            settled_at: string | null;
            created_at: string;
          }>
        ).map((t) => {
          const cfg = SUPPORTED_CURRENCIES[t.currency];
          const amountLabel = cfg
            ? `${cfg.symbol}${(t.gross_amount_minor / cfg.minorUnitsPerMajor).toFixed(2)} ${t.currency}`
            : `${t.gross_amount_minor} ${t.currency}`;
          return {
            id: t.transaction_ref,
            supporterName: t.supporter_display_name,
            note: t.note || `Supported with ${amountLabel}${t.is_test === 1 ? ' (TEST)' : ''}`,
            createdAt: t.settled_at || t.created_at,
          };
        })
      : [];

    const projectPublicSupport: PublicSupportEntry[] = creator.publicSupportActivityEnabled
      ? creatorProjects
          .filter((p) => p.publicSupportActivityPermitted)
          .flatMap((p) => p.publicSupportActivity)
      : [];

    const seenSupportIds = new Set<string>();
    const recentPublicSupport = [...settledPublicTips, ...projectPublicSupport]
      .filter((item) => {
        if (seenSupportIds.has(item.id)) return false;
        seenSupportIds.add(item.id);
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({
      creator,
      projects: creatorProjects,
      recentPublicSupport,
    });
  });

  app.get('/api/projects', (req: Request, res: Response) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const tab = typeof req.query.tab === 'string' ? req.query.tab.trim().toLowerCase() : 'all';
    const sort = typeof req.query.sort === 'string' ? req.query.sort.trim().toLowerCase() : 'newest';

    const projRows = db.raw
      .prepare("SELECT * FROM projects WHERE status = 'published' AND is_hidden = 0 ORDER BY created_at DESC")
      .all() as unknown as DbProjectRow[];
    let results = projRows.map(mapProjectRow);

    if (tab === 'trending') {
      results = results.filter((p) => p.isTrending);
    } else if (tab === 'featured') {
      results = results.filter((p) => p.isFeatured);
    }
    if (category && category !== 'all') {
      results = results.filter((p) => p.category.toLowerCase() === category);
    }
    if (search) {
      results = results.filter((p) =>
        [p.title, p.summary, p.description, p.creatorUsername].join(' ').toLowerCase().includes(search)
      );
    }

    if (sort === 'oldest') {
      results.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (sort === 'az') {
      results.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const enriched = results.map((project) => {
      const cRow = db.raw
        .prepare('SELECT * FROM creators WHERE username = ?')
        .get(project.creatorUsername) as unknown as DbCreatorRow | undefined;
      return {
        project,
        creator: cRow ? mapCreatorRow(cRow) : null,
      };
    });

    res.json({
      projects: enriched,
      total: projRows.length,
    });
  });

  app.get('/api/projects/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const row = db.raw
      .prepare('SELECT * FROM projects WHERE slug = ?')
      .get(slug) as unknown as DbProjectRow | undefined;
    if (!row || row.is_hidden === 1) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const authUser = resolveOptionalAuthUser(req);
    const isOwner = authUser && authUser.username === row.creator_username;
    if (row.status === 'archived' && !isOwner && authUser?.accountType !== 'administrator') {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const project = mapProjectRow(row);
    const cRow = db.raw
      .prepare('SELECT * FROM creators WHERE username = ?')
      .get(project.creatorUsername) as unknown as DbCreatorRow | undefined;
    res.json({ project, creator: cRow ? mapCreatorRow(cRow) : null });
  });

  // Publishing projects requires authentication and creator/organisation/admin ownership
  app.post('/api/projects', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (
      user.accountType !== 'creator' &&
      user.accountType !== 'organisation' &&
      user.accountType !== 'administrator'
    ) {
      res.status(403).json({ error: 'Only Creator or verified Organisation accounts can publish projects.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const categoryRaw = typeof body.category === 'string' ? body.category : '';

    if (title.length < 3 || description.length < 15) {
      res.status(400).json({ error: 'Project title (3+ chars) and description (15+ chars) are required.' });
      return;
    }

    let organisationId: string | null = null;
    if (typeof body.organisationId === 'string' && body.organisationId.trim()) {
      const orgMember = db.raw
        .prepare('SELECT org_id, member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
        .get(body.organisationId.trim(), user.id) as
        | { org_id: string; member_role: string }
        | undefined;
      if (!orgMember || (orgMember.member_role !== 'owner' && orgMember.member_role !== 'manager')) {
        res.status(403).json({ error: 'Only organisation owners or managers can publish projects for this organisation.' });
        return;
      }
      organisationId = orgMember.org_id;
    } else if (user.accountType === 'organisation') {
      res.status(400).json({ error: 'Organisation accounts must select an authorised organisation workspace to publish a project.' });
      return;
    }

    let creatorRow = db.raw
      .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
      .get(user.id, user.username) as unknown as DbCreatorRow | undefined;

    if (!creatorRow && organisationId) {
      const nowOrg = new Date().toISOString();
      db.raw
        .prepare(
          `INSERT INTO creators
           (id, user_id, username, display_name, avatar_url, cover_image_url, bio, country, location, category, portfolio_json, social_links_json, support_message, support_enabled, public_support_activity_enabled, is_featured, is_trending, is_hidden, created_at)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, NULL, 'community-development', '[]', '{}', NULL, 1, 0, 0, 0, 1, ?)`
        )
        .run(
          `cr-${crypto.randomUUID()}`,
          user.id,
          user.username,
          user.fullName,
          `Organisation project steward for ${user.fullName}.`,
          user.country,
          nowOrg
        );
      creatorRow = db.raw
        .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
        .get(user.id, user.username) as unknown as DbCreatorRow | undefined;
    }

    if (!creatorRow) {
      res.status(404).json({ error: 'Creator profile not found for this account.' });
      return;
    }

    const baseSlug = slugify(title) || `project-${Date.now()}`;
    const existingSlug = db.raw.prepare('SELECT id FROM projects WHERE slug = ?').get(baseSlug);
    const uniqueSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

    const images = Array.isArray(body.images)
      ? body.images.map(sanitizeImageUrl).filter((u): u is string => Boolean(u))
      : [];
    const category = resolveCategoryId(categoryRaw, creatorRow.category);
    const now = new Date().toISOString();
    const projectId = `proj-${crypto.randomUUID()}`;

    db.raw
      .prepare(
        `INSERT INTO projects (id, slug, creator_username, organisation_id, title, summary, description, category, status, images_json, updates_json, public_support_activity_permitted, public_support_activity_json, is_trending, is_hidden, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, '[]', ?, '[]', 0, 0, ?, ?)`
      )
      .run(
        projectId,
        uniqueSlug,
        creatorRow.username,
        organisationId,
        title,
        summary || description.slice(0, 140),
        description,
        category,
        JSON.stringify(images),
        creatorRow.public_support_activity_enabled,
        now,
        now
      );

    const createdRow = db.raw
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(projectId) as unknown as DbProjectRow;
    res.status(201).json({ project: mapProjectRow(createdRow) });
  });

  app.patch('/api/projects/:slug', requireAuth, (req: AuthedRequest, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const row = db.raw
      .prepare('SELECT * FROM projects WHERE slug = ?')
      .get(slug) as unknown as DbProjectRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const user = req.authUser!;
    if (row.creator_username !== user.username && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only the project owner can edit this project.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const title =
      typeof body.title === 'string' && body.title.trim().length >= 3
        ? body.title.trim().slice(0, 140)
        : row.title;
    const description =
      typeof body.description === 'string' && body.description.trim().length >= 15
        ? body.description.trim()
        : row.description;
    const summary =
      typeof body.summary === 'string'
        ? body.summary.trim().slice(0, 220) || description.slice(0, 140)
        : row.summary;
    const category =
      typeof body.category === 'string' ? resolveCategoryId(body.category, row.category) : row.category;
    const imagesJson = Array.isArray(body.images)
      ? JSON.stringify(body.images.map(sanitizeImageUrl).filter((u): u is string => Boolean(u)))
      : row.images_json;
    const now = new Date().toISOString();

    db.raw
      .prepare(
        `UPDATE projects
         SET title = ?, summary = ?, description = ?, category = ?, images_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(title, summary, description, category, imagesJson, now, row.id);

    const updated = db.raw
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(row.id) as unknown as DbProjectRow;
    res.json({ project: mapProjectRow(updated) });
  });

  app.patch('/api/projects/:slug/archive', requireAuth, (req: AuthedRequest, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const row = db.raw
      .prepare('SELECT * FROM projects WHERE slug = ?')
      .get(slug) as unknown as DbProjectRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const user = req.authUser!;
    if (row.creator_username !== user.username && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only the project owner can archive or restore this project.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const nextStatus: ProjectStatus =
      body.archived === false ? 'published' : body.archived === true ? 'archived' : row.status === 'archived' ? 'published' : 'archived';
    const now = new Date().toISOString();

    db.raw
      .prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, now, row.id);

    const updated = db.raw
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(row.id) as unknown as DbProjectRow;
    res.json({ project: mapProjectRow(updated) });
  });

  app.post('/api/projects/:slug/updates', requireAuth, (req: AuthedRequest, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const row = db.raw
      .prepare('SELECT * FROM projects WHERE slug = ?')
      .get(slug) as unknown as DbProjectRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const user = req.authUser!;
    if (row.creator_username !== user.username && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only the project owner can publish updates.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const updateBody = typeof body.body === 'string' ? body.body.trim() : '';
    if (!title || !updateBody) {
      res.status(400).json({ error: 'Update title and details are required.' });
      return;
    }

    const updates = safeJsonParse<ProjectUpdate[]>(row.updates_json, []);
    const update: ProjectUpdate = {
      id: `upd-${crypto.randomUUID()}`,
      title,
      body: updateBody,
      publishedAt: new Date().toISOString(),
    };
    updates.unshift(update);

    db.raw
      .prepare('UPDATE projects SET updates_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(updates), new Date().toISOString(), row.id);

    const updatedRow = db.raw
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(row.id) as unknown as DbProjectRow;
    res.status(201).json({ update, project: mapProjectRow(updatedRow) });
  });

  app.post('/api/support-inquiry', authFlowLimiter, (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const topic = typeof body.topic === 'string' ? body.topic.trim() : 'General Support';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!name || !isValidEmail(email) || message.length < 10) {
      res.status(400).json({
        error: 'Please enter your name, a valid email address, and a message of at least 10 characters.',
      });
      return;
    }

    const id = `inq-${crypto.randomUUID()}`;
    db.raw
      .prepare(
        'INSERT INTO support_inquiries (id, name, email, topic, message, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(id, name, email, topic, message, new Date().toISOString());

    res.status(201).json({
      received: true,
      referenceId: id,
      message: 'Your support message has been logged. Our team will respond via email.',
    });
  });

  const ttsLimiter = createRateLimiter(db, {
    windowMs: 10 * 60 * 1000,
    maxRequests: 25,
    bucketPrefix: 'tts',
  });

  app.post('/api/tts', ttsLimiter, async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      const rawVoice = typeof body.voiceName === 'string' ? body.voiceName.trim() : 'Kore';
      const rawStyle = typeof body.style === 'string' ? body.style.trim() : '';

      if (!rawText) {
        res.status(400).json({ error: 'Text is required for audio narration.' });
        return;
      }

      const clippedText = rawText.slice(0, 2200);
      const selectedVoice: TtsVoiceName = VALID_VOICES.includes(rawVoice as TtsVoiceName)
        ? (rawVoice as TtsVoiceName)
        : 'Kore';

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: clippedText,
                speechMetadata: {
                  style: rawStyle || 'Clear, grounded, articulate narrator',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((part) => part.inlineData?.data);
      const base64Audio = audioPart?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({
          error: 'No audio data was returned by the speech synthesis model.',
        });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: audioPart?.inlineData?.mimeType || 'audio/wav',
        model: 'gemini-3.8-flash-tts',
        voiceName: selectedVoice,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to generate audio narration at this time.';
      console.error('TTS generation error:', error);
      res.status(500).json({ error: message });
    }
  });

  // ==========================================================================
  // PHASE 4: TIPPING, PAYMENT ADAPTERS, WEBHOOKS, LEDGER & FINANCIAL ADMIN
  // ==========================================================================

  app.get('/api/currencies', (_req: Request, res: Response) => {
    const currencies = listCurrencyConfigs(db);
    res.json({
      defaultCurrency: currencies.find((c) => c.isInitialDefault)?.code || 'NGN',
      currencies,
    });
  });

  app.get('/api/payments/providers', (_req: Request, res: Response) => {
    const config = getPlatformFinancialConfig(db);
    const currencies = listCurrencyConfigs(db);
    res.json({
      providers: listProviderCapabilities(db),
      defaultCurrency: currencies.find((c) => c.isInitialDefault)?.code || 'NGN',
      currencies,
      legacyCurrencies: SUPPORTED_CURRENCIES,
      config,
    });
  });

  app.post('/api/tips/quote', (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const creatorUsername = normalizeUsername(
        typeof body.creatorUsername === 'string' ? body.creatorUsername : ''
      );
      const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'NGN';
      const referenceCurrency =
        typeof body.referenceCurrency === 'string' && body.referenceCurrency.trim()
          ? body.referenceCurrency.trim().toUpperCase()
          : undefined;
      const provider: PaymentProviderId = isValidProvider(body.provider)
        ? body.provider
        : 'simulated_test';
      const grossAmountMinor = Number(body.grossAmountMinor);

      if (!creatorUsername) {
        res.status(400).json({ error: 'creatorUsername is required.' });
        return;
      }
      const creatorRow = db.raw
        .prepare('SELECT username, support_enabled, is_hidden FROM creators WHERE username = ?')
        .get(creatorUsername) as
        | { username: string; support_enabled: number; is_hidden: number }
        | undefined;
      if (!creatorRow || creatorRow.is_hidden === 1) {
        res.status(404).json({ error: 'Creator not found.' });
        return;
      }
      if (creatorRow.support_enabled === 0) {
        res.status(400).json({ error: 'This creator has currently paused receiving tips.' });
        return;
      }

      const currCfg = getCurrencyConfig(db, currency);
      if (!currCfg && !isValidCurrency(currency)) {
        res.status(400).json({ error: `Unsupported currency '${currency}'.` });
        return;
      }
      if (currCfg && !currCfg.isEnabled) {
        res.status(400).json({ error: `Currency '${currency}' is currently disabled.` });
        return;
      }

      const config = getPlatformFinancialConfig(db);
      const breakdown = calculateFeeBreakdown({
        currency: currency as CurrencyCode,
        grossAmountMinor,
        provider,
        config,
        db,
        referenceCurrency,
      });

      res.json({
        breakdown,
        providerCapability: getProviderAdapter(provider).getCapability(config),
        currencyConfig: currCfg,
      });
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to calculate fee breakdown.' });
    }
  });

  const tipIntentLimiter = createRateLimiter(db, {
    windowMs: 10 * 60 * 1000,
    maxRequests: 60,
    bucketPrefix: 'tip_intent',
  });

  app.post('/api/tips/intents', tipIntentLimiter, async (req: Request, res: Response) => {
    try {
      const authUser = resolveOptionalAuthUser(req);
      const body = req.body as Record<string, unknown>;

      const creatorUsername = normalizeUsername(
        typeof body.creatorUsername === 'string' ? body.creatorUsername : ''
      );
      const projectSlug =
        typeof body.projectSlug === 'string' && body.projectSlug.trim()
          ? body.projectSlug.trim().toLowerCase()
          : null;
      const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'NGN';
      const displayCurrency =
        typeof body.displayCurrency === 'string' && body.displayCurrency.trim()
          ? body.displayCurrency.trim().toUpperCase()
          : typeof body.referenceCurrency === 'string' && body.referenceCurrency.trim()
          ? body.referenceCurrency.trim().toUpperCase()
          : currency;
      const supporterCountry =
        typeof body.supporterCountry === 'string' && body.supporterCountry.trim()
          ? body.supporterCountry.trim()
          : authUser?.country || null;
      const provider: PaymentProviderId = isValidProvider(body.provider)
        ? body.provider
        : 'simulated_test';
      const grossAmountMinor = Number(body.grossAmountMinor);
      const frequency: TipFrequency = body.frequency === 'monthly' ? 'monthly' : 'one_time';
      const isAnonymous = body.isAnonymous === true;
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '';
      const rawSupporterName =
        typeof body.supporterName === 'string' ? body.supporterName.trim().slice(0, 80) : '';
      const supporterDisplayName = isAnonymous
        ? 'Anonymous Supporter'
        : authUser?.fullName || rawSupporterName || 'Supporter';

      const headerIdempotency = req.headers['idempotency-key'];
      const idempotencyKey =
        typeof headerIdempotency === 'string' && headerIdempotency.trim()
          ? headerIdempotency.trim().slice(0, 128)
          : typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
          ? body.idempotencyKey.trim().slice(0, 128)
          : `idem-${crypto.randomUUID()}`;

      if (!creatorUsername) {
        res.status(400).json({ error: 'creatorUsername is required.' });
        return;
      }

      if (frequency === 'monthly' && !authUser) {
        res.status(401).json({
          error: 'Please sign in to set up recurring monthly support so you can manage or cancel it anytime.',
        });
        return;
      }

      const creatorRow = db.raw
        .prepare('SELECT username, display_name, support_enabled, is_hidden FROM creators WHERE username = ?')
        .get(creatorUsername) as
        | { username: string; display_name: string; support_enabled: number; is_hidden: number }
        | undefined;
      if (!creatorRow || (creatorRow.is_hidden === 1 && !projectSlug && !body.organisationId)) {
        res.status(404).json({ error: 'Creator profile not found.' });
        return;
      }
      if (creatorRow.support_enabled === 0) {
        res.status(400).json({ error: 'This creator is not currently accepting tips.' });
        return;
      }

      let resolvedOrganisationId: string | null =
        typeof body.organisationId === 'string' && body.organisationId.trim()
          ? body.organisationId.trim()
          : null;

      if (projectSlug) {
        const proj = db.raw
          .prepare('SELECT slug, creator_username, organisation_id, is_hidden FROM projects WHERE slug = ?')
          .get(projectSlug) as
          | { slug: string; creator_username: string; organisation_id: string | null; is_hidden: number }
          | undefined;
        if (!proj || proj.is_hidden === 1 || proj.creator_username !== creatorRow.username) {
          res.status(404).json({ error: 'Referenced project not found for this creator.' });
          return;
        }
        if (proj.organisation_id) {
          resolvedOrganisationId = proj.organisation_id;
        }
      }

      if (resolvedOrganisationId) {
        const orgRow = db.raw
          .prepare('SELECT id, is_verified FROM organisations WHERE id = ?')
          .get(resolvedOrganisationId) as { id: string; is_verified: number } | undefined;
        if (!orgRow || orgRow.is_verified === 0) {
          res.status(404).json({ error: 'Verified organisation not found.' });
          return;
        }
      }

      const currCfg = getCurrencyConfig(db, currency);
      if (!currCfg && !isValidCurrency(currency)) {
        res.status(400).json({ error: `Unsupported currency '${currency}'.` });
        return;
      }
      if (currCfg && !currCfg.isEnabled) {
        res.status(400).json({ error: `Currency '${currency}' is currently disabled by platform policy.` });
        return;
      }

      // Check idempotency key BEFORE creating new intent
      const existing = db.raw
        .prepare('SELECT * FROM payment_intents WHERE idempotency_key = ?')
        .get(idempotencyKey) as unknown as DbIntentRow | undefined;

      if (existing) {
        if (
          existing.creator_username !== creatorRow.username ||
          existing.currency !== currency ||
          existing.gross_amount_minor !== grossAmountMinor ||
          existing.provider !== provider
        ) {
          res.status(409).json({
            error: 'Idempotency-Key was already used with different payment parameters.',
          });
          return;
        }
        res.status(200).json({
          intent: mapIntentRow(existing),
          idempotentReplay: true,
        });
        return;
      }

      const config = getPlatformFinancialConfig(db);
      const adapter = getProviderAdapter(provider);
      const capability = adapter.getCapability(config);

      if (provider !== 'simulated_test' && !capability.liveEnabled) {
        res.status(403).json({
          error: `Live payment processing for '${provider}' is disabled until provider credentials, approval, compliance checks, and integration tests are complete. Use the simulated test payment adapter for testing.`,
          readinessChecks: capability.readinessChecks,
        });
        return;
      }

      // Calculate breakdown WITHOUT silent conversion — currency stays strictly original currency
      const breakdown = calculateFeeBreakdown({
        currency: currency as CurrencyCode,
        grossAmountMinor,
        provider,
        config,
        db,
        referenceCurrency: displayCurrency,
      });

      const complianceCheck = evaluatePaymentCompliance(db, {
        supporterUserId: authUser?.id || null,
        supporterCountry,
        supporterName: rawSupporterName || authUser?.fullName || null,
        creatorUsername: creatorRow.username,
        organisationId: resolvedOrganisationId,
        currency,
        grossAmountMinor: breakdown.grossAmountMinor,
        unitsPerUsd: currCfg?.unitsPerUsd ?? 1,
        minorUnitsPerMajor: currCfg?.minorUnitsPerMajor ?? 100,
        isLive: capability.mode === 'LIVE',
      });
      if (!complianceCheck.allowed) {
        logSecurityEvent(db, {
          userId: authUser?.id || null,
          eventType: 'payment_compliance_blocked',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: complianceCheck.reason || 'Payment blocked by compliance policy.',
        });
        res.status(complianceCheck.statusCode).json({
          error: complianceCheck.reason || 'Payment blocked by compliance controls.',
          alertsTriggered: complianceCheck.alertsTriggered,
        });
        return;
      }

      const now = new Date().toISOString();
      const intentId = `pi-${crypto.randomUUID()}`;
      const transactionRef = `TS-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const providerReference =
        provider === 'simulated_test'
          ? `SIM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
          : `${provider.toUpperCase()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const environment: 'TEST' | 'LIVE' = capability.mode;
      const isTest = environment === 'TEST' ? 1 : 0;

      const receiptAccessToken = generateOpaqueToken(24);
      const receiptAccessHash = hashToken(receiptAccessToken);

      let mandateId: string | null = null;
      if (frequency === 'monthly' && authUser) {
        mandateId = `mnd-${crypto.randomUUID()}`;
        const nextBilling = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        db.raw
          .prepare(
            `INSERT INTO recurring_mandates
             (id, supporter_user_id, creator_username, project_slug, provider, currency, gross_amount_minor, frequency, is_anonymous, note, status, is_test, next_billing_at, last_billed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'monthly', ?, ?, 'active', ?, ?, NULL, ?, ?)`
          )
          .run(
            mandateId,
            authUser.id,
            creatorRow.username,
            projectSlug,
            provider,
            currency,
            breakdown.grossAmountMinor,
            isAnonymous ? 1 : 0,
            note,
            isTest,
            nextBilling,
            now,
            now
          );
      }

      const convPreview = breakdown.conversionPreview;
      db.raw
        .prepare(
          `INSERT INTO payment_intents
           (id, transaction_ref, idempotency_key, provider, provider_reference, environment, is_test, creator_username, organisation_id, project_slug, supporter_user_id, supporter_display_name, is_anonymous, note, frequency, mandate_id, currency, gross_amount_minor, provider_fee_minor, platform_commission_minor, tax_minor, creator_net_minor, display_currency, conversion_rate_applied, conversion_fee_minor, supporter_country, status, failure_reason, verified_with_provider, receipt_access_hash, created_at, updated_at, settled_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requires_payment', NULL, 0, ?, ?, ?, NULL)`
        )
        .run(
          intentId,
          transactionRef,
          idempotencyKey,
          provider,
          providerReference,
          environment,
          isTest,
          creatorRow.username,
          resolvedOrganisationId,
          projectSlug,
          authUser?.id || null,
          supporterDisplayName,
          isAnonymous ? 1 : 0,
          note,
          frequency,
          mandateId,
          currency,
          breakdown.grossAmountMinor,
          breakdown.providerFeeMinor,
          breakdown.platformCommissionMinor,
          breakdown.taxMinor,
          breakdown.creatorNetMinor,
          convPreview ? convPreview.referenceCurrency : displayCurrency,
          convPreview ? convPreview.conversionRate : 1,
          convPreview ? convPreview.conversionFeeMinor : 0,
          supporterCountry,
          receiptAccessHash,
          now,
          now
        );

      await adapter.initiatePayment({
        db,
        intentId,
        providerReference,
        currency: currency as CurrencyCode,
        grossAmountMinor: breakdown.grossAmountMinor,
        providerFeeMinor: breakdown.providerFeeMinor,
        country: supporterCountry || undefined,
        config,
      });

      const created = db.raw
        .prepare('SELECT * FROM payment_intents WHERE id = ?')
        .get(intentId) as unknown as DbIntentRow;

      res.status(201).json({
        intent: mapIntentRow(created, receiptAccessToken),
        breakdown,
      });
    } catch (err) {
      if (err instanceof ProviderAdapterError || err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({
          error: err.message,
          ...(err instanceof ProviderAdapterError ? { code: err.code, provider: err.provider } : {}),
        });
        return;
      }
      console.error('Create payment intent error:', err);
      res.status(500).json({ error: 'Unable to create payment intent.' });
    }
  });

  // Simulated Test Gateway execution: triggers provider state + signed HMAC webhook + provider verify + ledger settlement
  app.post('/api/payments/test-simulate/:intentId', async (req: Request, res: Response) => {
    try {
      const intentId = String(req.params.intentId || '').trim();
      const body = req.body as Record<string, unknown>;
      const outcome = body.outcome === 'fail' ? 'fail' : 'succeed';
      const failureReason =
        typeof body.failureReason === 'string' && body.failureReason.trim()
          ? body.failureReason.trim().slice(0, 200)
          : 'Simulated card declined by test issuer.';

      const intentRow = db.raw
        .prepare('SELECT * FROM payment_intents WHERE id = ?')
        .get(intentId) as unknown as DbIntentRow | undefined;

      if (!intentRow) {
        res.status(404).json({ error: 'Payment intent not found.' });
        return;
      }
      if (intentRow.provider !== 'simulated_test' || intentRow.environment !== 'TEST') {
        res.status(403).json({
          error: 'Simulated execution is strictly restricted to TEST payment intents.',
        });
        return;
      }
      if (intentRow.status === 'succeeded' || intentRow.status === 'refunded' || intentRow.status === 'disputed') {
        const existingReceipt = db.raw
          .prepare('SELECT * FROM tip_receipts WHERE intent_id = ?')
          .get(intentRow.id) as any;
        res.json({
          intent: mapIntentRow(intentRow),
          receipt: existingReceipt ? mapReceiptRow(existingReceipt) : null,
          alreadyProcessed: true,
        });
        return;
      }

      ensureProviderSimulationTable(db);
      const now = new Date().toISOString();
      db.raw
        .prepare(
          `UPDATE simulated_provider_transactions
           SET status = ?, failure_reason = ?, updated_at = ?
           WHERE provider_reference = ?`
        )
        .run(
          outcome === 'succeed' ? 'succeeded' : 'failed',
          outcome === 'fail' ? failureReason : null,
          now,
          intentRow.provider_reference
        );

      const adapter = getProviderAdapter('simulated_test');
      const webhookPayloadObj = {
        eventId: `evt-sim-${crypto.randomUUID()}`,
        eventType: outcome === 'succeed' ? 'payment.succeeded' : 'payment.failed',
        providerReference: intentRow.provider_reference,
        isTest: true,
        ...(outcome === 'fail' ? { failureReason } : {}),
      };
      const rawBody = JSON.stringify(webhookPayloadObj);
      const signature = adapter.signWebhookPayload(rawBody);

      const webhookResult = await processSignedPaymentWebhook({
        db,
        provider: 'simulated_test',
        rawBody,
        headers: { 'x-tipstars-signature': signature },
        payload: webhookPayloadObj,
      });

      res.status(webhookResult.statusCode).json({
        ...webhookResult,
        isTest: true,
      });
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Test simulation error:', err);
      res.status(500).json({ error: 'Test payment simulation failed.' });
    }
  });

  // Cryptographically signed webhook endpoint (Paystack, Flutterwave, International, Simulated Test)
  app.post('/api/webhooks/payments/:provider', async (req: Request, res: Response) => {
    try {
      const providerParam = String(req.params.provider || '').trim().toLowerCase();
      if (!isValidProvider(providerParam)) {
        res.status(400).json({ error: 'Unknown payment provider.' });
        return;
      }
      const rawBody =
        (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});
      const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      const result = await processSignedPaymentWebhook({
        db,
        provider: providerParam,
        rawBody,
        headers: req.headers,
        payload,
      });

      if (!result.accepted && result.processingStatus === 'signature_rejected') {
        logSecurityEvent(db, {
          userId: null,
          eventType: 'webhook_signature_rejected',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `Invalid webhook signature for provider ${providerParam}`,
        });
      }

      res.status(result.statusCode).json(result);
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Webhook processing error:', err);
      res.status(500).json({ error: 'Webhook processing error.' });
    }
  });

  // Authorised Receipt Access (supporter session, creator session, admin, or intent access token)
  app.get('/api/tips/receipts/:reference', (req: Request, res: Response) => {
    const reference = String(req.params.reference || '').trim().toUpperCase();
    const receiptRow = db.raw
      .prepare('SELECT * FROM tip_receipts WHERE transaction_ref = ? OR receipt_number = ?')
      .get(reference, reference) as any;

    if (!receiptRow) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }

    const intentRow = db.raw
      .prepare('SELECT * FROM payment_intents WHERE id = ?')
      .get(receiptRow.intent_id) as unknown as DbIntentRow | undefined;

    const authUser = resolveOptionalAuthUser(req);
    const accessToken = typeof req.query.access === 'string' ? req.query.access.trim() : '';

    let authorized = false;
    if (accessToken && intentRow) {
      const providedHash = hashToken(accessToken);
      const a = Buffer.from(providedHash);
      const b = Buffer.from(intentRow.receipt_access_hash);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        authorized = true;
      }
    }
    if (authUser) {
      if (intentRow?.supporter_user_id && intentRow.supporter_user_id === authUser.id) {
        authorized = true;
      }
      if (receiptRow.creator_username === authUser.username) {
        authorized = true;
      }
      if (
        authUser.accountType === 'administrator' &&
        (authUser.adminPermissions.includes('creators:financials') ||
          authUser.adminPermissions.includes('compliance:manage'))
      ) {
        authorized = true;
      }
    }

    if (!authorized) {
      res.status(403).json({ error: 'You are not authorised to view this receipt.' });
      return;
    }

    res.json({ receipt: mapReceiptRow(receiptRow) });
  });

  // Supporter Tip History & Recurring Mandates
  app.get('/api/tips/my-history', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const intents = (
      db.raw
        .prepare('SELECT * FROM payment_intents WHERE supporter_user_id = ? ORDER BY created_at DESC LIMIT 50')
        .all(user.id) as unknown as DbIntentRow[]
    ).map((r) => mapIntentRow(r));

    const receipts = (
      db.raw
        .prepare(
          `SELECT r.* FROM tip_receipts r
           JOIN payment_intents p ON p.id = r.intent_id
           WHERE p.supporter_user_id = ?
           ORDER BY r.issued_at DESC LIMIT 50`
        )
        .all(user.id) as any[]
    ).map(mapReceiptRow);

    res.json({ intents, receipts });
  });

  app.get('/api/tips/subscriptions', requireAuth, (req: AuthedRequest, res: Response) => {
    const rows = db.raw
      .prepare('SELECT * FROM recurring_mandates WHERE supporter_user_id = ? ORDER BY created_at DESC')
      .all(req.authUser!.id) as any[];
    res.json({ subscriptions: rows.map(mapMandateRow) });
  });

  app.patch('/api/tips/subscriptions/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const row = db.raw.prepare('SELECT * FROM recurring_mandates WHERE id = ?').get(id) as any;
    if (!row) {
      res.status(404).json({ error: 'Recurring support mandate not found.' });
      return;
    }
    if (row.supporter_user_id !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the mandate owner can modify this subscription.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const nextStatus = body.status;
    if (nextStatus !== 'active' && nextStatus !== 'paused' && nextStatus !== 'cancelled') {
      res.status(400).json({ error: 'Status must be active, paused, or cancelled.' });
      return;
    }
    const now = new Date().toISOString();
    db.raw
      .prepare('UPDATE recurring_mandates SET status = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, now, id);
    const updated = db.raw.prepare('SELECT * FROM recurring_mandates WHERE id = ?').get(id) as any;
    res.json({ subscription: mapMandateRow(updated) });
  });

  app.post('/api/tips/subscriptions/:id/renew-test', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const row = db.raw.prepare('SELECT * FROM recurring_mandates WHERE id = ?').get(id) as any;
      if (!row) {
        res.status(404).json({ error: 'Recurring support mandate not found.' });
        return;
      }
      if (row.supporter_user_id !== req.authUser!.id) {
        res.status(403).json({ error: 'Only the mandate owner can renew this test subscription.' });
        return;
      }
      if (row.status !== 'active') {
        res.status(400).json({ error: 'Only active recurring mandates can be renewed.' });
        return;
      }
      if (row.is_test !== 1 || row.provider !== 'simulated_test') {
        res.status(403).json({ error: 'Manual test renewal is restricted to TEST recurring mandates.' });
        return;
      }

      const config = getPlatformFinancialConfig(db);
      const breakdown = calculateFeeBreakdown({
        currency: row.currency as CurrencyCode,
        grossAmountMinor: row.gross_amount_minor,
        provider: 'simulated_test',
        config,
      });
      const now = new Date().toISOString();
      const intentId = `pi-${crypto.randomUUID()}`;
      const transactionRef = `TS-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const providerReference = `SIM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const receiptAccessToken = generateOpaqueToken(24);

      db.raw
        .prepare(
          `INSERT INTO payment_intents
           (id, transaction_ref, idempotency_key, provider, provider_reference, environment, is_test, creator_username, project_slug, supporter_user_id, supporter_display_name, is_anonymous, note, frequency, mandate_id, currency, gross_amount_minor, provider_fee_minor, platform_commission_minor, tax_minor, creator_net_minor, status, failure_reason, verified_with_provider, receipt_access_hash, created_at, updated_at, settled_at)
           VALUES (?, ?, ?, 'simulated_test', ?, 'TEST', 1, ?, ?, ?, ?, ?, ?, 'monthly', ?, ?, ?, ?, ?, ?, ?, 'requires_payment', NULL, 0, ?, ?, ?, NULL)`
        )
        .run(
          intentId,
          transactionRef,
          `mandate-renew-${crypto.randomUUID()}`,
          providerReference,
          row.creator_username,
          row.project_slug,
          req.authUser!.id,
          row.is_anonymous === 1 ? 'Anonymous Supporter' : req.authUser!.fullName,
          row.is_anonymous,
          row.note || 'Monthly recurring support (TEST renewal)',
          row.id,
          row.currency,
          breakdown.grossAmountMinor,
          breakdown.providerFeeMinor,
          breakdown.platformCommissionMinor,
          breakdown.taxMinor,
          breakdown.creatorNetMinor,
          hashToken(receiptAccessToken),
          now,
          now
        );

      const adapter = getProviderAdapter('simulated_test');
      adapter.createIntentRecord({
        db,
        intentId,
        providerReference,
        currency: row.currency as CurrencyCode,
        grossAmountMinor: breakdown.grossAmountMinor,
        providerFeeMinor: breakdown.providerFeeMinor,
      });

      ensureProviderSimulationTable(db);
      db.raw
        .prepare(
          "UPDATE simulated_provider_transactions SET status = 'succeeded', updated_at = ? WHERE provider_reference = ?"
        )
        .run(now, providerReference);

      const payloadObj = {
        eventId: `evt-sim-renew-${crypto.randomUUID()}`,
        eventType: 'payment.succeeded',
        providerReference,
        isTest: true,
      };
      const rawBody = JSON.stringify(payloadObj);
      const result = await processSignedPaymentWebhook({
        db,
        provider: 'simulated_test',
        rawBody,
        headers: { 'x-tipstars-signature': adapter.signWebhookPayload(rawBody) },
        payload: payloadObj,
      });

      res.status(201).json(result);
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to renew recurring test mandate.' });
    }
  });

  // Creator Notifications
  app.get('/api/creators/me/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    if (user.accountType !== 'creator' && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Only Creator accounts receive creator tip notifications.' });
      return;
    }
    const rows = db.raw
      .prepare('SELECT * FROM creator_notifications WHERE creator_username = ? ORDER BY created_at DESC LIMIT 40')
      .all(user.username) as any[];
    const notifications = rows.map(mapNotificationRow);
    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    });
  });

  app.patch('/api/creators/me/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const id = String(req.params.id || '').trim();
    const row = db.raw.prepare('SELECT * FROM creator_notifications WHERE id = ?').get(id) as any;
    if (!row) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    if (row.creator_username !== user.username && user.accountType !== 'administrator') {
      res.status(403).json({ error: 'Cannot update another creator notification.' });
      return;
    }
    db.raw.prepare('UPDATE creator_notifications SET is_read = 1 WHERE id = ?').run(id);
    const updated = db.raw.prepare('SELECT * FROM creator_notifications WHERE id = ?').get(id) as any;
    res.json({ notification: mapNotificationRow(updated) });
  });

  // Admin Financial Management, Commission Config, Reconciliation, Refunds & Disputes
  app.get(
    '/api/admin/financials/overview',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (_req: AuthedRequest, res: Response) => {
      const config = getPlatformFinancialConfig(db);
      const providers = listProviderCapabilities(db);
      const recentIntents = (
        db.raw.prepare('SELECT * FROM payment_intents ORDER BY created_at DESC LIMIT 50').all() as unknown as DbIntentRow[]
      ).map((r) => mapIntentRow(r));
      const disputes = (
        db.raw.prepare('SELECT * FROM disputes ORDER BY created_at DESC LIMIT 50').all() as any[]
      ).map(mapDisputeRow);
      const providerEventLogs = (
        db.raw.prepare('SELECT * FROM provider_event_logs ORDER BY created_at DESC LIMIT 50').all() as any[]
      ).map(mapProviderEventRow);
      const ledgerTransactions = fetchLedgerTransactionsWithEntries(db, { limit: 40 });

      const revenueRows = db.raw
        .prepare(
          `SELECT currency,
            COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_minor ELSE -amount_minor END), 0) AS commission_minor
           FROM ledger_entries
           WHERE account_code = 'REVENUE:PLATFORM_COMMISSION'
           GROUP BY currency`
        )
        .all() as Array<{ currency: CurrencyCode; commission_minor: number }>;

      res.json({
        config,
        providers,
        recentIntents,
        disputes,
        providerEventLogs,
        ledgerTransactions,
        platformRevenueByCurrency: revenueRows.map((r) => ({
          currency: r.currency,
          commissionMinor: r.commission_minor,
        })),
      });
    }
  );

  app.patch(
    '/api/admin/financials/config',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      const body = req.body as Record<string, unknown>;
      const existing = getPlatformFinancialConfig(db);

      const commissionBps =
        typeof body.commissionBps === 'number' && Number.isInteger(body.commissionBps)
          ? body.commissionBps
          : existing.commissionBps;
      const taxBps =
        typeof body.taxBps === 'number' && Number.isInteger(body.taxBps)
          ? body.taxBps
          : existing.taxBps;

      if (commissionBps < 0 || commissionBps > 3000) {
        res.status(400).json({ error: 'Platform commission must be between 0 and 3000 bps (0% - 30%).' });
        return;
      }
      if (taxBps < 0 || taxBps > 2500) {
        res.status(400).json({ error: 'Tax rate must be between 0 and 2500 bps (0% - 25%).' });
        return;
      }

      const holdNewTipsPending =
        typeof body.holdNewTipsPending === 'boolean'
          ? body.holdNewTipsPending
          : existing.holdNewTipsPending;
      const liveProcessingApproved =
        typeof body.liveProcessingApproved === 'boolean'
          ? body.liveProcessingApproved
          : existing.liveProcessingApproved;
      const complianceVerified =
        typeof body.complianceVerified === 'boolean'
          ? body.complianceVerified
          : existing.complianceVerified;
      const requireAdminPayoutApproval =
        typeof body.requireAdminPayoutApproval === 'boolean'
          ? body.requireAdminPayoutApproval
          : existing.requireAdminPayoutApproval;
      const payoutAutoApproveMaxMinor =
        typeof body.payoutAutoApproveMaxMinor === 'number' &&
        Number.isInteger(body.payoutAutoApproveMaxMinor) &&
        body.payoutAutoApproveMaxMinor >= 0
          ? body.payoutAutoApproveMaxMinor
          : existing.payoutAutoApproveMaxMinor;
      const now = new Date().toISOString();

      db.raw
        .prepare(
          `UPDATE platform_financial_config
           SET commission_bps = ?, tax_bps = ?, hold_new_tips_pending = ?, live_processing_approved = ?, compliance_verified = ?, require_admin_payout_approval = ?, payout_auto_approve_max_minor = ?, updated_at = ?
           WHERE id = 'default'`
        )
        .run(
          commissionBps,
          taxBps,
          holdNewTipsPending ? 1 : 0,
          liveProcessingApproved ? 1 : 0,
          complianceVerified ? 1 : 0,
          requireAdminPayoutApproval ? 1 : 0,
          payoutAutoApproveMaxMinor,
          now
        );

      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'financial_config_updated',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Commission=${commissionBps}bps Tax=${taxBps}bps HoldPending=${holdNewTipsPending} AdminPayoutApproval=${requireAdminPayoutApproval}`,
      });

      res.json({ config: getPlatformFinancialConfig(db) });
    }
  );

  app.get(
    '/api/admin/financials/reconciliation',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (_req: AuthedRequest, res: Response) => {
      res.json({ reconciliation: runLedgerReconciliation(db) });
    }
  );

  app.post(
    '/api/admin/financials/refunds',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const intentId = typeof body.intentId === 'string' ? body.intentId.trim() : '';
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 240)
            : 'Supporter refund requested';
        if (!intentId) {
          res.status(400).json({ error: 'intentId is required.' });
          return;
        }
        const result = postTipRefund(db, { intentId, reason });
        logSecurityEvent(db, {
          userId: req.authUser!.id,
          eventType: 'tip_refund_posted',
          outcome: 'success',
          ipAddress: getClientIp(req),
          detail: `Refunded ${result.intent.transactionRef} (reversal tx ${result.reversalTransactionId})`,
        });
        res.status(201).json(result);
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to process refund reversal.' });
      }
    }
  );

  app.post(
    '/api/admin/financials/disputes',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const intentId = typeof body.intentId === 'string' ? body.intentId.trim() : '';
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 300)
            : 'Chargeback / payment dispute opened';
        if (!intentId) {
          res.status(400).json({ error: 'intentId is required.' });
          return;
        }
        const dispute = openTipDispute(db, { intentId, reason });
        logSecurityEvent(db, {
          userId: req.authUser!.id,
          eventType: 'tip_dispute_opened',
          outcome: 'success',
          ipAddress: getClientIp(req),
          detail: `Opened dispute ${dispute.id} on ${dispute.transactionRef}`,
        });
        res.status(201).json({ dispute });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to open dispute.' });
      }
    }
  );

  app.patch(
    '/api/admin/financials/disputes/:id',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const disputeId = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const outcome = body.outcome;
        if (outcome !== 'won' && outcome !== 'lost') {
          res.status(400).json({ error: "outcome must be 'won' or 'lost'." });
          return;
        }
        const resolutionNotes =
          typeof body.resolutionNotes === 'string' ? body.resolutionNotes.trim() : undefined;
        const dispute = resolveTipDispute(db, { disputeId, outcome, resolutionNotes });
        logSecurityEvent(db, {
          userId: req.authUser!.id,
          eventType: 'tip_dispute_resolved',
          outcome: 'success',
          ipAddress: getClientIp(req),
          detail: `Resolved dispute ${dispute.id} as ${outcome}`,
        });
        res.json({ dispute });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to resolve dispute.' });
      }
    }
  );

  app.post(
    '/api/admin/financials/clear-pending',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const creatorUsername = normalizeUsername(
          typeof body.creatorUsername === 'string' ? body.creatorUsername : ''
        );
        const organisationId =
          typeof body.organisationId === 'string' && body.organisationId.trim()
            ? body.organisationId.trim()
            : undefined;
        const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
        const amountMinor = body.amountMinor !== undefined ? Number(body.amountMinor) : undefined;
        if ((!creatorUsername && !organisationId) || !isValidCurrency(currency)) {
          res.status(400).json({ error: 'Valid creatorUsername or organisationId and currency are required.' });
          return;
        }
        const balance = clearCreatorPendingBalance(db, {
          creatorUsername: creatorUsername || '',
          organisationId,
          currency,
          amountMinor,
        });
        res.json({ balance });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to clear pending balance.' });
      }
    }
  );

  app.post(
    '/api/admin/financials/withdrawals',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const creatorUsername = normalizeUsername(
          typeof body.creatorUsername === 'string' ? body.creatorUsername : ''
        );
        const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
        const amountMinor = Number(body.amountMinor);
        const referenceNote =
          typeof body.referenceNote === 'string' ? body.referenceNote.trim().slice(0, 120) : undefined;
        if (!creatorUsername || !isValidCurrency(currency)) {
          res.status(400).json({ error: 'Valid creatorUsername and currency are required.' });
          return;
        }
        const balance = recordCreatorWithdrawal(db, {
          creatorUsername,
          currency,
          amountMinor,
          referenceNote,
        });
        res.status(201).json({ balance });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to record withdrawal.' });
      }
    }
  );

  // ==========================================================================
  // PHASE 5: USER DASHBOARDS (SUPPORTER, CREATOR, ORGANISATION) & WITHDRAWALS
  // ==========================================================================

  const resolvePayoutWorkspaceAccess = (
    user: AuthenticatedUser,
    ownerType: PayoutOwnerType,
    ownerId: string,
    requireMutation: boolean
  ): { allowed: boolean; error?: string } => {
    if (ownerType === 'creator') {
      if (user.accountType === 'creator' && user.username === ownerId) {
        return { allowed: true };
      }
      if (!requireMutation && user.accountType === 'administrator' && user.adminPermissions.includes('creators:financials')) {
        return { allowed: true };
      }
      return {
        allowed: false,
        error: 'Only the Creator account owner can manage creator payout accounts and withdrawals.',
      };
    }

    if (ownerType === 'organisation') {
      const membership = db.raw
        .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
        .get(ownerId, user.id) as { member_role: 'owner' | 'manager' | 'member' } | undefined;

      if (!membership) {
        if (!requireMutation && user.accountType === 'administrator' && user.adminPermissions.includes('organisations:read')) {
          return { allowed: true };
        }
        return { allowed: false, error: 'You are not an authorised member of this organisation.' };
      }
      if (requireMutation && membership.member_role !== 'owner' && membership.member_role !== 'manager') {
        return {
          allowed: false,
          error: 'Only organisation owners or managers can manage payout accounts or submit withdrawals.',
        };
      }
      return { allowed: true };
    }

    return { allowed: false, error: 'Invalid payout workspace type.' };
  };

  // Saved Creators (Supporter Bookmarking)
  app.get('/api/supporters/saved-creators/:username/status', requireAuth, (req: AuthedRequest, res: Response) => {
    const username = normalizeUsername(String(req.params.username || ''));
    const row = db.raw
      .prepare('SELECT created_at FROM saved_creators WHERE user_id = ? AND creator_username = ?')
      .get(req.authUser!.id, username) as { created_at: string } | undefined;
    res.json({ saved: Boolean(row), savedAt: row?.created_at || null });
  });

  app.post('/api/supporters/saved-creators/:username', requireAuth, (req: AuthedRequest, res: Response) => {
    const username = normalizeUsername(String(req.params.username || ''));
    const creatorRow = db.raw
      .prepare('SELECT username, is_hidden FROM creators WHERE username = ?')
      .get(username) as { username: string; is_hidden: number } | undefined;
    if (!creatorRow || creatorRow.is_hidden === 1) {
      res.status(404).json({ error: 'Creator profile not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.raw
      .prepare('INSERT OR IGNORE INTO saved_creators (user_id, creator_username, created_at) VALUES (?, ?, ?)')
      .run(req.authUser!.id, creatorRow.username, now);
    res.status(201).json({ saved: true, creatorUsername: creatorRow.username, savedAt: now });
  });

  app.delete('/api/supporters/saved-creators/:username', requireAuth, (req: AuthedRequest, res: Response) => {
    const username = normalizeUsername(String(req.params.username || ''));
    db.raw
      .prepare('DELETE FROM saved_creators WHERE user_id = ? AND creator_username = ?')
      .run(req.authUser!.id, username);
    res.json({ saved: false, creatorUsername: username });
  });

  // User Notifications (Supporter & Workspace General)
  app.patch('/api/notifications/me/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    const row = db.raw.prepare('SELECT * FROM user_notifications WHERE id = ?').get(id) as any;
    if (!row) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    if (row.user_id !== req.authUser!.id) {
      res.status(403).json({ error: 'Cannot modify another user notification.' });
      return;
    }
    db.raw.prepare('UPDATE user_notifications SET is_read = 1 WHERE id = ?').run(id);
    res.json({ id, isRead: true });
  });

  // Supporter Dashboard
  app.get('/api/dashboard/supporter', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;

    const intentRows = db.raw
      .prepare('SELECT * FROM payment_intents WHERE supporter_user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(user.id) as unknown as DbIntentRow[];
    const myTips = intentRows.map((r) => mapIntentRow(r));

    const receiptRows = db.raw
      .prepare(
        `SELECT r.* FROM tip_receipts r
         JOIN payment_intents p ON p.id = r.intent_id
         WHERE p.supporter_user_id = ?
         ORDER BY r.issued_at DESC LIMIT 100`
      )
      .all(user.id) as any[];
    const receipts = receiptRows.map(mapReceiptRow);

    const mandateRows = db.raw
      .prepare('SELECT * FROM recurring_mandates WHERE supporter_user_id = ? ORDER BY created_at DESC')
      .all(user.id) as any[];
    const recurringSupport = mandateRows.map(mapMandateRow);

    const savedRows = db.raw
      .prepare(
        `SELECT s.created_at AS saved_at, c.*
         FROM saved_creators s
         JOIN creators c ON c.username = s.creator_username
         WHERE s.user_id = ? AND c.is_hidden = 0
         ORDER BY s.created_at DESC`
      )
      .all(user.id) as unknown as Array<DbCreatorRow & { saved_at: string }>;
    const savedCreators = savedRows.map((r) => ({
      savedAt: r.saved_at,
      creator: mapCreatorRow(r),
    }));

    const notifRows = db.raw
      .prepare('SELECT * FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(user.id) as any[];
    const notifications: UserNotificationRecord[] = notifRows.map((n) => ({
      id: n.id,
      userId: n.user_id,
      type: n.type,
      title: n.title,
      message: n.message,
      reference: n.reference,
      isTest: n.is_test === 1,
      isRead: n.is_read === 1,
      createdAt: n.created_at,
    }));

    const totalsMap = new Map<CurrencyCode, number>();
    const supportedMap = new Map<
      string,
      { tipCount: number; totals: Map<CurrencyCode, number>; lastSupportedAt: string }
    >();

    for (const tip of myTips) {
      if (tip.status === 'succeeded' || tip.status === 'disputed') {
        totalsMap.set(tip.currency, (totalsMap.get(tip.currency) || 0) + tip.grossAmountMinor);
        const existing = supportedMap.get(tip.creatorUsername) || {
          tipCount: 0,
          totals: new Map<CurrencyCode, number>(),
          lastSupportedAt: tip.settledAt || tip.createdAt,
        };
        existing.tipCount += 1;
        existing.totals.set(tip.currency, (existing.totals.get(tip.currency) || 0) + tip.grossAmountMinor);
        const tipDate = tip.settledAt || tip.createdAt;
        if (tipDate > existing.lastSupportedAt) {
          existing.lastSupportedAt = tipDate;
        }
        supportedMap.set(tip.creatorUsername, existing);
      }
    }

    const supportedCreators: SupportedCreatorSummary[] = [];
    for (const [creatorUsername, agg] of supportedMap.entries()) {
      const cRow = db.raw
        .prepare('SELECT * FROM creators WHERE username = ?')
        .get(creatorUsername) as unknown as DbCreatorRow | undefined;
      if (cRow) {
        supportedCreators.push({
          creator: mapCreatorRow(cRow),
          tipCount: agg.tipCount,
          totalsByCurrency: Array.from(agg.totals.entries()).map(([currency, grossMinor]) => ({
            currency,
            grossMinor,
          })),
          lastSupportedAt: agg.lastSupportedAt,
        });
      }
    }
    supportedCreators.sort((a, b) => b.lastSupportedAt.localeCompare(a.lastSupportedAt));

    const payload: SupporterDashboardData = {
      overview: {
        totalTipsSent: myTips.filter((t) => t.status === 'succeeded' || t.status === 'disputed').length,
        uniqueCreatorsSupported: supportedCreators.length,
        savedCreatorsCount: savedCreators.length,
        activeRecurringCount: recurringSupport.filter((r) => r.status === 'active').length,
        totalsByCurrency: Array.from(totalsMap.entries()).map(([currency, grossMinor]) => ({
          currency,
          grossMinor,
        })),
      },
      myTips,
      supportedCreators,
      savedCreators,
      recurringSupport,
      receipts,
      notifications,
      unreadNotificationCount: notifications.filter((n) => !n.isRead).length,
    };

    res.json(payload);
  });

  // Creator Dashboard (strictly creator or financial admin)
  app.get('/api/dashboard/creator', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const isAdminAllowed =
      user.accountType === 'administrator' && user.adminPermissions.includes('creators:financials');
    if (user.accountType !== 'creator' && !isAdminAllowed) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'creator_dashboard_denied',
        outcome: 'blocked',
        ipAddress: getClientIp(req),
        detail: `Account type ${user.accountType} blocked from creator dashboard`,
      });
      res.status(403).json({ error: 'Creator dashboard is restricted to Creator accounts.' });
      return;
    }

    const targetUsername =
      isAdminAllowed && typeof req.query.creatorUsername === 'string'
        ? normalizeUsername(req.query.creatorUsername)
        : user.username;

    const creatorRow = db.raw
      .prepare('SELECT * FROM creators WHERE username = ?')
      .get(targetUsername) as unknown as DbCreatorRow | undefined;

    if (!creatorRow) {
      res.status(404).json({ error: 'Creator profile not found. Complete creator onboarding first.' });
      return;
    }

    const creator = mapCreatorRow(creatorRow);
    const balanceRows = db.raw
      .prepare('SELECT * FROM creator_balances WHERE creator_username = ? ORDER BY currency ASC')
      .all(creator.username) as any[];
    const balances = balanceRows.map(mapBalanceRow);

    const tipRows = db.raw
      .prepare(
        'SELECT * FROM payment_intents WHERE creator_username = ? AND organisation_id IS NULL ORDER BY created_at DESC LIMIT 150'
      )
      .all(creator.username) as unknown as DbIntentRow[];
    const tipHistory = tipRows.map((r) => mapIntentRow(r));

    const projectRows = db.raw
      .prepare('SELECT * FROM projects WHERE creator_username = ? ORDER BY created_at DESC')
      .all(creator.username) as unknown as DbProjectRow[];
    const projects = projectRows.map(mapProjectRow);

    const payoutAccountRows = db.raw
      .prepare("SELECT * FROM payout_accounts WHERE owner_type = 'creator' AND owner_id = ? ORDER BY is_default DESC, created_at DESC")
      .all(creator.username) as any[];
    const payoutAccounts = payoutAccountRows.map(mapPayoutAccountRow);

    const withdrawalRows = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.owner_type = 'creator' AND w.owner_id = ?
         ORDER BY w.created_at DESC LIMIT 80`
      )
      .all(creator.username) as any[];
    const withdrawals = withdrawalRows.map(mapWithdrawalRow);

    const notificationRows = db.raw
      .prepare('SELECT * FROM creator_notifications WHERE creator_username = ? ORDER BY created_at DESC LIMIT 50')
      .all(creator.username) as any[];
    const notifications = notificationRows.map(mapNotificationRow);

    const ledgerTransactions = fetchLedgerTransactionsWithEntries(db, {
      creatorUsername: creator.username,
      limit: 60,
    });

    const settledTips = tipHistory.filter((t) => t.status === 'succeeded' || t.status === 'disputed');
    const uniqueSupporters = new Set<string>();
    const earningsMap = new Map<
      CurrencyCode,
      { grossMinor: number; feesAndCommissionMinor: number; netMinor: number }
    >();
    const seriesMap = new Map<CurrencyCode, Map<string, DashboardTimeSeriesPoint>>();
    const projectAgg = new Map<string, { tipCount: number; currencies: Set<CurrencyCode> }>();

    for (const tip of settledTips) {
      uniqueSupporters.add(
        tip.supporterUserId || (tip.isAnonymous ? `anon:${tip.transactionRef}` : tip.supporterDisplayName)
      );
      const curAgg = earningsMap.get(tip.currency) || {
        grossMinor: 0,
        feesAndCommissionMinor: 0,
        netMinor: 0,
      };
      curAgg.grossMinor += tip.grossAmountMinor;
      curAgg.feesAndCommissionMinor +=
        tip.providerFeeMinor + tip.platformCommissionMinor + tip.taxMinor;
      curAgg.netMinor += tip.creatorNetMinor;
      earningsMap.set(tip.currency, curAgg);

      const dateKey = (tip.settledAt || tip.createdAt).slice(0, 10);
      const cSeries = seriesMap.get(tip.currency) || new Map<string, DashboardTimeSeriesPoint>();
      const pt = cSeries.get(dateKey) || {
        date: dateKey,
        label: dateKey.slice(5),
        grossMinor: 0,
        netMinor: 0,
        tipCount: 0,
      };
      pt.grossMinor += tip.grossAmountMinor;
      pt.netMinor += tip.creatorNetMinor;
      pt.tipCount += 1;
      cSeries.set(dateKey, pt);
      seriesMap.set(tip.currency, cSeries);

      if (tip.projectSlug) {
        const pEntry = projectAgg.get(tip.projectSlug) || {
          tipCount: 0,
          currencies: new Set<CurrencyCode>(),
        };
        pEntry.tipCount += 1;
        pEntry.currencies.add(tip.currency);
        projectAgg.set(tip.projectSlug, pEntry);
      }
    }

    const allCurrencies = new Set<CurrencyCode>([
      ...balances.map((b) => b.currency),
      ...Array.from(earningsMap.keys()),
    ]);

    const earningsByCurrency = Array.from(allCurrencies).map((currency) => {
      const bal = balances.find((b) => b.currency === currency);
      const earn = earningsMap.get(currency);
      return {
        currency,
        grossMinor: earn?.grossMinor ?? 0,
        feesAndCommissionMinor: earn?.feesAndCommissionMinor ?? 0,
        netMinor: earn?.netMinor ?? 0,
        availableMinor: bal?.availableMinor ?? 0,
        pendingMinor: bal?.pendingMinor ?? 0,
        reservedMinor: bal?.reservedMinor ?? 0,
        payoutHoldMinor: bal?.payoutHoldMinor ?? 0,
        withdrawnMinor: bal?.withdrawnMinor ?? 0,
      };
    });

    const seriesByCurrency = {} as Record<CurrencyCode, DashboardTimeSeriesPoint[]>;
    for (const [currency, pointsMap] of seriesMap.entries()) {
      seriesByCurrency[currency] = Array.from(pointsMap.values()).sort((a, b) =>
        a.date.localeCompare(b.date)
      );
    }

    const ownerUserRow = db.raw
      .prepare('SELECT email_verified, mfa_enabled, account_status FROM users WHERE username = ?')
      .get(creator.username) as
      | { email_verified: number; mfa_enabled: number; account_status: string }
      | undefined;

    const payload: CreatorDashboardData = {
      creator,
      overview: {
        totalTipsCount: settledTips.length,
        uniqueSupportersCount: uniqueSupporters.size,
        publishedProjectsCount: projects.filter((p) => p.status === 'published').length,
        archivedProjectsCount: projects.filter((p) => p.status === 'archived').length,
        verifiedPayoutAccountsCount: payoutAccounts.filter((a) => a.verificationStatus === 'verified').length,
      },
      balances,
      earningsByCurrency,
      supporterActivity: tipHistory.slice(0, 40).map((t) => ({
        id: t.id,
        transactionRef: t.transactionRef,
        supporterName: t.isAnonymous ? 'Anonymous Supporter' : t.supporterDisplayName,
        isAnonymous: t.isAnonymous,
        note: t.note,
        currency: t.currency,
        grossAmountMinor: t.grossAmountMinor,
        creatorNetMinor: t.creatorNetMinor,
        projectSlug: t.projectSlug,
        status: t.status,
        isTest: t.isTest,
        createdAt: t.settledAt || t.createdAt,
      })),
      tipHistory,
      projects,
      analytics: {
        seriesByCurrency,
        currencyMix: earningsByCurrency.map((e) => ({
          currency: e.currency,
          netMinor: e.netMinor,
          tipCount: settledTips.filter((t) => t.currency === e.currency).length,
        })),
        topProjects: Array.from(projectAgg.entries())
          .map(([projectSlug, v]) => ({
            projectSlug,
            tipCount: v.tipCount,
            currencies: Array.from(v.currencies),
          }))
          .sort((a, b) => b.tipCount - a.tipCount),
      },
      payoutAccounts,
      withdrawals,
      payoutProviders: listPayoutProviderCapabilities(db),
      minWithdrawalByCurrency: MIN_WITHDRAWAL_MINOR,
      accountVerification: {
        emailVerified: ownerUserRow?.email_verified === 1,
        mfaEnabled: ownerUserRow?.mfa_enabled === 1,
        hasPayoutAccount: payoutAccounts.length > 0,
        hasVerifiedPayoutAccount: payoutAccounts.some((a) => a.verificationStatus === 'verified'),
        profileComplete: Boolean(creator.bio && creator.displayName && creator.category),
        accountStatus: ownerUserRow?.account_status || 'active',
      },
      notifications,
      unreadNotificationCount: notifications.filter((n) => !n.isRead).length,
      ledgerTransactions,
    };

    res.json(payload);
  });

  // Organisation Dashboard & Statements (strictly isolated to authorised members or org admin)
  const buildOrganisationDashboardData = (
    orgId: string,
    currentMemberRole: OrganisationDashboardData['currentMemberRole']
  ): OrganisationDashboardData | null => {
    const org = db.raw
      .prepare('SELECT * FROM organisations WHERE id = ?')
      .get(orgId) as unknown as DbOrgRow | undefined;
    if (!org) return null;

    const members = db.raw
      .prepare(
        `SELECT u.id as userId, u.full_name as fullName, u.username, m.member_role as memberRole, m.added_at as addedAt
         FROM organisation_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.org_id = ?
         ORDER BY m.added_at ASC`
      )
      .all(orgId) as unknown as OrganisationMemberInfo[];

    const projects = (
      db.raw
        .prepare('SELECT * FROM projects WHERE organisation_id = ? ORDER BY created_at DESC')
        .all(orgId) as unknown as DbProjectRow[]
    ).map(mapProjectRow);

    const supportReceived = (
      db.raw
        .prepare('SELECT * FROM payment_intents WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 150')
        .all(orgId) as unknown as DbIntentRow[]
    ).map((r) => mapIntentRow(r));

    const balances = (
      db.raw
        .prepare('SELECT * FROM organisation_balances WHERE org_id = ? ORDER BY currency ASC')
        .all(orgId) as any[]
    ).map(mapBalanceRow);

    const ledgerTransactions = fetchLedgerTransactionsWithEntries(db, {
      organisationId: orgId,
      limit: 80,
    });

    const payoutAccounts = (
      db.raw
        .prepare("SELECT * FROM payout_accounts WHERE owner_type = 'organisation' AND owner_id = ? ORDER BY is_default DESC, created_at DESC")
        .all(orgId) as any[]
    ).map(mapPayoutAccountRow);

    const withdrawals = (
      db.raw
        .prepare(
          `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
           FROM withdrawal_requests w
           JOIN payout_accounts a ON a.id = w.payout_account_id
           WHERE w.owner_type = 'organisation' AND w.owner_id = ?
           ORDER BY w.created_at DESC LIMIT 80`
        )
        .all(orgId) as any[]
    ).map(mapWithdrawalRow);

    const settledTips = supportReceived.filter((t) => t.status === 'succeeded' || t.status === 'disputed');
    const currencySet = new Set<CurrencyCode>([
      ...balances.map((b) => b.currency),
      ...settledTips.map((t) => t.currency),
    ]);

    const totalsByCurrency = Array.from(currencySet).map((currency) => {
      const bal = balances.find((b) => b.currency === currency);
      const tips = settledTips.filter((t) => t.currency === currency);
      return {
        currency,
        grossMinor: tips.reduce((sum, t) => sum + t.grossAmountMinor, 0),
        netMinor: tips.reduce((sum, t) => sum + t.creatorNetMinor, 0),
        availableMinor: bal?.availableMinor ?? 0,
        pendingMinor: bal?.pendingMinor ?? 0,
        reservedMinor: bal?.reservedMinor ?? 0,
        payoutHoldMinor: bal?.payoutHoldMinor ?? 0,
        withdrawnMinor: bal?.withdrawnMinor ?? 0,
      };
    });

    const statementMap = new Map<string, OrganisationStatementLine>();
    for (const tip of settledTips) {
      const period = (tip.settledAt || tip.createdAt).slice(0, 7);
      const key = `${period}:${tip.currency}`;
      const line = statementMap.get(key) || {
        period,
        currency: tip.currency,
        tipCount: 0,
        grossMinor: 0,
        feesAndCommissionMinor: 0,
        netMinor: 0,
        withdrawnMinor: 0,
      };
      line.tipCount += 1;
      line.grossMinor += tip.grossAmountMinor;
      line.feesAndCommissionMinor +=
        tip.providerFeeMinor + tip.platformCommissionMinor + tip.taxMinor;
      line.netMinor += tip.creatorNetMinor;
      statementMap.set(key, line);
    }
    for (const w of withdrawals) {
      if (w.status === 'paid') {
        const period = (w.paidAt || w.createdAt).slice(0, 7);
        const key = `${period}:${w.currency}`;
        const line = statementMap.get(key) || {
          period,
          currency: w.currency,
          tipCount: 0,
          grossMinor: 0,
          feesAndCommissionMinor: 0,
          netMinor: 0,
          withdrawnMinor: 0,
        };
        line.withdrawnMinor += w.amountMinor;
        statementMap.set(key, line);
      }
    }

    const statements = Array.from(statementMap.values()).sort((a, b) =>
      b.period.localeCompare(a.period)
    );

    return {
      organisation: mapOrgRow({
        ...org,
        member_role: currentMemberRole === 'admin_observer' ? 'member' : currentMemberRole,
      }),
      currentMemberRole,
      overview: {
        teamMembersCount: members.length,
        projectsCount: projects.length,
        supportReceivedCount: settledTips.length,
        totalsByCurrency,
      },
      members,
      projects,
      supportReceived,
      balances,
      ledgerTransactions,
      statements,
      payoutAccounts,
      withdrawals,
      payoutProviders: listPayoutProviderCapabilities(db),
      minWithdrawalByCurrency: MIN_WITHDRAWAL_MINOR,
      permissionsMatrix: [
        {
          role: 'owner',
          manageProfile: true,
          manageTeam: true,
          publishProjects: true,
          viewFinancialsAndStatements: true,
          managePayoutAccountsAndWithdrawals: true,
        },
        {
          role: 'manager',
          manageProfile: true,
          manageTeam: false,
          publishProjects: true,
          viewFinancialsAndStatements: true,
          managePayoutAccountsAndWithdrawals: true,
        },
        {
          role: 'member',
          manageProfile: false,
          manageTeam: false,
          publishProjects: false,
          viewFinancialsAndStatements: true,
          managePayoutAccountsAndWithdrawals: false,
        },
      ],
    };
  };

  app.get('/api/dashboard/organisation/:orgId', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgId = String(req.params.orgId || '').trim();
    const user = req.authUser!;

    const membership = db.raw
      .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { member_role: 'owner' | 'manager' | 'member' } | undefined;

    const isAdminAllowed =
      user.accountType === 'administrator' && user.adminPermissions.includes('organisations:read');

    if (!membership && !isAdminAllowed) {
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'organisation_dashboard_denied',
        outcome: 'blocked',
        ipAddress: getClientIp(req),
        detail: `User blocked from organisation dashboard ${orgId}`,
      });
      res.status(403).json({ error: 'You are not authorised to access this organisation dashboard.' });
      return;
    }

    const data = buildOrganisationDashboardData(
      orgId,
      membership?.member_role || 'admin_observer'
    );
    if (!data) {
      res.status(404).json({ error: 'Organisation workspace not found.' });
      return;
    }
    res.json(data);
  });

  app.get('/api/dashboard/organisation/:orgId/statement', requireAuth, (req: AuthedRequest, res: Response) => {
    const orgId = String(req.params.orgId || '').trim();
    const user = req.authUser!;
    const membership = db.raw
      .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, user.id) as { member_role: 'owner' | 'manager' | 'member' } | undefined;
    const isAdminAllowed =
      user.accountType === 'administrator' && user.adminPermissions.includes('organisations:read');
    if (!membership && !isAdminAllowed) {
      res.status(403).json({ error: 'You are not authorised to export statements for this organisation.' });
      return;
    }

    const data = buildOrganisationDashboardData(
      orgId,
      membership?.member_role || 'admin_observer'
    );
    if (!data) {
      res.status(404).json({ error: 'Organisation workspace not found.' });
      return;
    }

    if (req.query.format === 'csv') {
      const escapeCsv = (value: unknown): string => {
        const str = value === null || value === undefined ? '' : String(value);
        const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
        return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
      };
      const header = 'Period,Currency,TipCount,GrossMinor,FeesAndCommissionMinor,NetMinor,WithdrawnMinor';
      const rows = data.statements.map((s) =>
        [
          escapeCsv(s.period),
          escapeCsv(s.currency),
          escapeCsv(s.tipCount),
          escapeCsv(s.grossMinor),
          escapeCsv(s.feesAndCommissionMinor),
          escapeCsv(s.netMinor),
          escapeCsv(s.withdrawnMinor),
        ].join(',')
      );
      const safeSlug = String(data.organisation.slug || 'org').replace(/[^a-z0-9-_]/gi, '-');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="tipstars-${safeSlug}-statement.csv"`
      );
      res.send([header, ...rows].join('\n'));
      return;
    }

    res.json({
      organisation: data.organisation,
      generatedAt: new Date().toISOString(),
      statements: data.statements,
      balances: data.balances,
    });
  });

  // Payout Account Management (masked bank details only — never expose raw numbers)
  app.get('/api/payout-accounts', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const ownerType: PayoutOwnerType =
      req.query.ownerType === 'organisation' ? 'organisation' : 'creator';
    const ownerId =
      ownerType === 'organisation'
        ? String(req.query.ownerId || '').trim()
        : normalizeUsername(String(req.query.ownerId || user.username));

    if (!ownerId) {
      res.status(400).json({ error: 'ownerId is required.' });
      return;
    }

    const access = resolvePayoutWorkspaceAccess(user, ownerType, ownerId, false);
    if (!access.allowed) {
      res.status(403).json({ error: access.error || 'Access denied.' });
      return;
    }

    const rows = db.raw
      .prepare('SELECT * FROM payout_accounts WHERE owner_type = ? AND owner_id = ? ORDER BY is_default DESC, created_at DESC')
      .all(ownerType, ownerId) as any[];

    res.json({ payoutAccounts: rows.map(mapPayoutAccountRow) });
  });

  app.post('/api/payout-accounts', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const body = req.body as Record<string, unknown>;
      const ownerType: PayoutOwnerType =
        body.ownerType === 'organisation' ? 'organisation' : 'creator';
      const ownerId =
        ownerType === 'organisation'
          ? String(body.ownerId || '').trim()
          : normalizeUsername(String(body.ownerId || user.username));

      if (!ownerId) {
        res.status(400).json({ error: 'ownerId is required.' });
        return;
      }

      const access = resolvePayoutWorkspaceAccess(user, ownerType, ownerId, true);
      if (!access.allowed) {
        logSecurityEvent(db, {
          userId: user.id,
          eventType: 'payout_account_create_denied',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `User blocked from registering payout account for ${ownerType}:${ownerId}`,
        });
        res.status(403).json({ error: access.error || 'Access denied.' });
        return;
      }

      const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
      const provider: PayoutProviderId = isValidPayoutProvider(body.provider)
        ? body.provider
        : 'simulated_test';
      const accountType: PayoutAccountType = isValidPayoutAccountType(body.accountType)
        ? body.accountType
        : 'bank_transfer';

      if (!isValidCurrency(currency)) {
        res.status(400).json({ error: `Unsupported currency '${currency}'.` });
        return;
      }

      const created = registerPayoutAccount(db, {
        ownerType,
        ownerId,
        ownerUserId: user.id,
        provider,
        accountType,
        currency,
        country: typeof body.country === 'string' ? body.country : user.country,
        bankName: typeof body.bankName === 'string' ? body.bankName : '',
        accountHolderName:
          typeof body.accountHolderName === 'string' && body.accountHolderName.trim()
            ? body.accountHolderName
            : user.fullName,
        accountNumber: typeof body.accountNumber === 'string' ? body.accountNumber : '',
        routingCode: typeof body.routingCode === 'string' ? body.routingCode : '',
        isDefault: body.isDefault !== false,
      });

      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'payout_account_registered',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Registered ${created.currency} payout account (${created.accountNumberMasked}) for ${ownerType}:${ownerId}`,
      });

      res.status(201).json({ payoutAccount: created });
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to register payout account.' });
    }
  });

  app.post('/api/payout-accounts/:id/verify', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const id = String(req.params.id || '').trim();
      const row = db.raw.prepare('SELECT * FROM payout_accounts WHERE id = ?').get(id) as any;
      if (!row) {
        res.status(404).json({ error: 'Payout account not found.' });
        return;
      }

      const isAdmin =
        user.accountType === 'administrator' && user.adminPermissions.includes('creators:financials');
      if (!isAdmin) {
        if (row.is_test !== 1) {
          res.status(403).json({
            error: 'Live payout account verification requires administrator compliance review.',
          });
          return;
        }
        const access = resolvePayoutWorkspaceAccess(user, row.owner_type, row.owner_id, true);
        if (!access.allowed) {
          res.status(403).json({ error: access.error || 'Access denied.' });
          return;
        }
      }

      const verified = verifyPayoutAccount(db, {
        payoutAccountId: row.id,
        status: 'verified',
        note: row.is_test === 1 ? 'Test verification check completed' : 'Verified by administrator',
      });

      res.json({ payoutAccount: verified });
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to verify payout account.' });
    }
  });

  // Withdrawal Requests & Status Tracking
  app.get('/api/withdrawals', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const ownerType: PayoutOwnerType =
      req.query.ownerType === 'organisation' ? 'organisation' : 'creator';
    const ownerId =
      ownerType === 'organisation'
        ? String(req.query.ownerId || '').trim()
        : normalizeUsername(String(req.query.ownerId || user.username));

    if (!ownerId) {
      res.status(400).json({ error: 'ownerId is required.' });
      return;
    }

    const access = resolvePayoutWorkspaceAccess(user, ownerType, ownerId, false);
    if (!access.allowed) {
      res.status(403).json({ error: access.error || 'Access denied.' });
      return;
    }

    const rows = db.raw
      .prepare(
        `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
         FROM withdrawal_requests w
         JOIN payout_accounts a ON a.id = w.payout_account_id
         WHERE w.owner_type = ? AND w.owner_id = ?
         ORDER BY w.created_at DESC LIMIT 100`
      )
      .all(ownerType, ownerId) as any[];

    res.json({
      withdrawals: rows.map(mapWithdrawalRow),
      minWithdrawalByCurrency: MIN_WITHDRAWAL_MINOR,
    });
  });

  app.post('/api/withdrawals', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const body = req.body as Record<string, unknown>;
      const ownerType: PayoutOwnerType =
        body.ownerType === 'organisation' ? 'organisation' : 'creator';
      const ownerId =
        ownerType === 'organisation'
          ? String(body.ownerId || '').trim()
          : normalizeUsername(String(body.ownerId || user.username));
      const payoutAccountId =
        typeof body.payoutAccountId === 'string' ? body.payoutAccountId.trim() : '';
      const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
      const amountMinor = Number(body.amountMinor);

      if (!ownerId || !payoutAccountId) {
        res.status(400).json({ error: 'ownerId and payoutAccountId are required.' });
        return;
      }

      const access = resolvePayoutWorkspaceAccess(user, ownerType, ownerId, true);
      if (!access.allowed) {
        logSecurityEvent(db, {
          userId: user.id,
          eventType: 'withdrawal_request_denied',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `User blocked from requesting withdrawal for ${ownerType}:${ownerId}`,
        });
        res.status(403).json({ error: access.error || 'Access denied.' });
        return;
      }

      if (!isValidCurrency(currency)) {
        res.status(400).json({ error: `Unsupported currency '${currency}'.` });
        return;
      }

      const withdrawal = requestWithdrawal(db, {
        ownerType,
        ownerId,
        requestedByUserId: user.id,
        payoutAccountId,
        currency,
        amountMinor,
      });

      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'withdrawal_requested',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Withdrawal ${withdrawal.payoutRef} (${withdrawal.currency} ${withdrawal.amountMinor} minor) status=${withdrawal.status}`,
      });

      res.status(201).json({ withdrawal });
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to submit withdrawal request.' });
    }
  });

  app.post('/api/withdrawals/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const id = String(req.params.id || '').trim();
      const row = db.raw.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(id) as any;
      if (!row) {
        res.status(404).json({ error: 'Withdrawal request not found.' });
        return;
      }
      const access = resolvePayoutWorkspaceAccess(user, row.owner_type, row.owner_id, true);
      if (!access.allowed) {
        res.status(403).json({ error: access.error || 'Access denied.' });
        return;
      }
      const cancelled = resolveWithdrawalOutcome(db, {
        withdrawalId: id,
        outcome: 'cancelled',
        actorUserId: user.id,
      });
      res.json({ withdrawal: cancelled });
    } catch (err) {
      if (err instanceof PaymentDomainError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Unable to cancel withdrawal request.' });
    }
  });

  // Administrator Payout Approvals, Verification, Simulated Settlement & Failure Handling
  app.get(
    '/api/admin/withdrawals',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (_req: AuthedRequest, res: Response) => {
      const withdrawals = (
        db.raw
          .prepare(
            `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
             FROM withdrawal_requests w
             JOIN payout_accounts a ON a.id = w.payout_account_id
             ORDER BY w.created_at DESC LIMIT 100`
          )
          .all() as any[]
      ).map(mapWithdrawalRow);

      const payoutAccounts = (
        db.raw.prepare('SELECT * FROM payout_accounts ORDER BY created_at DESC LIMIT 100').all() as any[]
      ).map(mapPayoutAccountRow);

      res.json({ withdrawals, payoutAccounts });
    }
  );

  app.post(
    '/api/admin/payout-accounts/:id/verify',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const status = body.status === 'rejected' ? 'rejected' : 'verified';
        const note = typeof body.note === 'string' ? body.note : undefined;
        const payoutAccount = verifyPayoutAccount(db, {
          payoutAccountId: id,
          status,
          note,
        });
        res.json({ payoutAccount });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to update payout account verification.' });
      }
    }
  );

  app.post(
    '/api/admin/withdrawals/:id/approve',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const withdrawal = approveWithdrawalRequest(db, {
          withdrawalId: id,
          adminUserId: req.authUser!.id,
        });
        logSecurityEvent(db, {
          userId: req.authUser!.id,
          eventType: 'withdrawal_approved',
          outcome: 'success',
          ipAddress: getClientIp(req),
          detail: `Admin approved withdrawal ${withdrawal.payoutRef}`,
        });
        res.json({ withdrawal });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to approve withdrawal request.' });
      }
    }
  );

  app.post(
    '/api/admin/withdrawals/:id/simulate-payout',
    requireAuth,
    requireAdminPermission('creators:financials'),
    (req: AuthedRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const outcome = body.outcome === 'fail' || body.outcome === 'failed' ? 'failed' : 'paid';
        const failureReason =
          typeof body.failureReason === 'string' ? body.failureReason : undefined;

        const row = db.raw.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(id) as any;
        if (!row) {
          res.status(404).json({ error: 'Withdrawal request not found.' });
          return;
        }
        if (row.is_test !== 1) {
          res.status(403).json({ error: 'Simulated payout settlement is restricted to TEST payouts.' });
          return;
        }

        const withdrawal = resolveWithdrawalOutcome(db, {
          withdrawalId: id,
          outcome,
          actorUserId: req.authUser!.id,
          failureReason,
        });

        logSecurityEvent(db, {
          userId: req.authUser!.id,
          eventType: outcome === 'paid' ? 'withdrawal_settled_test' : 'withdrawal_failed_reversal_test',
          outcome: 'success',
          ipAddress: getClientIp(req),
          detail: `Admin resolved TEST withdrawal ${withdrawal.payoutRef} as ${outcome}`,
        });

        res.json({ withdrawal });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to process simulated payout outcome.' });
      }
    }
  );

  // ==========================================================================
  // PHASE 7: COMPLIANCE SELF-SERVICE
  // ==========================================================================

  app.get('/api/compliance/my-status', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const userProfile = getOrCreateComplianceProfile(db, 'user', user.id, user.country);
    const orgMemberships = db.raw
      .prepare(
        `SELECT o.id, o.name, o.country FROM organisations o
         JOIN organisation_members m ON m.org_id = o.id
         WHERE m.user_id = ? AND m.member_role IN ('owner', 'manager')`
      )
      .all(user.id) as Array<{ id: string; name: string; country: string }>;

    const orgProfiles = orgMemberships.map((org) => ({
      organisationId: org.id,
      organisationName: org.name,
      profile: getOrCreateComplianceProfile(db, 'organisation', org.id, org.country),
    }));

    res.json({
      userProfile,
      organisationProfiles: orgProfiles,
    });
  });

  app.post('/api/compliance/kyc', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const body = req.body as Record<string, unknown>;
      const profile = submitKycKybProfile(db, {
        subjectType: 'user',
        subjectId: user.id,
        legalName: typeof body.legalName === 'string' ? body.legalName : user.fullName,
        country: typeof body.country === 'string' ? body.country : user.country,
        documentType: typeof body.documentType === 'string' ? body.documentType : 'government_id',
        documentNumber: typeof body.documentNumber === 'string' ? body.documentNumber : '',
      });
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'kyc_submitted',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `User submitted KYC verification (status=${profile.kycStatus}, sanctions=${profile.sanctionsStatus})`,
      });
      res.status(201).json({ profile });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit KYC.' });
    }
  });

  app.post('/api/compliance/kyb/:orgId', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const orgId = String(req.params.orgId || '').trim();
      const member = db.raw
        .prepare('SELECT member_role FROM organisation_members WHERE org_id = ? AND user_id = ?')
        .get(orgId, user.id) as { member_role: string } | undefined;
      if (!member || !['owner', 'manager'].includes(member.member_role)) {
        res.status(403).json({ error: 'Only organisation owners or managers may submit KYB verification.' });
        return;
      }
      const orgRow = db.raw
        .prepare('SELECT name, country FROM organisations WHERE id = ?')
        .get(orgId) as { name: string; country: string } | undefined;
      if (!orgRow) {
        res.status(404).json({ error: 'Organisation not found.' });
        return;
      }
      const body = req.body as Record<string, unknown>;
      const profile = submitKycKybProfile(db, {
        subjectType: 'organisation',
        subjectId: orgId,
        legalName: typeof body.legalName === 'string' ? body.legalName : orgRow.name,
        country: typeof body.country === 'string' ? body.country : orgRow.country,
        documentType:
          typeof body.documentType === 'string' ? body.documentType : 'incorporation_certificate',
        documentNumber: typeof body.documentNumber === 'string' ? body.documentNumber : '',
        registrationNumber:
          typeof body.registrationNumber === 'string' ? body.registrationNumber : '',
      });
      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'kyb_submitted',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Submitted KYB for organisation ${orgId} (status=${profile.kybStatus})`,
      });
      res.status(201).json({ profile });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to submit KYB.' });
    }
  });

  // ==========================================================================
  // PHASE 8: NATIVE ANDROID MOBILE BOOTSTRAP & PUSH DEVICE REGISTRATION
  // ==========================================================================

  app.get('/api/mobile/bootstrap', (req: Request, res: Response) => {
    const authUser = resolveOptionalAuthUser(req);
    const currencies = listCurrencyConfigs(db);
    const providers = listProviderCapabilities(db);
    const categories = (
      db.raw
        .prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC')
        .all() as unknown as DbCategoryRow[]
    ).map(mapCategoryRow);

    res.json({
      platform: 'tipstars_mobile',
      apiVersion: '2026-11-25',
      defaultCurrency: currencies.find((c) => c.isInitialDefault)?.code || 'NGN',
      currencies,
      providers,
      categories,
      deepLinkScheme: 'tipstars://',
      webBaseDomain: 'https://tipstars.com',
      biometricAuthSupported: true,
      currentUser: authUser,
    });
  });

  app.post('/api/mobile/devices', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const body = req.body as Record<string, unknown>;
    const platform = body.platform === 'ios' ? 'ios' : 'android';
    const deviceLabel =
      typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
        ? body.deviceLabel.trim().slice(0, 120)
        : 'Android Device';
    const pushToken = typeof body.pushToken === 'string' ? body.pushToken.trim().slice(0, 256) : '';
    const appVersion =
      typeof body.appVersion === 'string' && body.appVersion.trim()
        ? body.appVersion.trim().slice(0, 40)
        : '1.0.0';
    const biometricReady = body.biometricReady === true ? 1 : 0;

    if (pushToken.length < 8) {
      res.status(400).json({ error: 'A valid push notification token (8+ characters) is required.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = db.raw
      .prepare('SELECT id FROM mobile_devices WHERE user_id = ? AND push_token = ?')
      .get(user.id, pushToken) as { id: string } | undefined;

    const id = existing?.id || `mdev-${crypto.randomUUID()}`;
    if (existing) {
      db.raw
        .prepare(
          `UPDATE mobile_devices
           SET platform = ?, device_label = ?, app_version = ?, biometric_ready = ?, last_seen_at = ?
           WHERE id = ?`
        )
        .run(platform, deviceLabel, appVersion, biometricReady, now, id);
    } else {
      db.raw
        .prepare(
          `INSERT INTO mobile_devices (id, user_id, platform, device_label, push_token, app_version, biometric_ready, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, user.id, platform, deviceLabel, pushToken, appVersion, biometricReady, now, now);
    }

    const row = db.raw.prepare('SELECT * FROM mobile_devices WHERE id = ?').get(id) as Record<string, any>;
    res.status(existing ? 200 : 201).json({
      device: {
        id: row.id,
        userId: row.user_id,
        platform: row.platform,
        deviceLabel: row.device_label,
        appVersion: row.app_version,
        biometricReady: row.biometric_ready === 1,
        lastSeenAt: row.last_seen_at,
        createdAt: row.created_at,
      },
    });
  });

  app.delete('/api/mobile/devices/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const id = String(req.params.id || '').trim();
    const row = db.raw.prepare('SELECT id, user_id FROM mobile_devices WHERE id = ?').get(id) as
      | { id: string; user_id: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Registered device not found.' });
      return;
    }
    if (row.user_id !== user.id) {
      res.status(403).json({ error: 'You cannot unregister another user’s device.' });
      return;
    }
    db.raw.prepare('DELETE FROM mobile_devices WHERE id = ?').run(row.id);
    res.json({ ok: true });
  });

  mountAdminPortalRoutes(app, db, {
    requireAuth,
    mapCreatorRow,
    mapProjectRow,
    mapReportRow,
    mapCategoryRow,
    mapOrgRow,
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return { app, db };
}
