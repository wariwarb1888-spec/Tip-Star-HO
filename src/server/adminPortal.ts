import crypto from 'node:crypto';
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type { TipstarsDb } from './db.ts';
import {
  getClientIp,
  hashPassword,
  isValidEmail,
  isValidUsername,
  logSecurityEvent,
  normalizeUsername,
  verifyPassword,
  verifyTotpCode,
} from './security.ts';
import {
  ADMIN_ROLE_PRESETS,
  ALL_ADMIN_PERMISSIONS,
  type AdminAuditLogRecord,
  type AdminPermission,
  type AdminPortalOverview,
  type AdminRoleId,
  type AdminUserDetailResponse,
  type AdminUserListItem,
  type AuthenticatedUser,
  type CategoryInfo,
  type CreatorProfile,
  type CurrencyCode,
  type HomepageContentConfig,
  type ModerationReport,
  type OrganisationWorkspace,
  type ProjectRecord,
  type SecurityEventRecord,
} from '../types/tipstars.ts';
import {
  PaymentDomainError,
  approveWithdrawalRequest,
  getPlatformFinancialConfig,
  getProviderAdapter,
  listCurrencyConfigs,
  listPayoutProviderCapabilities,
  listProviderCapabilities,
  mapDisputeRow,
  mapIntentRow,
  mapPayoutAccountRow,
  mapWithdrawalRow,
  openTipDispute,
  postTipRefund,
  reconcileAllProviders,
  resolveTipDispute,
  resolveWithdrawalOutcome,
  runLedgerReconciliation,
  upsertCurrencyConfig,
  verifyPayoutAccount,
} from './payments.ts';
import {
  getComplianceRulesConfig,
  getDataProtectionAndRetentionReport,
  listComplianceAlerts,
  listComplianceProfiles,
  resolveComplianceAlert,
  reviewKycKybProfile,
  runSanctionsScreening,
  updateComplianceRulesConfig,
} from './compliance.ts';

interface AuthedPortalRequest extends Request {
  authUser?: AuthenticatedUser;
  authSessionId?: string;
}

export interface AdminPortalDeps {
  requireAuth: RequestHandler;
  mapCreatorRow: (row: any) => CreatorProfile;
  mapProjectRow: (row: any) => ProjectRecord;
  mapReportRow: (row: any) => ModerationReport;
  mapCategoryRow: (row: any) => CategoryInfo;
  mapOrgRow: (row: any) => OrganisationWorkspace;
}

const VALID_ADMIN_ROLES: AdminRoleId[] = [
  'super_admin',
  'finance_admin',
  'compliance_admin',
  'support_admin',
  'content_moderator',
];

function isValidAdminRole(val: unknown): val is AdminRoleId {
  return typeof val === 'string' && VALID_ADMIN_ROLES.includes(val as AdminRoleId);
}

export function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(2, local.length - 2)))}@${domain}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Guard spreadsheet formula injection (=, +, -, @, tab, cr)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function appendAdminAuditLog(
  db: TipstarsDb,
  params: {
    actorUserId: string;
    actorUsername: string;
    actorRole: string;
    actionType: string;
    targetType: string;
    targetId: string;
    summary: string;
    metadata?: Record<string, unknown>;
    confirmationUsed?: boolean;
    ipAddress: string;
  }
): AdminAuditLogRecord {
  const id = `aud-${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  const metadataJson = JSON.stringify(params.metadata || {});
  const confirmationInt = params.confirmationUsed ? 1 : 0;

  const latest = db.raw
    .prepare('SELECT entry_hash FROM admin_audit_logs ORDER BY rowid DESC LIMIT 1')
    .get() as { entry_hash?: string } | undefined;
  const prevHash = latest?.entry_hash || 'GENESIS';

  const entryHash = crypto
    .createHash('sha256')
    .update(
      [
        prevHash,
        id,
        params.actorUserId,
        params.actorUsername,
        params.actorRole,
        params.actionType,
        params.targetType,
        params.targetId,
        params.summary,
        metadataJson,
        String(confirmationInt),
        createdAt,
      ].join('|')
    )
    .digest('hex');

  db.raw
    .prepare(
      `INSERT INTO admin_audit_logs (
        id, actor_user_id, actor_username, actor_role, action_type, target_type, target_id,
        summary, metadata_json, confirmation_used, ip_address, prev_hash, entry_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      params.actorUserId,
      params.actorUsername,
      params.actorRole,
      params.actionType,
      params.targetType,
      params.targetId,
      params.summary.slice(0, 500),
      metadataJson,
      confirmationInt,
      params.ipAddress,
      prevHash,
      entryHash,
      createdAt
    );

  return {
    id,
    actorUserId: params.actorUserId,
    actorUsername: params.actorUsername,
    actorRole: params.actorRole,
    actionType: params.actionType,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: params.summary,
    metadata: params.metadata || {},
    confirmationUsed: Boolean(params.confirmationUsed),
    ipAddress: params.ipAddress,
    prevHash,
    entryHash,
    createdAt,
  };
}

export function verifyAuditLogChain(db: TipstarsDb): boolean {
  const rows = db.raw
    .prepare('SELECT * FROM admin_audit_logs ORDER BY rowid ASC')
    .all() as Array<Record<string, any>>;

  let expectedPrev = 'GENESIS';
  for (const r of rows) {
    if (r.prev_hash !== expectedPrev) return false;
    const recomputed = crypto
      .createHash('sha256')
      .update(
        [
          r.prev_hash,
          r.id,
          r.actor_user_id,
          r.actor_username,
          r.actor_role,
          r.action_type,
          r.target_type,
          r.target_id,
          r.summary,
          r.metadata_json,
          String(r.confirmation_used),
          r.created_at,
        ].join('|')
      )
      .digest('hex');
    if (recomputed !== r.entry_hash) return false;
    expectedPrev = r.entry_hash;
  }
  return true;
}

function mapAuditRow(r: Record<string, any>): AdminAuditLogRecord {
  return {
    id: r.id,
    actorUserId: r.actor_user_id,
    actorUsername: r.actor_username,
    actorRole: r.actor_role,
    actionType: r.action_type,
    targetType: r.target_type,
    targetId: r.target_id,
    summary: r.summary,
    metadata: safeJsonParse<Record<string, unknown>>(r.metadata_json, {}),
    confirmationUsed: r.confirmation_used === 1,
    ipAddress: r.ip_address,
    prevHash: r.prev_hash,
    entryHash: r.entry_hash,
    createdAt: r.created_at,
  };
}

function mapHomepageContentRow(r: Record<string, any>): HomepageContentConfig {
  return {
    heroKicker: r.hero_kicker,
    heroHeadline: r.hero_headline,
    heroSubheadline: r.hero_subheadline,
    primaryCtaLabel: r.primary_cta_label,
    secondaryCtaLabel: r.secondary_cta_label,
    whyHeadline: r.why_headline,
    becomeCreatorHeadline: r.become_creator_headline,
    announcementBanner: r.announcement_banner || null,
    updatedAt: r.updated_at,
  };
}

async function verifyAdminStepUp(
  db: TipstarsDb,
  req: AuthedPortalRequest,
  body: Record<string, unknown>,
  actionLabel: string
): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const confirmationPhrase =
    typeof body.confirmationPhrase === 'string' ? body.confirmationPhrase.trim().toUpperCase() : '';
  const confirmTotpCode =
    typeof body.confirmTotpCode === 'string' ? body.confirmTotpCode.trim() : '';
  const confirmPassword =
    typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  if (confirmationPhrase !== 'CONFIRM') {
    return {
      ok: false,
      status: 403,
      code: 'STEP_UP_CONFIRMATION_REQUIRED',
      error: `Additional confirmation is required to ${actionLabel}. Enter CONFIRM along with your password or 6-digit TOTP code.`,
    };
  }

  const userRow = db.raw
    .prepare('SELECT password_hash, mfa_secret, mfa_enabled FROM users WHERE id = ?')
    .get(req.authUser!.id) as
    | { password_hash: string | null; mfa_secret: string | null; mfa_enabled: number }
    | undefined;

  if (!userRow) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'Administrator account not found.',
    };
  }

  let verified = false;
  if (confirmTotpCode && userRow.mfa_enabled === 1 && userRow.mfa_secret) {
    verified = verifyTotpCode(userRow.mfa_secret, confirmTotpCode);
  }
  if (!verified && confirmPassword && userRow.password_hash) {
    verified = await verifyPassword(confirmPassword, userRow.password_hash);
  }

  if (!verified) {
    logSecurityEvent(db, {
      userId: req.authUser!.id,
      eventType: 'admin_step_up_failed',
      outcome: 'blocked',
      ipAddress: getClientIp(req),
      detail: `Failed additional step-up confirmation for ${actionLabel}`,
    });
    return {
      ok: false,
      status: 403,
      code: 'STEP_UP_CONFIRMATION_FAILED',
      error: 'Invalid confirmation password or authenticator code.',
    };
  }

  return { ok: true };
}

export function mountAdminPortalRoutes(app: Express, db: TipstarsDb, deps: AdminPortalDeps): void {
  const requireAdminMfaAndAnyPermission = (...allowedPermissions: AdminPermission[]) => {
    return (req: AuthedPortalRequest, res: Response, next: NextFunction): void => {
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (user.accountType !== 'administrator') {
        logSecurityEvent(db, {
          userId: user.id,
          eventType: 'admin_portal_access_denied',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `Non-admin (${user.accountType}) attempted ${req.path}`,
        });
        res.status(403).json({ error: 'Administrator access is required.' });
        return;
      }
      if (!user.mfaEnabled) {
        logSecurityEvent(db, {
          userId: user.id,
          eventType: 'admin_mfa_required_blocked',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `Admin @${user.username} blocked from ${req.path} because MFA is not enabled`,
        });
        res.status(403).json({
          code: 'ADMIN_MFA_REQUIRED',
          error:
            'Multi-factor authentication (TOTP) must be enabled on your administrator account before accessing the administration portal.',
        });
        return;
      }
      if (
        allowedPermissions.length > 0 &&
        !allowedPermissions.some((perm) => user.adminPermissions.includes(perm))
      ) {
        logSecurityEvent(db, {
          userId: user.id,
          eventType: 'admin_permission_denied',
          outcome: 'blocked',
          ipAddress: getClientIp(req),
          detail: `Admin @${user.username} lacks permissions [${allowedPermissions.join(', ')}] for ${req.path}`,
        });
        res.status(403).json({
          error: `Requires one of the following administrative permissions: ${allowedPermissions.join(', ')}.`,
        });
        return;
      }
      next();
    };
  };

  // Public homepage editorial copy endpoint (safe non-sensitive configuration)
  app.get('/api/public/homepage-content', (_req: Request, res: Response) => {
    const row = db.raw
      .prepare("SELECT * FROM homepage_content WHERE id = 'default'")
      .get() as Record<string, any> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Homepage content not initialized.' });
      return;
    }
    res.json({ content: mapHomepageContentRow(row) });
  });

  // 1. Admin Portal Overview (MFA required; data scoped strictly by admin permissions)
  app.get(
    '/api/admin/portal/overview',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission(),
    (req: AuthedPortalRequest, res: Response) => {
      const user = req.authUser!;
      const canFinancial =
        user.adminPermissions.includes('financials:read') ||
        user.adminPermissions.includes('financials:manage') ||
        user.adminPermissions.includes('creators:financials');
      const canSecurity =
        user.adminPermissions.includes('security_logs:read') ||
        user.adminPermissions.includes('audit_logs:read');

      const registeredUsers = (
        db.raw.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }
      ).cnt;
      const activeUsers = (
        db.raw.prepare("SELECT COUNT(*) as cnt FROM users WHERE account_status = 'active'").get() as {
          cnt: number;
        }
      ).cnt;
      const suspendedUsers = (
        db.raw
          .prepare("SELECT COUNT(*) as cnt FROM users WHERE account_status = 'suspended'")
          .get() as { cnt: number }
      ).cnt;
      const activeCreators = (
        db.raw.prepare('SELECT COUNT(*) as cnt FROM creators WHERE is_hidden = 0').get() as {
          cnt: number;
        }
      ).cnt;
      const organisations = (
        db.raw.prepare('SELECT COUNT(*) as cnt FROM organisations').get() as { cnt: number }
      ).cnt;
      const verifiedOrganisations = (
        db.raw
          .prepare('SELECT COUNT(*) as cnt FROM organisations WHERE is_verified = 1')
          .get() as { cnt: number }
      ).cnt;

      const totalTipsCount = (
        db.raw.prepare('SELECT COUNT(*) as cnt FROM payment_intents').get() as { cnt: number }
      ).cnt;
      const succeededTipsCount = (
        db.raw
          .prepare("SELECT COUNT(*) as cnt FROM payment_intents WHERE status = 'succeeded'")
          .get() as { cnt: number }
      ).cnt;
      const failedTipsCount = (
        db.raw
          .prepare("SELECT COUNT(*) as cnt FROM payment_intents WHERE status = 'failed'")
          .get() as { cnt: number }
      ).cnt;
      const pendingWithdrawalsCount = (
        db.raw
          .prepare(
            "SELECT COUNT(*) as cnt FROM withdrawal_requests WHERE status IN ('pending_approval', 'approved', 'processing')"
          )
          .get() as { cnt: number }
      ).cnt;
      const openDisputesCount = (
        db.raw.prepare("SELECT COUNT(*) as cnt FROM disputes WHERE status = 'open'").get() as {
          cnt: number;
        }
      ).cnt;
      const openReportsCount = (
        db.raw
          .prepare(
            "SELECT COUNT(*) as cnt FROM moderation_reports WHERE status IN ('open', 'under_review')"
          )
          .get() as { cnt: number }
      ).cnt;
      const suspiciousEventsCount = (
        db.raw
          .prepare("SELECT COUNT(*) as cnt FROM security_events WHERE outcome IN ('blocked', 'failure')")
          .get() as { cnt: number }
      ).cnt;

      const grossTransactionByCurrency = canFinancial
        ? (
            db.raw
              .prepare(
                `SELECT currency,
                        SUM(gross_amount_minor) AS gross_minor,
                        SUM(creator_net_minor) AS net_minor,
                        COUNT(*) AS tip_count
                 FROM payment_intents
                 WHERE status IN ('succeeded', 'disputed')
                 GROUP BY currency`
              )
              .all() as Array<Record<string, any>>
          ).map((r) => ({
            currency: r.currency as CurrencyCode,
            grossMinor: Number(r.gross_minor || 0),
            netMinor: Number(r.net_minor || 0),
            tipCount: Number(r.tip_count || 0),
          }))
        : [];

      const platformRevenueByCurrency = canFinancial
        ? (
            db.raw
              .prepare(
                `SELECT currency,
                        SUM(platform_commission_minor) AS commission_minor,
                        SUM(tax_minor) AS tax_minor
                 FROM payment_intents
                 WHERE status IN ('succeeded', 'disputed')
                 GROUP BY currency`
              )
              .all() as Array<Record<string, any>>
          ).map((r) => ({
            currency: r.currency as CurrencyCode,
            commissionMinor: Number(r.commission_minor || 0),
            taxMinor: Number(r.tax_minor || 0),
          }))
        : [];

      const pendingWithdrawalsByCurrency = canFinancial
        ? (
            db.raw
              .prepare(
                `SELECT currency, SUM(amount_minor) AS amount_minor, COUNT(*) AS cnt
                 FROM withdrawal_requests
                 WHERE status IN ('pending_approval', 'approved', 'processing')
                 GROUP BY currency`
              )
              .all() as Array<Record<string, any>>
          ).map((r) => ({
            currency: r.currency as CurrencyCode,
            amountMinor: Number(r.amount_minor || 0),
            count: Number(r.cnt || 0),
          }))
        : [];

      const recentSuspiciousEvents: SecurityEventRecord[] = canSecurity
        ? (
            db.raw
              .prepare(
                `SELECT * FROM security_events
                 WHERE outcome IN ('blocked', 'failure')
                 ORDER BY created_at DESC LIMIT 20`
              )
              .all() as Array<Record<string, any>>
          ).map((r) => ({
            id: r.id,
            userId: r.user_id,
            eventType: r.event_type,
            outcome: r.outcome,
            ipAddress: r.ip_address,
            detail: r.detail,
            createdAt: r.created_at,
          }))
        : [];

      const overview: AdminPortalOverview = {
        metrics: {
          registeredUsers,
          activeUsers,
          suspendedUsers,
          activeCreators,
          organisations,
          verifiedOrganisations,
          totalTipsCount,
          succeededTipsCount,
          failedTipsCount,
          pendingWithdrawalsCount,
          openDisputesCount,
          openReportsCount,
          suspiciousEventsCount,
        },
        grossTransactionByCurrency,
        platformRevenueByCurrency,
        pendingWithdrawalsByCurrency,
        recentSuspiciousEvents,
      };

      res.json({ overview });
    }
  );

  // 2. User Management (Search, Filters, Pagination, Restricted Detail, Suspend, Restore, Verification)
  app.get(
    '/api/admin/portal/users',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('users:read', 'users:manage', 'users:suspend', 'users:verify'),
    (req: AuthedPortalRequest, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const accountType = typeof req.query.accountType === 'string' ? req.query.accountType.trim() : 'all';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const verified = typeof req.query.verified === 'string' ? req.query.verified.trim() : 'all';
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 15));

      const conditions: string[] = [];
      const args: Array<string | number> = [];

      if (accountType !== 'all' && ['supporter', 'creator', 'organisation', 'administrator'].includes(accountType)) {
        conditions.push('account_type = ?');
        args.push(accountType);
      }
      if (status !== 'all' && ['active', 'suspended', 'deletion_requested'].includes(status)) {
        conditions.push('account_status = ?');
        args.push(status);
      }
      if (verified === 'verified') {
        conditions.push('email_verified = 1');
      } else if (verified === 'unverified') {
        conditions.push('email_verified = 0');
      }
      if (q) {
        const pattern = `%${q}%`;
        conditions.push('(LOWER(full_name) LIKE ? OR LOWER(username) LIKE ? OR LOWER(country) LIKE ?)');
        args.push(pattern, pattern, pattern);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const total = (
        db.raw.prepare(`SELECT COUNT(*) as cnt FROM users ${whereSql}`).get(...args) as { cnt: number }
      ).cnt;

      const offset = (page - 1) * limit;
      const rows = db.raw
        .prepare(
          `SELECT id, full_name, username, email, country, account_type, admin_role, admin_permissions,
                  email_verified, mfa_enabled, account_status, suspended_at, suspension_reason, created_at
           FROM users ${whereSql}
           ORDER BY created_at DESC
           LIMIT ? OFFSET ?`
        )
        .all(...args, limit, offset) as Array<Record<string, any>>;

      const users: AdminUserListItem[] = rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        username: r.username,
        emailMasked: maskEmailAddress(String(r.email || '')),
        country: r.country,
        accountType: r.account_type,
        adminRole: (r.admin_role as AdminRoleId | null) || null,
        adminPermissions: safeJsonParse<AdminPermission[]>(r.admin_permissions, []),
        emailVerified: r.email_verified === 1,
        mfaEnabled: r.mfa_enabled === 1,
        accountStatus: r.account_status,
        suspendedAt: r.suspended_at || null,
        suspensionReason: r.suspension_reason || null,
        createdAt: r.created_at,
      }));

      res.json({
        users,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    }
  );

  app.get(
    '/api/admin/portal/users/:userId',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('users:read', 'users:manage', 'users:suspend', 'users:verify'),
    (req: AuthedPortalRequest, res: Response) => {
      const userId = String(req.params.userId || '').trim();
      const r = db.raw
        .prepare(
          `SELECT id, full_name, username, email, country, account_type, admin_role, admin_permissions,
                  email_verified, mfa_enabled, account_status, suspended_at, suspension_reason, created_at
           FROM users WHERE id = ?`
        )
        .get(userId) as Record<string, any> | undefined;

      if (!r) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const creatorRow = db.raw
        .prepare('SELECT * FROM creators WHERE user_id = ? OR username = ?')
        .get(r.id, r.username) as Record<string, any> | undefined;

      const orgRows = db.raw
        .prepare(
          `SELECT o.id, o.name, o.slug, o.is_verified, m.member_role
           FROM organisations o
           JOIN organisation_members m ON m.org_id = o.id
           WHERE m.user_id = ?`
        )
        .all(r.id) as Array<Record<string, any>>;

      const reportRows = db.raw
        .prepare(
          `SELECT * FROM moderation_reports
           WHERE (target_type = 'creator' AND target_id = ?)
              OR reporter_user_id = ?
           ORDER BY created_at DESC LIMIT 25`
        )
        .all(r.username, r.id) as Array<Record<string, any>>;

      const secCount = (
        db.raw
          .prepare('SELECT COUNT(*) as cnt FROM security_events WHERE user_id = ?')
          .get(r.id) as { cnt: number }
      ).cnt;

      const detail: AdminUserDetailResponse = {
        user: {
          id: r.id,
          fullName: r.full_name,
          username: r.username,
          emailMasked: maskEmailAddress(String(r.email || '')),
          country: r.country,
          accountType: r.account_type,
          adminRole: (r.admin_role as AdminRoleId | null) || null,
          adminPermissions: safeJsonParse<AdminPermission[]>(r.admin_permissions, []),
          emailVerified: r.email_verified === 1,
          mfaEnabled: r.mfa_enabled === 1,
          accountStatus: r.account_status,
          suspendedAt: r.suspended_at || null,
          suspensionReason: r.suspension_reason || null,
          createdAt: r.created_at,
        },
        creatorProfile: creatorRow ? deps.mapCreatorRow(creatorRow) : null,
        organisations: orgRows.map((o) => ({
          id: o.id,
          name: o.name,
          slug: o.slug,
          memberRole: o.member_role,
          isVerified: o.is_verified !== 0,
        })),
        reportsAgainstUser: reportRows.map(deps.mapReportRow),
        recentSecurityEventsCount: secCount,
      };

      res.json(detail);
    }
  );

  app.post(
    '/api/admin/portal/users/:userId/suspend',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('users:suspend', 'users:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      const body = req.body as Record<string, unknown>;
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';

      if (reason.length < 5) {
        res.status(400).json({ error: 'Suspension reason (5+ characters) is required.' });
        return;
      }
      if (targetUserId === req.authUser!.id) {
        res.status(400).json({ error: 'Administrators cannot suspend their own account.' });
        return;
      }

      const target = db.raw
        .prepare('SELECT id, username, account_type, account_status FROM users WHERE id = ?')
        .get(targetUserId) as
        | { id: string; username: string; account_type: string; account_status: string }
        | undefined;
      if (!target) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (target.account_type === 'administrator' && req.authUser!.adminRole !== 'super_admin') {
        res.status(403).json({ error: 'Only a Super Administrator can suspend an administrator account.' });
        return;
      }

      const now = new Date().toISOString();
      db.raw
        .prepare(
          `UPDATE users
           SET account_status = 'suspended', suspended_at = ?, suspension_reason = ?, suspended_by_user_id = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(now, reason, req.authUser!.id, now, targetUserId);

      // Immediately revoke active sessions for the suspended user
      db.raw
        .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
        .run(now, targetUserId);

      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'admin_account_suspended',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Suspended @${target.username}: ${reason}`,
      });

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'administrator',
        actionType: 'user_suspended',
        targetType: 'user',
        targetId: target.id,
        summary: `Suspended @${target.username} (${reason})`,
        metadata: { reason, targetUsername: target.username },
        ipAddress: getClientIp(req),
      });

      res.json({ userId: target.id, accountStatus: 'suspended', suspendedAt: now, auditLog });
    }
  );

  app.post(
    '/api/admin/portal/users/:userId/restore',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('users:suspend', 'users:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      const body = req.body as Record<string, unknown>;
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : 'Account restored after review';

      const target = db.raw
        .prepare('SELECT id, username FROM users WHERE id = ?')
        .get(targetUserId) as { id: string; username: string } | undefined;
      if (!target) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const now = new Date().toISOString();
      db.raw
        .prepare(
          `UPDATE users
           SET account_status = 'active', suspended_at = NULL, suspension_reason = NULL, suspended_by_user_id = NULL, updated_at = ?
           WHERE id = ?`
        )
        .run(now, targetUserId);

      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'admin_account_restored',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Restored @${target.username}`,
      });

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'administrator',
        actionType: 'user_restored',
        targetType: 'user',
        targetId: target.id,
        summary: `Restored @${target.username} to active status`,
        metadata: { note, targetUsername: target.username },
        ipAddress: getClientIp(req),
      });

      res.json({ userId: target.id, accountStatus: 'active', auditLog });
    }
  );

  app.patch(
    '/api/admin/portal/users/:userId/verification',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('users:verify', 'users:manage', 'organisations:read'),
    (req: AuthedPortalRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      const body = req.body as Record<string, unknown>;

      const target = db.raw
        .prepare('SELECT id, username, email_verified FROM users WHERE id = ?')
        .get(targetUserId) as { id: string; username: string; email_verified: number } | undefined;
      if (!target) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const now = new Date().toISOString();
      const changes: string[] = [];

      if (typeof body.emailVerified === 'boolean') {
        db.raw
          .prepare('UPDATE users SET email_verified = ?, updated_at = ? WHERE id = ?')
          .run(body.emailVerified ? 1 : 0, now, targetUserId);
        changes.push(`emailVerified=${body.emailVerified}`);
      }

      if (typeof body.organisationId === 'string' && typeof body.orgVerified === 'boolean') {
        db.raw
          .prepare('UPDATE organisations SET is_verified = ? WHERE id = ?')
          .run(body.orgVerified ? 1 : 0, body.organisationId.trim());
        changes.push(`org(${body.organisationId.trim()})=${body.orgVerified}`);
      }

      if (changes.length === 0) {
        res.status(400).json({ error: 'No verification fields provided.' });
        return;
      }

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'administrator',
        actionType: 'verification_updated',
        targetType: 'user',
        targetId: target.id,
        summary: `Updated verification for @${target.username}: ${changes.join(', ')}`,
        metadata: { changes },
        ipAddress: getClientIp(req),
      });

      res.json({ userId: target.id, changes, auditLog });
    }
  );

  // 3. Admin Role Governance (Super Admin Only + Step-Up Confirmation)
  app.get(
    '/api/admin/portal/admins',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('admins:manage', 'users:read'),
    (_req: AuthedPortalRequest, res: Response) => {
      const rows = db.raw
        .prepare(
          `SELECT id, full_name, username, email, country, account_type, admin_role, admin_permissions,
                  email_verified, mfa_enabled, account_status, suspended_at, suspension_reason, created_at
           FROM users
           WHERE account_type = 'administrator'
           ORDER BY created_at ASC`
        )
        .all() as Array<Record<string, any>>;

      const admins: AdminUserListItem[] = rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        username: r.username,
        emailMasked: maskEmailAddress(String(r.email || '')),
        country: r.country,
        accountType: r.account_type,
        adminRole: (r.admin_role as AdminRoleId | null) || null,
        adminPermissions: safeJsonParse<AdminPermission[]>(r.admin_permissions, []),
        emailVerified: r.email_verified === 1,
        mfaEnabled: r.mfa_enabled === 1,
        accountStatus: r.account_status,
        suspendedAt: r.suspended_at || null,
        suspensionReason: r.suspension_reason || null,
        createdAt: r.created_at,
      }));

      res.json({ admins, rolePresets: ADMIN_ROLE_PRESETS });
    }
  );

  app.post(
    '/api/admin/portal/admins',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('admins:manage'),
    async (req: AuthedPortalRequest, res: Response) => {
      const body = req.body as Record<string, unknown>;
      const stepUp = await verifyAdminStepUp(db, req, body, 'create an administrator account');
      if (!stepUp.ok) {
        res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
        return;
      }

      const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
      const username = normalizeUsername(typeof body.username === 'string' ? body.username : '');
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const country = typeof body.country === 'string' ? body.country.trim() || 'Global' : 'Global';
      const adminRole: AdminRoleId = isValidAdminRole(body.adminRole)
        ? body.adminRole
        : 'support_admin';

      if (fullName.length < 2 || !isValidUsername(username) || !isValidEmail(email) || password.length < 10) {
        res.status(400).json({
          error: 'Full name, valid username, valid email, and password (10+ characters) are required.',
        });
        return;
      }

      const existing = db.raw
        .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
        .get(username, email);
      if (existing) {
        res.status(409).json({ error: 'An account with this username or email already exists.' });
        return;
      }

      const permissions = Array.isArray(body.adminPermissions)
        ? body.adminPermissions.filter((p): p is AdminPermission =>
            ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission)
          )
        : ADMIN_ROLE_PRESETS[adminRole].permissions;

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
          ) VALUES (?, ?, ?, ?, ?, ?, 'administrator', ?, ?, 1, NULL, 0, NULL, '[]', ?, ?, 'active', ?, ?)`
        )
        .run(
          userId,
          fullName,
          username,
          email,
          passwordHash,
          country,
          adminRole,
          JSON.stringify(permissions),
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

      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'admin_role_created',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Created ${adminRole} account @${username} with ${permissions.length} explicit permissions`,
      });

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'super_admin',
        actionType: 'admin_account_created',
        targetType: 'user',
        targetId: userId,
        summary: `Provisioned ${ADMIN_ROLE_PRESETS[adminRole].label} (@${username})`,
        metadata: { adminRole, permissions },
        confirmationUsed: true,
        ipAddress: getClientIp(req),
      });

      res.status(201).json({
        admin: {
          id: userId,
          fullName,
          username,
          emailMasked: maskEmailAddress(email),
          country,
          accountType: 'administrator',
          adminRole,
          adminPermissions: permissions,
          emailVerified: true,
          mfaEnabled: false,
          accountStatus: 'active',
          suspendedAt: null,
          suspensionReason: null,
          createdAt: now,
        },
        auditLog,
      });
    }
  );

  app.patch(
    '/api/admin/portal/admins/:userId/role',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('admins:manage'),
    async (req: AuthedPortalRequest, res: Response) => {
      const targetUserId = String(req.params.userId || '').trim();
      const body = req.body as Record<string, unknown>;
      const stepUp = await verifyAdminStepUp(db, req, body, 'update administrator permissions');
      if (!stepUp.ok) {
        res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
        return;
      }

      const target = db.raw
        .prepare('SELECT id, username, account_type, admin_role FROM users WHERE id = ?')
        .get(targetUserId) as
        | { id: string; username: string; account_type: string; admin_role: string | null }
        | undefined;

      if (!target || target.account_type !== 'administrator') {
        res.status(404).json({ error: 'Administrator account not found.' });
        return;
      }

      const adminRole: AdminRoleId = isValidAdminRole(body.adminRole)
        ? body.adminRole
        : (target.admin_role as AdminRoleId) || 'support_admin';

      const permissions = Array.isArray(body.adminPermissions)
        ? body.adminPermissions.filter((p): p is AdminPermission =>
            ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission)
          )
        : ADMIN_ROLE_PRESETS[adminRole].permissions;

      if (targetUserId === req.authUser!.id && !permissions.includes('admins:manage')) {
        res.status(400).json({ error: 'You cannot revoke your own admins:manage permission.' });
        return;
      }

      db.raw
        .prepare('UPDATE users SET admin_role = ?, admin_permissions = ?, updated_at = ? WHERE id = ?')
        .run(adminRole, JSON.stringify(permissions), new Date().toISOString(), targetUserId);

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'super_admin',
        actionType: 'admin_role_updated',
        targetType: 'user',
        targetId: target.id,
        summary: `Updated @${target.username} role to ${ADMIN_ROLE_PRESETS[adminRole].label}`,
        metadata: { adminRole, permissions },
        confirmationUsed: true,
        ipAddress: getClientIp(req),
      });

      res.json({ userId: target.id, adminRole, adminPermissions: permissions, auditLog });
    }
  );

  // 4. Financial Management (Search, Pagination, Provider Verification, Step-Up Confirmed Actions, Ledger Lock)
  app.all(
    '/api/admin/portal/ledger/*',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:read', 'financials:manage', 'creators:financials'),
    (req: AuthedPortalRequest, res: Response) => {
      logSecurityEvent(db, {
        userId: req.authUser!.id,
        eventType: 'direct_ledger_edit_blocked',
        outcome: 'blocked',
        ipAddress: getClientIp(req),
        detail: `Blocked attempt to directly mutate ledger via ${req.method} ${req.path}`,
      });
      res.status(403).json({
        error:
          'Direct ledger balance edits are prohibited. All balance changes must occur through verified payment settlements, refunds, disputes, or withdrawals.',
      });
    }
  );

  app.get(
    '/api/admin/portal/transactions',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:read', 'financials:manage', 'creators:financials'),
    (req: AuthedPortalRequest, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const currency = typeof req.query.currency === 'string' ? req.query.currency.trim().toUpperCase() : 'ALL';
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 15));

      const conditions: string[] = [];
      const args: Array<string | number> = [];

      if (
        status !== 'all' &&
        ['requires_payment', 'processing', 'succeeded', 'failed', 'refunded', 'disputed'].includes(status)
      ) {
        conditions.push('status = ?');
        args.push(status);
      }
      if (currency !== 'ALL' && ['USD', 'GBP', 'EUR', 'NGN', 'KES', 'GHS', 'ZAR'].includes(currency)) {
        conditions.push('currency = ?');
        args.push(currency);
      }
      if (q) {
        const pattern = `%${q}%`;
        conditions.push(
          '(LOWER(transaction_ref) LIKE ? OR LOWER(creator_username) LIKE ? OR LOWER(supporter_display_name) LIKE ? OR LOWER(provider_reference) LIKE ?)'
        );
        args.push(pattern, pattern, pattern, pattern);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const total = (
        db.raw.prepare(`SELECT COUNT(*) as cnt FROM payment_intents ${whereSql}`).get(...args) as {
          cnt: number;
        }
      ).cnt;

      const offset = (page - 1) * limit;
      const rows = db.raw
        .prepare(
          `SELECT * FROM payment_intents ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`
        )
        .all(...args, limit, offset) as any[];

      const payouts = (
        db.raw
          .prepare(
            `SELECT w.*, a.account_number_masked AS payout_account_masked, a.bank_name AS bank_name
             FROM withdrawal_requests w
             JOIN payout_accounts a ON a.id = w.payout_account_id
             ORDER BY w.created_at DESC LIMIT 60`
          )
          .all() as any[]
      ).map(mapWithdrawalRow);

      const payoutAccounts = (
        db.raw.prepare('SELECT * FROM payout_accounts ORDER BY created_at DESC LIMIT 60').all() as any[]
      ).map(mapPayoutAccountRow);

      const disputes = (
        db.raw.prepare('SELECT * FROM disputes ORDER BY created_at DESC LIMIT 50').all() as any[]
      ).map(mapDisputeRow);

      res.json({
        transactions: rows.map((r) => mapIntentRow(r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        withdrawals: payouts,
        payoutAccounts,
        disputes,
        config: getPlatformFinancialConfig(db),
        providers: listProviderCapabilities(db),
        payoutProviders: listPayoutProviderCapabilities(db),
      });
    }
  );

  app.post(
    '/api/admin/portal/transactions/:intentId/verify',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      const intentId = String(req.params.intentId || '').trim();
      const row = db.raw.prepare('SELECT * FROM payment_intents WHERE id = ?').get(intentId) as any;
      if (!row) {
        res.status(404).json({ error: 'Payment intent not found.' });
        return;
      }

      const adapter = getProviderAdapter(row.provider);
      const verification = await adapter.verifyTransaction({
        db,
        providerReference: row.provider_reference,
        expectedCurrency: row.currency,
        expectedAmountMinor: Number(row.gross_amount_minor),
      });

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'finance_admin',
        actionType: 'payment_verified_with_provider',
        targetType: 'payment_intent',
        targetId: row.transaction_ref,
        summary: `Verified payment ${row.transaction_ref} with ${row.provider} (${verification.status})`,
        metadata: {
          provider: row.provider,
          providerReference: row.provider_reference,
          verifiedStatus: verification.status,
          verified: verification.verified,
        },
        ipAddress: getClientIp(req),
      });

      res.json({
        intent: mapIntentRow(row),
        verification,
        auditLog,
      });
    }
  );

  app.post(
    '/api/admin/portal/withdrawals/:id/approve',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const action = body.action === 'reject' ? 'reject' : 'approve';
        const stepUp = await verifyAdminStepUp(db, req, body, `${action} withdrawal ${id}`);
        if (!stepUp.ok) {
          res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
          return;
        }

        const withdrawal =
          action === 'reject'
            ? resolveWithdrawalOutcome(db, {
                withdrawalId: id,
                outcome: 'failed',
                actorUserId: req.authUser!.id,
                failureReason:
                  typeof body.reason === 'string' && body.reason.trim()
                    ? body.reason.trim()
                    : 'Rejected by finance review',
              })
            : approveWithdrawalRequest(db, {
                withdrawalId: id,
                adminUserId: req.authUser!.id,
              });

        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'finance_admin',
          actionType: action === 'reject' ? 'withdrawal_rejected' : 'withdrawal_approved',
          targetType: 'withdrawal',
          targetId: withdrawal.payoutRef,
          summary: `${action === 'reject' ? 'Rejected' : 'Approved'} withdrawal ${withdrawal.payoutRef} (${withdrawal.currency} ${withdrawal.amountMinor})`,
          metadata: { status: withdrawal.status, ownerType: withdrawal.ownerType, ownerId: withdrawal.ownerId },
          confirmationUsed: true,
          ipAddress: getClientIp(req),
        });

        res.json({ withdrawal, auditLog });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to process withdrawal review.' });
      }
    }
  );

  app.post(
    '/api/admin/portal/withdrawals/:id/simulate-payout',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const outcome = body.outcome === 'failed' || body.outcome === 'fail' ? 'failed' : 'paid';
        const stepUp = await verifyAdminStepUp(db, req, body, `mark TEST withdrawal as ${outcome}`);
        if (!stepUp.ok) {
          res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
          return;
        }

        const row = db.raw.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(id) as any;
        if (!row) {
          res.status(404).json({ error: 'Withdrawal request not found.' });
          return;
        }
        if (row.is_test !== 1) {
          res.status(403).json({ error: 'Simulated payout resolution applies only to TEST payouts.' });
          return;
        }

        const withdrawal = resolveWithdrawalOutcome(db, {
          withdrawalId: id,
          outcome,
          actorUserId: req.authUser!.id,
          failureReason: typeof body.failureReason === 'string' ? body.failureReason : undefined,
        });

        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'finance_admin',
          actionType: outcome === 'paid' ? 'withdrawal_paid_test' : 'withdrawal_failed_reversal_test',
          targetType: 'withdrawal',
          targetId: withdrawal.payoutRef,
          summary: `Resolved TEST withdrawal ${withdrawal.payoutRef} as ${outcome}`,
          metadata: { status: withdrawal.status },
          confirmationUsed: true,
          ipAddress: getClientIp(req),
        });

        res.json({ withdrawal, auditLog });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to resolve simulated payout.' });
      }
    }
  );

  app.post(
    '/api/admin/portal/payout-accounts/:id/verify',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials', 'users:verify'),
    (req: AuthedPortalRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const status = body.status === 'rejected' ? 'rejected' : 'verified';
        const payoutAccount = verifyPayoutAccount(db, {
          payoutAccountId: id,
          status,
          note: typeof body.note === 'string' ? body.note : undefined,
        });

        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'finance_admin',
          actionType: 'payout_account_verification',
          targetType: 'payout_account',
          targetId: payoutAccount.id,
          summary: `Marked payout account ${payoutAccount.accountNumberMasked} as ${status}`,
          metadata: { ownerType: payoutAccount.ownerType, ownerId: payoutAccount.ownerId, status },
          ipAddress: getClientIp(req),
        });

        res.json({ payoutAccount, auditLog });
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
    '/api/admin/portal/refunds',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const stepUp = await verifyAdminStepUp(db, req, body, 'issue a tip refund');
        if (!stepUp.ok) {
          res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
          return;
        }

        const intentId = typeof body.intentId === 'string' ? body.intentId.trim() : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : 'Administrative refund';
        if (!intentId) {
          res.status(400).json({ error: 'intentId is required.' });
          return;
        }

        const refundResult = postTipRefund(db, {
          intentId,
          reason,
        });

        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'finance_admin',
          actionType: 'tip_refund_issued',
          targetType: 'payment_intent',
          targetId: intentId,
          summary: `Issued immutable ledger refund (${refundResult.reversalTransactionId}) for intent ${intentId}`,
          metadata: { reason, reversalTransactionId: refundResult.reversalTransactionId },
          confirmationUsed: true,
          ipAddress: getClientIp(req),
        });

        res.status(201).json({ ...refundResult, auditLog });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to process refund.' });
      }
    }
  );

  app.post(
    '/api/admin/portal/disputes',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      try {
        const body = req.body as Record<string, unknown>;
        const stepUp = await verifyAdminStepUp(db, req, body, 'open a dispute reserve');
        if (!stepUp.ok) {
          res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
          return;
        }

        const intentId = typeof body.intentId === 'string' ? body.intentId.trim() : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : 'Chargeback dispute';
        const dispute = openTipDispute(db, { intentId, reason });

        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'finance_admin',
          actionType: 'dispute_opened',
          targetType: 'dispute',
          targetId: dispute.id,
          summary: `Opened dispute ${dispute.transactionRef} (${dispute.currency} ${dispute.amountMinor})`,
          metadata: { reason },
          confirmationUsed: true,
          ipAddress: getClientIp(req),
        });

        res.status(201).json({ dispute, auditLog });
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
    '/api/admin/portal/disputes/:id',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = req.body as Record<string, unknown>;
        const outcome = body.outcome === 'lost' ? 'lost' : 'won';
        const stepUp = await verifyAdminStepUp(db, req, body, `resolve dispute as ${outcome}`);
        if (!stepUp.ok) {
          res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
          return;
        }

        const dispute = resolveTipDispute(db, {
          disputeId: id,
          outcome,
          resolutionNotes: typeof body.resolutionNotes === 'string' ? body.resolutionNotes : undefined,
        });

        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'finance_admin',
          actionType: 'dispute_resolved',
          targetType: 'dispute',
          targetId: dispute.id,
          summary: `Resolved dispute ${dispute.transactionRef} as ${outcome}`,
          metadata: { outcome },
          confirmationUsed: true,
          ipAddress: getClientIp(req),
        });

        res.json({ dispute, auditLog });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Unable to resolve dispute.' });
      }
    }
  );

  app.patch(
    '/api/admin/portal/financials/config',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage', 'creators:financials'),
    async (req: AuthedPortalRequest, res: Response) => {
      const body = req.body as Record<string, unknown>;
      const stepUp = await verifyAdminStepUp(db, req, body, 'update platform commission and tax settings');
      if (!stepUp.ok) {
        res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
        return;
      }

      const existing = getPlatformFinancialConfig(db);
      const commissionBps =
        typeof body.commissionBps === 'number' && Number.isInteger(body.commissionBps)
          ? body.commissionBps
          : existing.commissionBps;
      const taxBps =
        typeof body.taxBps === 'number' && Number.isInteger(body.taxBps)
          ? body.taxBps
          : existing.taxBps;

      if (commissionBps < 0 || commissionBps > 3000 || taxBps < 0 || taxBps > 2500) {
        res.status(400).json({ error: 'Commission (0–3000 bps) or tax (0–2500 bps) out of range.' });
        return;
      }

      const holdNewTipsPending =
        typeof body.holdNewTipsPending === 'boolean'
          ? body.holdNewTipsPending
          : existing.holdNewTipsPending;
      const requireAdminPayoutApproval =
        typeof body.requireAdminPayoutApproval === 'boolean'
          ? body.requireAdminPayoutApproval
          : existing.requireAdminPayoutApproval;
      const now = new Date().toISOString();

      db.raw
        .prepare(
          `UPDATE platform_financial_config
           SET commission_bps = ?, tax_bps = ?, hold_new_tips_pending = ?, require_admin_payout_approval = ?, updated_at = ?
           WHERE id = 'default'`
        )
        .run(
          commissionBps,
          taxBps,
          holdNewTipsPending ? 1 : 0,
          requireAdminPayoutApproval ? 1 : 0,
          now
        );

      const config = getPlatformFinancialConfig(db);
      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'finance_admin',
        actionType: 'financial_config_updated',
        targetType: 'platform_financial_config',
        targetId: 'default',
        summary: `Updated commission=${commissionBps}bps, tax=${taxBps}bps, holdPending=${holdNewTipsPending}, adminPayoutApproval=${requireAdminPayoutApproval}`,
        metadata: { commissionBps, taxBps, holdNewTipsPending, requireAdminPayoutApproval },
        confirmationUsed: true,
        ipAddress: getClientIp(req),
      });

      res.json({ config, auditLog });
    }
  );

  app.get(
    '/api/admin/portal/reconciliation',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:read', 'financials:manage', 'creators:financials'),
    (req: AuthedPortalRequest, res: Response) => {
      const reconciliation = runLedgerReconciliation(db);
      appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'finance_admin',
        actionType: 'reconciliation_executed',
        targetType: 'ledger',
        targetId: 'all',
        summary: `Ran ledger reconciliation: allBalanced=${reconciliation.allBalanced}, tx=${reconciliation.totalTransactions}`,
        metadata: {
          allBalanced: reconciliation.allBalanced,
          unbalancedTransactions: reconciliation.unbalancedTransactions,
          mismatches: reconciliation.balanceMismatches.length,
        },
        ipAddress: getClientIp(req),
      });
      res.json({ reconciliation });
    }
  );

  // 5. Content Management (Categories, Featured Creators, Featured Projects, Homepage Content, Moderation)
  app.get(
    '/api/admin/portal/content',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('content:manage', 'categories:manage', 'compliance:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const categories = (
        db.raw.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all() as any[]
      ).map(deps.mapCategoryRow);

      let creators = (
        db.raw.prepare('SELECT * FROM creators ORDER BY created_at DESC LIMIT 80').all() as any[]
      ).map(deps.mapCreatorRow);

      let projects = (
        db.raw.prepare('SELECT * FROM projects ORDER BY created_at DESC LIMIT 80').all() as any[]
      ).map(deps.mapProjectRow);

      const reports = (
        db.raw.prepare('SELECT * FROM moderation_reports ORDER BY created_at DESC LIMIT 80').all() as any[]
      ).map(deps.mapReportRow);

      if (q) {
        creators = creators.filter((c) =>
          [c.displayName, c.username, c.category].join(' ').toLowerCase().includes(q)
        );
        projects = projects.filter((p) =>
          [p.title, p.slug, p.creatorUsername].join(' ').toLowerCase().includes(q)
        );
      }

      const homepageRow = db.raw
        .prepare("SELECT * FROM homepage_content WHERE id = 'default'")
        .get() as Record<string, any> | undefined;

      res.json({
        categories,
        creators,
        projects,
        reports,
        homepageContent: homepageRow ? mapHomepageContentRow(homepageRow) : null,
      });
    }
  );

  app.patch(
    '/api/admin/portal/creators/:username/feature',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('content:manage', 'users:manage', 'compliance:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const username = normalizeUsername(String(req.params.username || ''));
      const existing = db.raw
        .prepare('SELECT * FROM creators WHERE username = ?')
        .get(username) as Record<string, any> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Creator profile not found.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const isFeatured =
        typeof body.isFeatured === 'boolean' ? (body.isFeatured ? 1 : 0) : existing.is_featured;
      const isTrending =
        typeof body.isTrending === 'boolean' ? (body.isTrending ? 1 : 0) : existing.is_trending;
      const isHidden =
        typeof body.isHidden === 'boolean' ? (body.isHidden ? 1 : 0) : existing.is_hidden;

      db.raw
        .prepare('UPDATE creators SET is_featured = ?, is_trending = ?, is_hidden = ? WHERE id = ?')
        .run(isFeatured, isTrending, isHidden, existing.id);

      const updated = db.raw
        .prepare('SELECT * FROM creators WHERE id = ?')
        .get(existing.id) as Record<string, any>;

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'content_moderator',
        actionType: 'creator_curation_updated',
        targetType: 'creator',
        targetId: username,
        summary: `Updated creator @${username}: featured=${isFeatured === 1}, trending=${isTrending === 1}, hidden=${isHidden === 1}`,
        metadata: { isFeatured: isFeatured === 1, isTrending: isTrending === 1, isHidden: isHidden === 1 },
        ipAddress: getClientIp(req),
      });

      res.json({ creator: deps.mapCreatorRow(updated), auditLog });
    }
  );

  app.patch(
    '/api/admin/portal/projects/:slug/feature',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('content:manage', 'compliance:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const existing = db.raw
        .prepare('SELECT * FROM projects WHERE slug = ?')
        .get(slug) as Record<string, any> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const isFeatured =
        typeof body.isFeatured === 'boolean' ? (body.isFeatured ? 1 : 0) : existing.is_featured;
      const isTrending =
        typeof body.isTrending === 'boolean' ? (body.isTrending ? 1 : 0) : existing.is_trending;
      const isHidden =
        typeof body.isHidden === 'boolean' ? (body.isHidden ? 1 : 0) : existing.is_hidden;

      db.raw
        .prepare('UPDATE projects SET is_featured = ?, is_trending = ?, is_hidden = ?, updated_at = ? WHERE id = ?')
        .run(isFeatured, isTrending, isHidden, new Date().toISOString(), existing.id);

      const updated = db.raw
        .prepare('SELECT * FROM projects WHERE id = ?')
        .get(existing.id) as Record<string, any>;

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'content_moderator',
        actionType: 'project_curation_updated',
        targetType: 'project',
        targetId: slug,
        summary: `Updated project ${slug}: featured=${isFeatured === 1}, trending=${isTrending === 1}, hidden=${isHidden === 1}`,
        metadata: { isFeatured: isFeatured === 1, isTrending: isTrending === 1, isHidden: isHidden === 1 },
        ipAddress: getClientIp(req),
      });

      res.json({ project: deps.mapProjectRow(updated), auditLog });
    }
  );

  app.patch(
    '/api/admin/portal/content/homepage',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('content:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const body = req.body as Record<string, unknown>;
      const existing = db.raw
        .prepare("SELECT * FROM homepage_content WHERE id = 'default'")
        .get() as Record<string, any>;

      const heroKicker =
        typeof body.heroKicker === 'string' && body.heroKicker.trim()
          ? body.heroKicker.trim().slice(0, 80)
          : existing.hero_kicker;
      const heroHeadline =
        typeof body.heroHeadline === 'string' && body.heroHeadline.trim()
          ? body.heroHeadline.trim().slice(0, 140)
          : existing.hero_headline;
      const heroSubheadline =
        typeof body.heroSubheadline === 'string' && body.heroSubheadline.trim()
          ? body.heroSubheadline.trim().slice(0, 280)
          : existing.hero_subheadline;
      const primaryCtaLabel =
        typeof body.primaryCtaLabel === 'string' && body.primaryCtaLabel.trim()
          ? body.primaryCtaLabel.trim().slice(0, 50)
          : existing.primary_cta_label;
      const secondaryCtaLabel =
        typeof body.secondaryCtaLabel === 'string' && body.secondaryCtaLabel.trim()
          ? body.secondaryCtaLabel.trim().slice(0, 50)
          : existing.secondary_cta_label;
      const whyHeadline =
        typeof body.whyHeadline === 'string' && body.whyHeadline.trim()
          ? body.whyHeadline.trim().slice(0, 120)
          : existing.why_headline;
      const becomeCreatorHeadline =
        typeof body.becomeCreatorHeadline === 'string' && body.becomeCreatorHeadline.trim()
          ? body.becomeCreatorHeadline.trim().slice(0, 120)
          : existing.become_creator_headline;
      const announcementBanner =
        body.announcementBanner === null || body.announcementBanner === ''
          ? null
          : typeof body.announcementBanner === 'string'
          ? body.announcementBanner.trim().slice(0, 220)
          : existing.announcement_banner;
      const now = new Date().toISOString();

      db.raw
        .prepare(
          `UPDATE homepage_content
           SET hero_kicker = ?, hero_headline = ?, hero_subheadline = ?,
               primary_cta_label = ?, secondary_cta_label = ?,
               why_headline = ?, become_creator_headline = ?,
               announcement_banner = ?, updated_by_user_id = ?, updated_at = ?
           WHERE id = 'default'`
        )
        .run(
          heroKicker,
          heroHeadline,
          heroSubheadline,
          primaryCtaLabel,
          secondaryCtaLabel,
          whyHeadline,
          becomeCreatorHeadline,
          announcementBanner,
          req.authUser!.id,
          now
        );

      const updated = db.raw
        .prepare("SELECT * FROM homepage_content WHERE id = 'default'")
        .get() as Record<string, any>;

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'content_moderator',
        actionType: 'homepage_content_updated',
        targetType: 'homepage_content',
        targetId: 'default',
        summary: `Updated homepage editorial content (${heroHeadline})`,
        metadata: { heroHeadline, announcementBanner },
        ipAddress: getClientIp(req),
      });

      res.json({ content: mapHomepageContentRow(updated), auditLog });
    }
  );

  app.patch(
    '/api/admin/portal/reports/:reportId',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('compliance:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const reportId = String(req.params.reportId || '').trim();
      const existing = db.raw
        .prepare('SELECT * FROM moderation_reports WHERE id = ?')
        .get(reportId) as Record<string, any> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Moderation report not found.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const validStatuses = ['open', 'under_review', 'resolved_action_taken', 'dismissed'];
      const status =
        typeof body.status === 'string' && validStatuses.includes(body.status)
          ? body.status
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

      const updated = db.raw
        .prepare('SELECT * FROM moderation_reports WHERE id = ?')
        .get(reportId) as Record<string, any>;

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'compliance_admin',
        actionType: 'moderation_report_updated',
        targetType: existing.target_type,
        targetId: existing.target_id,
        summary: `Updated moderation report ${reportId} to ${status}`,
        metadata: { status, hideTarget: body.hideTarget ?? null },
        ipAddress: getClientIp(req),
      });

      res.json({ report: deps.mapReportRow(updated), auditLog });
    }
  );

  // 6. Immutable Audit Logs & Security Logs (Search, Filter, Pagination, Chain Verification)
  app.get(
    '/api/admin/portal/audit-logs',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('audit_logs:read', 'security_logs:read'),
    (req: AuthedPortalRequest, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const actionType = typeof req.query.actionType === 'string' ? req.query.actionType.trim() : 'all';
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 20));

      const conditions: string[] = [];
      const args: Array<string | number> = [];

      if (actionType !== 'all') {
        conditions.push('action_type = ?');
        args.push(actionType);
      }
      if (q) {
        const pattern = `%${q}%`;
        conditions.push(
          '(LOWER(actor_username) LIKE ? OR LOWER(action_type) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(target_id) LIKE ?)'
        );
        args.push(pattern, pattern, pattern, pattern);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const total = (
        db.raw
          .prepare(`SELECT COUNT(*) as cnt FROM admin_audit_logs ${whereSql}`)
          .get(...args) as { cnt: number }
      ).cnt;
      const offset = (page - 1) * limit;

      const rows = db.raw
        .prepare(
          `SELECT * FROM admin_audit_logs ${whereSql} ORDER BY rowid DESC LIMIT ? OFFSET ?`
        )
        .all(...args, limit, offset) as Array<Record<string, any>>;

      const securityRows = (
        db.raw
          .prepare('SELECT * FROM security_events ORDER BY created_at DESC LIMIT 60')
          .all() as Array<Record<string, any>>
      ).map((r) => ({
        id: r.id,
        userId: r.user_id,
        eventType: r.event_type,
        outcome: r.outcome,
        ipAddress: r.ip_address,
        detail: r.detail,
        createdAt: r.created_at,
      }));

      res.json({
        auditLogs: rows.map(mapAuditRow),
        chainValid: verifyAuditLogChain(db),
        securityEvents: securityRows,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      });
    }
  );

  // 7. Authorized Operational & Financial Report Exports (Strictly Logged!)
  app.get(
    '/api/admin/portal/exports/:reportType',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('reports:export'),
    (req: AuthedPortalRequest, res: Response) => {
      const reportType = String(req.params.reportType || '').trim();
      const format = req.query.format === 'json' ? 'json' : 'csv';
      const user = req.authUser!;

      if (!['financial', 'operations', 'audit'].includes(reportType)) {
        res.status(400).json({ error: 'Report type must be financial, operations, or audit.' });
        return;
      }

      if (
        reportType === 'financial' &&
        !user.adminPermissions.includes('financials:read') &&
        !user.adminPermissions.includes('financials:manage') &&
        !user.adminPermissions.includes('creators:financials')
      ) {
        res.status(403).json({ error: 'Financial read permission is required for financial exports.' });
        return;
      }

      if (
        reportType === 'audit' &&
        !user.adminPermissions.includes('audit_logs:read') &&
        !user.adminPermissions.includes('security_logs:read')
      ) {
        res.status(403).json({ error: 'Audit log permission is required for audit exports.' });
        return;
      }

      const generatedAt = new Date().toISOString();

      logSecurityEvent(db, {
        userId: user.id,
        eventType: 'admin_report_exported',
        outcome: 'success',
        ipAddress: getClientIp(req),
        detail: `Exported ${reportType} report (${format})`,
      });

      const auditLog = appendAdminAuditLog(db, {
        actorUserId: user.id,
        actorUsername: user.username,
        actorRole: user.adminRole || 'administrator',
        actionType: 'report_exported',
        targetType: 'report_export',
        targetId: `${reportType}:${format}`,
        summary: `Exported ${reportType} report in ${format.toUpperCase()} format`,
        metadata: { reportType, format, generatedAt },
        ipAddress: getClientIp(req),
      });

      if (reportType === 'financial') {
        const intents = db.raw
          .prepare('SELECT * FROM payment_intents ORDER BY created_at DESC LIMIT 1000')
          .all() as any[];
        const mapped = intents.map((r) => mapIntentRow(r));

        if (format === 'json') {
          res.json({ reportType, generatedAt, auditLogId: auditLog.id, records: mapped });
          return;
        }

        const header = [
          'TransactionRef',
          'Environment',
          'CreatorUsername',
          'OrganisationId',
          'Currency',
          'GrossMinor',
          'ProviderFeeMinor',
          'CommissionMinor',
          'TaxMinor',
          'CreatorNetMinor',
          'Status',
          'CreatedAt',
        ].join(',');
        const lines = mapped.map((t) =>
          [
            t.transactionRef,
            t.environment,
            t.creatorUsername,
            t.organisationId || '',
            t.currency,
            t.grossAmountMinor,
            t.providerFeeMinor,
            t.platformCommissionMinor,
            t.taxMinor,
            t.creatorNetMinor,
            t.status,
            t.createdAt,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="tipstars-financial-report.csv"');
        res.send([header, ...lines].join('\n'));
        return;
      }

      if (reportType === 'audit') {
        const rows = db.raw
          .prepare('SELECT * FROM admin_audit_logs ORDER BY rowid DESC LIMIT 1000')
          .all() as Array<Record<string, any>>;
        const mapped = rows.map(mapAuditRow);
        if (format === 'json') {
          res.json({ reportType, generatedAt, chainValid: verifyAuditLogChain(db), records: mapped });
          return;
        }
        const header = [
          'Id',
          'ActorUsername',
          'ActorRole',
          'ActionType',
          'TargetType',
          'TargetId',
          'Summary',
          'ConfirmationUsed',
          'EntryHash',
          'CreatedAt',
        ].join(',');
        const lines = mapped.map((a) =>
          [
            a.id,
            a.actorUsername,
            a.actorRole,
            a.actionType,
            a.targetType,
            a.targetId,
            a.summary,
            a.confirmationUsed,
            a.entryHash,
            a.createdAt,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="tipstars-audit-log.csv"');
        res.send([header, ...lines].join('\n'));
        return;
      }

      // Operations & Moderation report (no PII emails exposed)
      const reports = (
        db.raw.prepare('SELECT * FROM moderation_reports ORDER BY created_at DESC LIMIT 500').all() as any[]
      ).map(deps.mapReportRow);
      if (format === 'json') {
        res.json({ reportType, generatedAt, auditLogId: auditLog.id, records: reports });
        return;
      }
      const header = [
        'ReportId',
        'TargetType',
        'TargetId',
        'Reason',
        'Status',
        'ReporterLabel',
        'CreatedAt',
      ].join(',');
      const lines = reports.map((r) =>
        [r.id, r.targetType, r.targetId, r.reason, r.status, r.reporterLabel, r.createdAt]
          .map(escapeCsvCell)
          .join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="tipstars-operations-report.csv"');
      res.send([header, ...lines].join('\n'));
    }
  );

  // ==========================================================================
  // 8. PHASE 7: INTERNATIONAL CURRENCIES, PROVIDER RECONCILIATION & COMPLIANCE
  // ==========================================================================

  app.get(
    '/api/admin/portal/currencies',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:read', 'financials:manage', 'creators:financials'),
    (_req: AuthedPortalRequest, res: Response) => {
      const currencies = listCurrencyConfigs(db, true);
      res.json({
        defaultCurrency: currencies.find((c) => c.isInitialDefault)?.code || 'NGN',
        currencies,
      });
    }
  );

  app.put(
    '/api/admin/portal/currencies/:code',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:manage'),
    async (req: AuthedPortalRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const code = String(req.params.code || '').trim().toUpperCase();
      const stepUp = await verifyAdminStepUp(db, req, body, `configure currency ${code}`);
      if (!stepUp.ok) {
        res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
        return;
      }
      try {
        const updated = upsertCurrencyConfig(db, {
          code,
          name: typeof body.name === 'string' ? body.name : undefined,
          symbol: typeof body.symbol === 'string' ? body.symbol : undefined,
          minorUnitName: typeof body.minorUnitName === 'string' ? body.minorUnitName : undefined,
          minorUnitsPerMajor:
            typeof body.minorUnitsPerMajor === 'number' ? body.minorUnitsPerMajor : undefined,
          isEnabled: typeof body.isEnabled === 'boolean' ? body.isEnabled : undefined,
          minTipMinor: typeof body.minTipMinor === 'number' ? body.minTipMinor : undefined,
          maxTipMinor: typeof body.maxTipMinor === 'number' ? body.maxTipMinor : undefined,
          minWithdrawalMinor:
            typeof body.minWithdrawalMinor === 'number' ? body.minWithdrawalMinor : undefined,
          presetMinorAmounts: Array.isArray(body.presetMinorAmounts)
            ? body.presetMinorAmounts.map(Number)
            : undefined,
          supportedProviders: Array.isArray(body.supportedProviders)
            ? (body.supportedProviders as any)
            : undefined,
          allowedCountries: Array.isArray(body.allowedCountries)
            ? body.allowedCountries.map(String)
            : undefined,
          unitsPerUsd: typeof body.unitsPerUsd === 'number' ? body.unitsPerUsd : undefined,
          fxConversionFeeBps:
            typeof body.fxConversionFeeBps === 'number' ? body.fxConversionFeeBps : undefined,
        });
        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'administrator',
          actionType: 'currency_config_updated',
          targetType: 'currency',
          targetId: updated.code,
          summary: `Configured currency ${updated.code} (enabled=${updated.isEnabled}, unitsPerUsd=${updated.unitsPerUsd}, fxFeeBps=${updated.fxConversionFeeBps})`,
          metadata: updated as unknown as Record<string, unknown>,
          confirmationUsed: true,
          ipAddress: getClientIp(req),
        });
        res.json({ currency: updated, auditLog });
      } catch (err) {
        if (err instanceof PaymentDomainError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update currency.' });
      }
    }
  );

  app.get(
    '/api/admin/portal/providers/reconcile',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('financials:read', 'financials:manage', 'creators:financials'),
    async (_req: AuthedPortalRequest, res: Response) => {
      const results = await reconcileAllProviders(db);
      res.json({
        results,
        providers: listProviderCapabilities(db),
        payoutProviders: listPayoutProviderCapabilities(db),
      });
    }
  );

  app.get(
    '/api/admin/portal/compliance',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('compliance:manage', 'users:verify', 'security_logs:read'),
    (req: AuthedPortalRequest, res: Response) => {
      const statusFilter = typeof req.query.alertStatus === 'string' ? req.query.alertStatus : 'all';
      res.json({
        rules: getComplianceRulesConfig(db),
        profiles: listComplianceProfiles(db, 120),
        alerts: listComplianceAlerts(db, statusFilter, 120),
        retentionReport: getDataProtectionAndRetentionReport(db),
      });
    }
  );

  app.patch(
    '/api/admin/portal/compliance/rules',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('compliance:manage'),
    async (req: AuthedPortalRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const stepUp = await verifyAdminStepUp(db, req, body, 'update compliance rules');
      if (!stepUp.ok) {
        res.status(stepUp.status).json({ code: stepUp.code, error: stepUp.error });
        return;
      }
      const updated = updateComplianceRulesConfig(
        db,
        body as Record<string, any>,
        req.authUser!.id
      );
      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'administrator',
        actionType: 'compliance_rules_updated',
        targetType: 'compliance_rules',
        targetId: 'default',
        summary: `Updated compliance controls (blocked=${updated.blockedCountries.join(',')}, velocity1h=${updated.fraudVelocityMaxTips1h}, requireKyc=${updated.requireKycForLivePayouts})`,
        metadata: updated as unknown as Record<string, unknown>,
        confirmationUsed: true,
        ipAddress: getClientIp(req),
      });
      res.json({ rules: updated, auditLog });
    }
  );

  app.post(
    '/api/admin/portal/compliance/profiles/:id/review',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('compliance:manage', 'users:verify'),
    (req: AuthedPortalRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const body = (req.body || {}) as Record<string, unknown>;
      try {
        const profile = reviewKycKybProfile(db, {
          profileId: id,
          reviewerUserId: req.authUser!.id,
          kycStatus: typeof body.kycStatus === 'string' ? (body.kycStatus as any) : undefined,
          kybStatus: typeof body.kybStatus === 'string' ? (body.kybStatus as any) : undefined,
          sanctionsStatus:
            typeof body.sanctionsStatus === 'string' ? (body.sanctionsStatus as any) : undefined,
          amlRiskLevel:
            typeof body.amlRiskLevel === 'string' ? (body.amlRiskLevel as any) : undefined,
          tier: typeof body.tier === 'string' ? (body.tier as any) : undefined,
          reviewNotes: typeof body.reviewNotes === 'string' ? body.reviewNotes : undefined,
        });
        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'administrator',
          actionType: 'compliance_profile_reviewed',
          targetType: 'compliance_profile',
          targetId: profile.id,
          summary: `Reviewed compliance profile ${profile.subjectType}:${profile.subjectId} (kyc=${profile.kycStatus}, kyb=${profile.kybStatus}, sanctions=${profile.sanctionsStatus})`,
          metadata: {
            kycStatus: profile.kycStatus,
            kybStatus: profile.kybStatus,
            sanctionsStatus: profile.sanctionsStatus,
            amlRiskLevel: profile.amlRiskLevel,
          },
          ipAddress: getClientIp(req),
        });
        res.json({ profile, auditLog });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Compliance profile not found.' });
      }
    }
  );

  app.post(
    '/api/admin/portal/compliance/screen',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('compliance:manage', 'users:verify'),
    (req: AuthedPortalRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const subjectType = body.subjectType === 'organisation' ? 'organisation' : 'user';
      const subjectId = typeof body.subjectId === 'string' ? body.subjectId.trim() : '';
      const legalName = typeof body.legalName === 'string' ? body.legalName.trim() : '';
      const country = typeof body.country === 'string' ? body.country.trim() : '';
      if (!subjectId || !legalName) {
        res.status(400).json({ error: 'subjectId and legalName are required.' });
        return;
      }
      const profile = runSanctionsScreening(db, {
        subjectType,
        subjectId,
        legalName,
        country,
      });
      const auditLog = appendAdminAuditLog(db, {
        actorUserId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.adminRole || 'administrator',
        actionType: 'sanctions_screening_run',
        targetType: subjectType,
        targetId: subjectId,
        summary: `Executed sanctions screening for ${subjectType}:${subjectId} -> ${profile.sanctionsStatus}`,
        metadata: { sanctionsStatus: profile.sanctionsStatus, country: profile.country },
        ipAddress: getClientIp(req),
      });
      res.json({ profile, auditLog });
    }
  );

  app.patch(
    '/api/admin/portal/compliance/alerts/:id',
    deps.requireAuth,
    requireAdminMfaAndAnyPermission('compliance:manage'),
    (req: AuthedPortalRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const body = (req.body || {}) as Record<string, unknown>;
      const status =
        body.status === 'cleared' || body.status === 'blocked' ? body.status : 'reviewing';
      try {
        const alert = resolveComplianceAlert(db, {
          alertId: id,
          status,
          resolutionNotes: typeof body.resolutionNotes === 'string' ? body.resolutionNotes : undefined,
          reviewerUserId: req.authUser!.id,
        });
        const auditLog = appendAdminAuditLog(db, {
          actorUserId: req.authUser!.id,
          actorUsername: req.authUser!.username,
          actorRole: req.authUser!.adminRole || 'administrator',
          actionType: 'compliance_alert_resolved',
          targetType: 'compliance_alert',
          targetId: alert.id,
          summary: `Updated compliance alert ${alert.id} (${alert.alertType}) to ${alert.status}`,
          metadata: { status: alert.status },
          ipAddress: getClientIp(req),
        });
        res.json({ alert, auditLog });
      } catch (err) {
        res.status(404).json({ error: err instanceof Error ? err.message : 'Compliance alert not found.' });
      }
    }
  );
}
