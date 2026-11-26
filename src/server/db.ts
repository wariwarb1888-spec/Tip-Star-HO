import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TIPSTARS_CATEGORIES,
  MIN_WITHDRAWAL_MINOR,
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from '../types/tipstars.ts';

export interface TipstarsDb {
  raw: DatabaseSync;
  uploadDir: string;
  close: () => void;
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function openTipstarsDb(dbPath?: string): TipstarsDb {
  const targetPath = dbPath || path.resolve(process.cwd(), 'data', 'tipstars.sqlite');
  const baseDataDir =
    targetPath === ':memory:'
      ? path.resolve(process.cwd(), 'data', 'test-uploads')
      : path.dirname(targetPath);

  if (!fs.existsSync(baseDataDir)) {
    fs.mkdirSync(baseDataDir, { recursive: true });
  }

  const uploadDir = path.join(baseDataDir, 'uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      country TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK (account_type IN ('supporter', 'creator', 'organisation', 'administrator')),
      admin_role TEXT,
      admin_permissions TEXT NOT NULL DEFAULT '[]',
      email_verified INTEGER NOT NULL DEFAULT 0,
      google_uid TEXT UNIQUE,
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      mfa_secret TEXT,
      mfa_backup_hashes TEXT NOT NULL DEFAULT '[]',
      terms_accepted_at TEXT NOT NULL,
      privacy_accepted_at TEXT NOT NULL,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deletion_requested')),
      suspended_at TEXT,
      suspension_reason TEXT,
      suspended_by_user_id TEXT,
      deletion_requested_at TEXT,
      deletion_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      product_updates_email INTEGER NOT NULL DEFAULT 0,
      creator_digest_email INTEGER NOT NULL DEFAULT 1,
      security_alerts_email INTEGER NOT NULL DEFAULT 1,
      in_app_tips INTEGER NOT NULL DEFAULT 1,
      in_app_project_updates INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS auth_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'password_reset', 'account_recovery', 'mfa_challenge')),
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_events (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      event_type TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'blocked')),
      ip_address TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      short_label TEXT NOT NULL,
      description TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
      country TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'community-development',
      website TEXT,
      avatar_url TEXT,
      cover_image_url TEXT,
      is_verified INTEGER NOT NULL DEFAULT 1,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organisation_members (
      org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      member_role TEXT NOT NULL CHECK (member_role IN ('owner', 'manager', 'member')),
      added_at TEXT NOT NULL,
      PRIMARY KEY (org_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS creators (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      cover_image_url TEXT,
      bio TEXT NOT NULL,
      country TEXT,
      location TEXT,
      category TEXT NOT NULL,
      portfolio_json TEXT NOT NULL DEFAULT '[]',
      social_links_json TEXT NOT NULL DEFAULT '{}',
      support_message TEXT,
      support_enabled INTEGER NOT NULL DEFAULT 1,
      public_support_activity_enabled INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_trending INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
      creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
      organisation_id TEXT REFERENCES organisations(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'archived')),
      images_json TEXT NOT NULL DEFAULT '[]',
      updates_json TEXT NOT NULL DEFAULT '[]',
      public_support_activity_permitted INTEGER NOT NULL DEFAULT 0,
      public_support_activity_json TEXT NOT NULL DEFAULT '[]',
      is_trending INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS moderation_reports (
      id TEXT PRIMARY KEY,
      reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reporter_label TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK (target_type IN ('creator', 'project')),
      target_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved_action_taken', 'dismissed')),
      resolution_notes TEXT,
      reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_inquiries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      topic TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Non-destructive column migrations for existing Phase 2 databases
  ensureColumn(db, 'creators', 'cover_image_url', 'TEXT');
  ensureColumn(db, 'creators', 'country', 'TEXT');
  ensureColumn(db, 'creators', 'support_message', 'TEXT');
  ensureColumn(db, 'creators', 'support_enabled', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'creators', 'is_hidden', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn(db, 'projects', 'organisation_id', 'TEXT');
  ensureColumn(db, 'projects', 'status', "TEXT NOT NULL DEFAULT 'published'");
  ensureColumn(db, 'projects', 'is_hidden', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'projects', 'updated_at', 'TEXT');

  ensureColumn(db, 'organisations', 'category', "TEXT NOT NULL DEFAULT 'community-development'");
  ensureColumn(db, 'organisations', 'website', 'TEXT');
  ensureColumn(db, 'organisations', 'avatar_url', 'TEXT');
  ensureColumn(db, 'organisations', 'cover_image_url', 'TEXT');
  ensureColumn(db, 'organisations', 'is_verified', 'INTEGER NOT NULL DEFAULT 1');

  // Seed official configurable categories once if empty
  const catCount = (db.prepare('SELECT COUNT(*) as cnt FROM categories').get() as { cnt: number }).cnt;
  if (catCount === 0) {
    const now = new Date().toISOString();
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO categories (id, slug, name, short_label, description, is_active, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const cat of DEFAULT_TIPSTARS_CATEGORIES) {
      stmt.run(
        cat.id,
        cat.slug,
        cat.name,
        cat.shortLabel,
        cat.description,
        cat.isActive ? 1 : 0,
        cat.sortOrder,
        now
      );
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS platform_financial_config (
      id TEXT PRIMARY KEY,
      commission_bps INTEGER NOT NULL DEFAULT 500,
      tax_bps INTEGER NOT NULL DEFAULT 0,
      hold_new_tips_pending INTEGER NOT NULL DEFAULT 0,
      live_processing_approved INTEGER NOT NULL DEFAULT 0,
      compliance_verified INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recurring_mandates (
      id TEXT PRIMARY KEY,
      supporter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
      project_slug TEXT,
      provider TEXT NOT NULL,
      currency TEXT NOT NULL,
      gross_amount_minor INTEGER NOT NULL CHECK (gross_amount_minor > 0),
      frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly')),
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
      is_test INTEGER NOT NULL DEFAULT 1,
      next_billing_at TEXT NOT NULL,
      last_billed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_intents (
      id TEXT PRIMARY KEY,
      transaction_ref TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL UNIQUE,
      environment TEXT NOT NULL DEFAULT 'TEST' CHECK (environment IN ('TEST', 'LIVE')),
      is_test INTEGER NOT NULL DEFAULT 1,
      creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
      project_slug TEXT,
      supporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      supporter_display_name TEXT NOT NULL,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      frequency TEXT NOT NULL DEFAULT 'one_time' CHECK (frequency IN ('one_time', 'monthly')),
      mandate_id TEXT REFERENCES recurring_mandates(id) ON DELETE SET NULL,
      currency TEXT NOT NULL,
      gross_amount_minor INTEGER NOT NULL CHECK (gross_amount_minor > 0),
      provider_fee_minor INTEGER NOT NULL CHECK (provider_fee_minor >= 0),
      platform_commission_minor INTEGER NOT NULL CHECK (platform_commission_minor >= 0),
      tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0),
      creator_net_minor INTEGER NOT NULL CHECK (creator_net_minor > 0),
      status TEXT NOT NULL DEFAULT 'requires_payment' CHECK (status IN ('requires_payment', 'processing', 'succeeded', 'failed', 'refunded', 'disputed')),
      failure_reason TEXT,
      verified_with_provider INTEGER NOT NULL DEFAULT 0,
      receipt_access_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      settled_at TEXT
    );

    CREATE TABLE IF NOT EXISTS provider_event_logs (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      event_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      provider_reference TEXT,
      signature_verified INTEGER NOT NULL DEFAULT 0,
      processing_status TEXT NOT NULL CHECK (processing_status IN ('processed', 'duplicate_rejected', 'signature_rejected', 'ignored', 'failed')),
      payload_hash TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (provider, event_id)
    );

    CREATE TABLE IF NOT EXISTS ledger_transactions (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('tip_settlement', 'tip_refund', 'dispute_reserve', 'dispute_release', 'dispute_loss_reversal', 'pending_clear', 'creator_withdrawal', 'withdrawal_hold', 'withdrawal_failed_reversal')),
      currency TEXT NOT NULL,
      creator_username TEXT,
      organisation_id TEXT,
      intent_id TEXT REFERENCES payment_intents(id) ON DELETE RESTRICT,
      reverses_transaction_id TEXT REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
      description TEXT NOT NULL,
      is_test INTEGER NOT NULL DEFAULT 1,
      total_debit_minor INTEGER NOT NULL CHECK (total_debit_minor > 0),
      total_credit_minor INTEGER NOT NULL CHECK (total_credit_minor > 0),
      created_at TEXT NOT NULL,
      CHECK (total_debit_minor = total_credit_minor)
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
      account_code TEXT NOT NULL,
      currency TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON ledger_entries(account_code, currency);

    CREATE TABLE IF NOT EXISTS creator_balances (
      creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
      currency TEXT NOT NULL,
      pending_minor INTEGER NOT NULL DEFAULT 0 CHECK (pending_minor >= 0),
      available_minor INTEGER NOT NULL DEFAULT 0 CHECK (available_minor >= 0),
      reserved_minor INTEGER NOT NULL DEFAULT 0 CHECK (reserved_minor >= 0),
      payout_hold_minor INTEGER NOT NULL DEFAULT 0 CHECK (payout_hold_minor >= 0),
      withdrawn_minor INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn_minor >= 0),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (creator_username, currency)
    );

    CREATE TABLE IF NOT EXISTS organisation_balances (
      org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      currency TEXT NOT NULL,
      pending_minor INTEGER NOT NULL DEFAULT 0 CHECK (pending_minor >= 0),
      available_minor INTEGER NOT NULL DEFAULT 0 CHECK (available_minor >= 0),
      reserved_minor INTEGER NOT NULL DEFAULT 0 CHECK (reserved_minor >= 0),
      payout_hold_minor INTEGER NOT NULL DEFAULT 0 CHECK (payout_hold_minor >= 0),
      withdrawn_minor INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn_minor >= 0),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (org_id, currency)
    );

    CREATE TABLE IF NOT EXISTS tip_receipts (
      id TEXT PRIMARY KEY,
      receipt_number TEXT NOT NULL UNIQUE,
      transaction_ref TEXT NOT NULL UNIQUE,
      intent_id TEXT NOT NULL UNIQUE REFERENCES payment_intents(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_reference TEXT NOT NULL,
      is_test INTEGER NOT NULL DEFAULT 1,
      creator_username TEXT NOT NULL,
      creator_display_name TEXT NOT NULL,
      project_slug TEXT,
      supporter_name TEXT NOT NULL,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      frequency TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL,
      gross_amount_minor INTEGER NOT NULL,
      provider_fee_minor INTEGER NOT NULL,
      platform_commission_minor INTEGER NOT NULL,
      tax_minor INTEGER NOT NULL,
      creator_net_minor INTEGER NOT NULL,
      status TEXT NOT NULL,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      intent_id TEXT NOT NULL UNIQUE REFERENCES payment_intents(id) ON DELETE CASCADE,
      transaction_ref TEXT NOT NULL,
      creator_username TEXT NOT NULL,
      currency TEXT NOT NULL,
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost')),
      resolution_notes TEXT,
      is_test INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS creator_notifications (
      id TEXT PRIMARY KEY,
      creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('tip_received', 'tip_refunded', 'dispute_opened', 'dispute_resolved', 'payout_requested', 'payout_paid', 'payout_failed', 'payout_account_verified')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      transaction_ref TEXT,
      is_test INTEGER NOT NULL DEFAULT 1,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_creators (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, creator_username)
    );

    CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('tip_sent', 'receipt_issued', 'recurring_update', 'payout_update', 'security_alert')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      reference TEXT,
      is_test INTEGER NOT NULL DEFAULT 1,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payout_accounts (
      id TEXT PRIMARY KEY,
      owner_type TEXT NOT NULL CHECK (owner_type IN ('creator', 'organisation')),
      owner_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('simulated_test', 'paystack_transfer', 'flutterwave_transfer', 'international_wire')),
      account_type TEXT NOT NULL CHECK (account_type IN ('bank_transfer', 'mobile_money', 'international_bank')),
      currency TEXT NOT NULL,
      country TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      account_holder_name TEXT NOT NULL,
      account_number_last4 TEXT NOT NULL,
      account_number_masked TEXT NOT NULL,
      account_fingerprint TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected')),
      verification_note TEXT,
      verified_at TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_test INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_payout_accounts_owner ON payout_accounts(owner_type, owner_id);

    CREATE TABLE IF NOT EXISTS withdrawal_requests (
      id TEXT PRIMARY KEY,
      payout_ref TEXT NOT NULL UNIQUE,
      owner_type TEXT NOT NULL CHECK (owner_type IN ('creator', 'organisation')),
      owner_id TEXT NOT NULL,
      requested_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      payout_account_id TEXT NOT NULL REFERENCES payout_accounts(id) ON DELETE RESTRICT,
      currency TEXT NOT NULL,
      amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
      fee_minor INTEGER NOT NULL DEFAULT 0 CHECK (fee_minor >= 0),
      net_payout_minor INTEGER NOT NULL CHECK (net_payout_minor > 0),
      min_withdrawal_minor INTEGER NOT NULL CHECK (min_withdrawal_minor > 0),
      provider TEXT NOT NULL,
      provider_transfer_ref TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending_approval', 'approved', 'processing', 'paid', 'failed', 'cancelled')),
      requires_admin_approval INTEGER NOT NULL DEFAULT 1,
      approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      failure_reason TEXT,
      is_test INTEGER NOT NULL DEFAULT 1,
      ledger_hold_tx_id TEXT REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
      ledger_settle_tx_id TEXT REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      paid_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_owner ON withdrawal_requests(owner_type, owner_id, created_at DESC);
  `);

  // Non-destructive Phase 5 migrations for pre-existing Phase 4 databases
  ensureColumn(db, 'platform_financial_config', 'require_admin_payout_approval', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'platform_financial_config', 'payout_auto_approve_max_minor', 'INTEGER NOT NULL DEFAULT 50000');
  ensureColumn(db, 'payment_intents', 'organisation_id', 'TEXT');
  ensureColumn(db, 'ledger_transactions', 'organisation_id', 'TEXT');
  ensureColumn(db, 'creator_balances', 'payout_hold_minor', 'INTEGER NOT NULL DEFAULT 0');

  // Ensure existing Phase 4 ledger_transactions & creator_notifications accept Phase 5 payout types
  const ledgerSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ledger_transactions'")
    .get() as { sql?: string } | undefined;
  if (ledgerSchema?.sql && !ledgerSchema.sql.includes('withdrawal_hold')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE ledger_transactions_v5 (
          id TEXT PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          entry_type TEXT NOT NULL CHECK (entry_type IN ('tip_settlement', 'tip_refund', 'dispute_reserve', 'dispute_release', 'dispute_loss_reversal', 'pending_clear', 'creator_withdrawal', 'withdrawal_hold', 'withdrawal_failed_reversal')),
          currency TEXT NOT NULL,
          creator_username TEXT,
          organisation_id TEXT,
          intent_id TEXT REFERENCES payment_intents(id) ON DELETE RESTRICT,
          reverses_transaction_id TEXT REFERENCES ledger_transactions_v5(id) ON DELETE RESTRICT,
          description TEXT NOT NULL,
          is_test INTEGER NOT NULL DEFAULT 1,
          total_debit_minor INTEGER NOT NULL CHECK (total_debit_minor > 0),
          total_credit_minor INTEGER NOT NULL CHECK (total_credit_minor > 0),
          created_at TEXT NOT NULL,
          CHECK (total_debit_minor = total_credit_minor)
        );
        INSERT INTO ledger_transactions_v5 (id, reference, entry_type, currency, creator_username, organisation_id, intent_id, reverses_transaction_id, description, is_test, total_debit_minor, total_credit_minor, created_at)
        SELECT id, reference, entry_type, currency, creator_username, organisation_id, intent_id, reverses_transaction_id, description, is_test, total_debit_minor, total_credit_minor, created_at FROM ledger_transactions;
        DROP TABLE ledger_transactions;
        ALTER TABLE ledger_transactions_v5 RENAME TO ledger_transactions;
      `);
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const notifSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'creator_notifications'").get() as
    | { sql?: string }
    | undefined;
  if (notifSchema?.sql && !notifSchema.sql.includes('payout_requested')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE creator_notifications_v5 (
          id TEXT PRIMARY KEY,
          creator_username TEXT NOT NULL REFERENCES creators(username) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('tip_received', 'tip_refunded', 'dispute_opened', 'dispute_resolved', 'payout_requested', 'payout_paid', 'payout_failed', 'payout_account_verified')),
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          transaction_ref TEXT,
          is_test INTEGER NOT NULL DEFAULT 1,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        INSERT INTO creator_notifications_v5 SELECT * FROM creator_notifications;
        DROP TABLE creator_notifications;
        ALTER TABLE creator_notifications_v5 RENAME TO creator_notifications;
      `);
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Seed default platform financial config (5.00% commission, 0% tax default, TEST-only live gate)
  const configCount = (db.prepare('SELECT COUNT(*) as cnt FROM platform_financial_config').get() as { cnt: number }).cnt;
  if (configCount === 0) {
    db.prepare(
      `INSERT INTO platform_financial_config (id, commission_bps, tax_bps, hold_new_tips_pending, live_processing_approved, compliance_verified, require_admin_payout_approval, payout_auto_approve_max_minor, updated_at)
       VALUES ('default', 500, 0, 0, 0, 0, 1, 50000, ?)`
    ).run(new Date().toISOString());
  }

  // Non-destructive Phase 6 migrations for users, projects, homepage_content, and immutable admin_audit_logs
  ensureColumn(db, 'users', 'admin_role', 'TEXT');
  ensureColumn(db, 'users', 'suspended_at', 'TEXT');
  ensureColumn(db, 'users', 'suspension_reason', 'TEXT');
  ensureColumn(db, 'users', 'suspended_by_user_id', 'TEXT');
  ensureColumn(db, 'projects', 'is_featured', 'INTEGER NOT NULL DEFAULT 0');

  const usersSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  if (usersSchema?.sql && !usersSchema.sql.includes("'suspended'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE users_v6 (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT,
          country TEXT NOT NULL,
          account_type TEXT NOT NULL CHECK (account_type IN ('supporter', 'creator', 'organisation', 'administrator')),
          admin_role TEXT,
          admin_permissions TEXT NOT NULL DEFAULT '[]',
          email_verified INTEGER NOT NULL DEFAULT 0,
          google_uid TEXT UNIQUE,
          mfa_enabled INTEGER NOT NULL DEFAULT 0,
          mfa_secret TEXT,
          mfa_backup_hashes TEXT NOT NULL DEFAULT '[]',
          terms_accepted_at TEXT NOT NULL,
          privacy_accepted_at TEXT NOT NULL,
          account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deletion_requested')),
          suspended_at TEXT,
          suspension_reason TEXT,
          suspended_by_user_id TEXT,
          deletion_requested_at TEXT,
          deletion_reason TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO users_v6 (
          id, full_name, username, email, password_hash, country, account_type, admin_role,
          admin_permissions, email_verified, google_uid, mfa_enabled, mfa_secret, mfa_backup_hashes,
          terms_accepted_at, privacy_accepted_at, account_status, suspended_at, suspension_reason,
          suspended_by_user_id, deletion_requested_at, deletion_reason, created_at, updated_at
        )
        SELECT
          id, full_name, username, email, password_hash, country, account_type, admin_role,
          admin_permissions, email_verified, google_uid, mfa_enabled, mfa_secret, mfa_backup_hashes,
          terms_accepted_at, privacy_accepted_at, account_status, suspended_at, suspension_reason,
          suspended_by_user_id, deletion_requested_at, deletion_reason, created_at, updated_at
        FROM users;
        DROP TABLE users;
        ALTER TABLE users_v6 RENAME TO users;
      `);
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS homepage_content (
      id TEXT PRIMARY KEY,
      hero_kicker TEXT NOT NULL,
      hero_headline TEXT NOT NULL,
      hero_subheadline TEXT NOT NULL,
      primary_cta_label TEXT NOT NULL,
      secondary_cta_label TEXT NOT NULL,
      why_headline TEXT NOT NULL,
      become_creator_headline TEXT NOT NULL,
      announcement_banner TEXT,
      updated_by_user_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      actor_username TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      confirmation_used INTEGER NOT NULL DEFAULT 0,
      ip_address TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs(created_at DESC);

    -- Enforce database-level immutability on audit logs and financial ledger entries
    CREATE TRIGGER IF NOT EXISTS trg_admin_audit_logs_no_update
      BEFORE UPDATE ON admin_audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Immutable admin audit logs cannot be modified.');
      END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_audit_logs_no_delete
      BEFORE DELETE ON admin_audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Immutable admin audit logs cannot be deleted.');
      END;

    CREATE TRIGGER IF NOT EXISTS trg_ledger_tx_no_update
      BEFORE UPDATE ON ledger_transactions
      BEGIN
        SELECT RAISE(ABORT, 'Immutable ledger transactions cannot be modified.');
      END;

    CREATE TRIGGER IF NOT EXISTS trg_ledger_tx_no_delete
      BEFORE DELETE ON ledger_transactions
      BEGIN
        SELECT RAISE(ABORT, 'Immutable ledger transactions cannot be deleted.');
      END;

    CREATE TRIGGER IF NOT EXISTS trg_ledger_entries_no_update
      BEFORE UPDATE ON ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'Immutable ledger entries cannot be modified.');
      END;

    CREATE TRIGGER IF NOT EXISTS trg_ledger_entries_no_delete
      BEFORE DELETE ON ledger_entries
      BEGIN
        SELECT RAISE(ABORT, 'Immutable ledger entries cannot be deleted.');
      END;
  `);

  const homeContentCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM homepage_content').get() as { cnt: number }
  ).cnt;
  if (homeContentCount === 0) {
    db.prepare(
      `INSERT INTO homepage_content (
        id, hero_kicker, hero_headline, hero_subheadline, primary_cta_label, secondary_cta_label,
        why_headline, become_creator_headline, announcement_banner, updated_by_user_id, updated_at
      ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
    ).run(
      'Public Creator & Project Discovery',
      'See a Build You Believe In? Tip It.',
      'Discover remarkable people, support meaningful work and help great ideas move forward.',
      'Discover Creators',
      'Start Receiving Tips',
      'Why people use TIPSTARS',
      'Become a creator on TIPSTARS',
      new Date().toISOString()
    );
  }

  // ============================================================================
  // PHASE 7 & 8: INTERNATIONAL CURRENCIES, COMPLIANCE & MOBILE DEVICES
  // ============================================================================

  ensureColumn(db, 'payment_intents', 'display_currency', 'TEXT');
  ensureColumn(db, 'payment_intents', 'conversion_rate_applied', 'REAL');
  ensureColumn(db, 'payment_intents', 'conversion_fee_minor', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'payment_intents', 'supporter_country', 'TEXT');

  ensureColumn(db, 'tip_receipts', 'display_currency', 'TEXT');
  ensureColumn(db, 'tip_receipts', 'conversion_rate_applied', 'REAL');
  ensureColumn(db, 'tip_receipts', 'conversion_fee_minor', 'INTEGER NOT NULL DEFAULT 0');

  db.exec(`
    CREATE TABLE IF NOT EXISTS currency_configs (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      minor_unit_name TEXT NOT NULL,
      minor_units_per_major INTEGER NOT NULL DEFAULT 100,
      is_initial_default INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      min_tip_minor INTEGER NOT NULL,
      max_tip_minor INTEGER NOT NULL,
      min_withdrawal_minor INTEGER NOT NULL,
      preset_minor_json TEXT NOT NULL,
      supported_providers_json TEXT NOT NULL,
      allowed_countries_json TEXT NOT NULL DEFAULT '["GLOBAL"]',
      units_per_usd REAL NOT NULL,
      fx_conversion_fee_bps INTEGER NOT NULL DEFAULT 150,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS compliance_profiles (
      id TEXT PRIMARY KEY,
      subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'organisation')),
      subject_id TEXT NOT NULL,
      kyc_status TEXT NOT NULL DEFAULT 'unverified' CHECK (kyc_status IN ('unverified', 'pending', 'verified', 'rejected')),
      kyb_status TEXT NOT NULL DEFAULT 'not_applicable' CHECK (kyb_status IN ('not_applicable', 'unverified', 'pending', 'verified', 'rejected')),
      tier TEXT NOT NULL DEFAULT 'tier_0' CHECK (tier IN ('tier_0', 'tier_1_basic', 'tier_2_full')),
      country TEXT NOT NULL DEFAULT '',
      legal_name TEXT,
      registration_number TEXT,
      document_type TEXT,
      document_last4 TEXT,
      sanctions_status TEXT NOT NULL DEFAULT 'clear' CHECK (sanctions_status IN ('clear', 'pending', 'flagged', 'blocked')),
      sanctions_screened_at TEXT,
      aml_risk_level TEXT NOT NULL DEFAULT 'low' CHECK (aml_risk_level IN ('low', 'medium', 'high', 'blocked')),
      review_notes TEXT,
      reviewed_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (subject_type, subject_id)
    );

    CREATE TABLE IF NOT EXISTS compliance_rules_config (
      id TEXT PRIMARY KEY,
      blocked_countries_json TEXT NOT NULL DEFAULT '["KP","IR","SY","CU"]',
      restricted_countries_json TEXT NOT NULL DEFAULT '["BY","RU","VE"]',
      sanctions_screening_enabled INTEGER NOT NULL DEFAULT 1,
      aml_monitoring_enabled INTEGER NOT NULL DEFAULT 1,
      fraud_velocity_max_tips_1h INTEGER NOT NULL DEFAULT 25,
      aml_high_value_threshold_usd_minor INTEGER NOT NULL DEFAULT 100000,
      require_kyc_for_live_payouts INTEGER NOT NULL DEFAULT 1,
      require_kyb_for_org_live_payouts INTEGER NOT NULL DEFAULT 1,
      data_protection_mode TEXT NOT NULL DEFAULT 'gdpr_ndpr_strict',
      retention_days_transactions INTEGER NOT NULL DEFAULT 2555,
      retention_days_logs INTEGER NOT NULL DEFAULT 365,
      retention_days_deleted_accounts INTEGER NOT NULL DEFAULT 30,
      updated_by_user_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS compliance_alerts (
      id TEXT PRIMARY KEY,
      alert_type TEXT NOT NULL CHECK (alert_type IN ('sanctions_match', 'aml_high_value', 'fraud_velocity', 'blocked_country', 'kyc_required', 'kyb_required')),
      severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
      subject_type TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      currency TEXT,
      amount_minor INTEGER,
      country TEXT,
      summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'cleared', 'blocked')),
      resolution_notes TEXT,
      reviewed_by_user_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_compliance_alerts_status ON compliance_alerts(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS mobile_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
      device_label TEXT NOT NULL,
      push_token TEXT NOT NULL,
      app_version TEXT NOT NULL,
      biometric_ready INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, push_token)
    );

    DROP TABLE IF EXISTS ilands_event_logs;
    DROP TABLE IF EXISTS ilands_links;
    DROP TABLE IF EXISTS ilands_integration_config;
  `);

  const currencyCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM currency_configs').get() as { cnt: number }
  ).cnt;
  if (currencyCount === 0) {
    const now = new Date().toISOString();
    const unitsPerUsdMap: Record<CurrencyCode, number> = {
      NGN: 1600,
      USD: 1,
      GBP: 0.79,
      EUR: 0.92,
      KES: 129,
      GHS: 15.5,
      ZAR: 18.2,
    };
    const allowedCountriesMap: Record<CurrencyCode, string[]> = {
      NGN: ['NG', 'Nigeria', 'GLOBAL'],
      USD: ['GLOBAL'],
      GBP: ['GB', 'United Kingdom', 'GLOBAL'],
      EUR: ['EU', 'GLOBAL'],
      KES: ['KE', 'Kenya', 'GLOBAL'],
      GHS: ['GH', 'Ghana', 'GLOBAL'],
      ZAR: ['ZA', 'South Africa', 'GLOBAL'],
    };
    const insertCurr = db.prepare(
      `INSERT OR IGNORE INTO currency_configs
       (code, name, symbol, minor_unit_name, minor_units_per_major, is_initial_default, is_enabled, min_tip_minor, max_tip_minor, min_withdrawal_minor, preset_minor_json, supported_providers_json, allowed_countries_json, units_per_usd, fx_conversion_fee_bps, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 150, ?)`
    );
    const orderedCodes: CurrencyCode[] = ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS', 'ZAR'];
    for (const code of orderedCodes) {
      const cfg = SUPPORTED_CURRENCIES[code];
      insertCurr.run(
        cfg.code,
        cfg.name,
        cfg.symbol,
        cfg.minorUnitName,
        cfg.minorUnitsPerMajor,
        code === 'NGN' ? 1 : 0,
        cfg.minTipMinor,
        cfg.maxTipMinor,
        MIN_WITHDRAWAL_MINOR[code],
        JSON.stringify(cfg.presetMinorAmounts),
        JSON.stringify(cfg.supportedProviders),
        JSON.stringify(allowedCountriesMap[code]),
        unitsPerUsdMap[code],
        now
      );
    }
  }

  const complianceCfgCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM compliance_rules_config').get() as { cnt: number }
  ).cnt;
  if (complianceCfgCount === 0) {
    db.prepare(
      `INSERT INTO compliance_rules_config (id, updated_at) VALUES ('default', ?)`
    ).run(new Date().toISOString());
  }

  return {
    raw: db,
    uploadDir,
    close: () => db.close(),
  };
}
