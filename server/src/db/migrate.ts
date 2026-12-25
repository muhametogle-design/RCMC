import type pg from 'pg';
import { getOwnerPool } from './postgres.js';
import { runWorkflowMigrations } from './migrate-workflow.js';
import { runSecurityMigrations } from './migrate-security.js';
import { runHardeningMigrations } from './migrate-hardening.js';

export async function runMigrations(target?: pg.Pool): Promise<void> {
  const pool = target ?? getOwnerPool();

  await pool.query(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS courts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      code TEXT UNIQUE NOT NULL,
      name_so TEXT NOT NULL,
      name_en TEXT NOT NULL,
      court_level TEXT NOT NULL CHECK (court_level IN ('district_court', 'regional_court', 'court_of_appeal', 'supreme_court_external')),
      jurisdiction_scope TEXT NOT NULL CHECK (jurisdiction_scope IN ('regional', 'national_external')),
      controlled_by_regional_admin BOOLEAN NOT NULL DEFAULT TRUE,
      district TEXT NOT NULL,
      location TEXT NOT NULL,
      presiding_officer_demo TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'external_tracking_only')),
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT chk_supreme_court_external CHECK (
        (court_level = 'supreme_court_external' AND controlled_by_regional_admin = FALSE AND jurisdiction_scope = 'national_external')
        OR (court_level <> 'supreme_court_external' AND jurisdiction_scope = 'regional')
      )
    );

    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      full_name_so TEXT NOT NULL,
      full_name_en TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('system_admin', 'chief_justice', 'court_admin', 'judge', 'court_clerk', 'records_officer')),
      court_id UUID REFERENCES courts(id) ON DELETE SET NULL,
      password_hash TEXT NOT NULL,
      confidential_clearance BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      failed_login_attempts INT NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ NULL,
      last_login_at TIMESTAMPTZ NULL,
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);

    CREATE TABLE IF NOT EXISTS cases (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_number TEXT UNIQUE NOT NULL,
      title_so TEXT NOT NULL,
      title_en TEXT NOT NULL,
      case_type TEXT NOT NULL CHECK (case_type IN ('civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status')),
      court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      assigned_judge_id UUID REFERENCES users(id) ON DELETE SET NULL,
      filed_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      plaintiff_or_claimant_demo TEXT NOT NULL,
      defendant_or_respondent_demo TEXT NOT NULL,
      confidentiality_level TEXT NOT NULL DEFAULT 'public_record' CHECK (confidentiality_level IN ('public_record', 'restricted', 'confidential')),
      status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'active', 'scheduled', 'under_judgment', 'closed', 'appealed', 'archived')),
      filing_date DATE NOT NULL,
      summary_so TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      legal_notes TEXT NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_cases_court ON cases(court_id);
    CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
    CREATE INDEX IF NOT EXISTS idx_cases_confidentiality ON cases(confidentiality_level);

    CREATE TABLE IF NOT EXISTS case_confidential_access (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      granted_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      reason TEXT NOT NULL,
      granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ NULL,
      UNIQUE(case_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS digital_archives (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      archive_code TEXT UNIQUE NOT NULL,
      original_case_id UUID REFERENCES cases(id) ON DELETE SET NULL,
      original_case_number TEXT NOT NULL,
      court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      district TEXT NOT NULL,
      archive_year INT NOT NULL,
      volume_box_ref TEXT NOT NULL,
      shelf_location TEXT NOT NULL,
      title_so TEXT NOT NULL,
      title_en TEXT NOT NULL,
      confidentiality_level TEXT NOT NULL DEFAULT 'public_archive' CHECK (confidentiality_level IN ('public_archive', 'restricted_archive', 'confidential_archive')),
      retention_period TEXT NOT NULL DEFAULT '25_years' CHECK (retention_period IN ('permanent', '25_years', '10_years')),
      digitization_status TEXT NOT NULL DEFAULT 'digitized' CHECK (digitization_status IN ('digitized', 'indexed_only', 'pending_scan')),
      integrity_sha256 TEXT NULL,
      archived_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      notes_so TEXT NOT NULL,
      notes_en TEXT NOT NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS case_documents (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID REFERENCES cases(id) ON DELETE CASCADE,
      archive_id UUID REFERENCES digital_archives(id) ON DELETE SET NULL,
      title_so TEXT NOT NULL,
      title_en TEXT NOT NULL,
      document_type TEXT NOT NULL CHECK (document_type IN ('case_filing', 'evidence_record', 'hearing_minutes', 'judgment_order', 'appeal_submission', 'archival_scan', 'referral_package', 'other')),
      confidentiality_level TEXT NOT NULL DEFAULT 'public_record' CHECK (confidentiality_level IN ('public_record', 'restricted', 'confidential')),
      original_filename TEXT NOT NULL,
      stored_filename TEXT UNIQUE NOT NULL,
      mime_type TEXT NOT NULL,
      file_size_bytes BIGINT NOT NULL,
      sha256_hash TEXT NOT NULL,
      uploaded_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_case_documents_case ON case_documents(case_id);
    CREATE INDEX IF NOT EXISTS idx_case_documents_archive ON case_documents(archive_id);

    CREATE TABLE IF NOT EXISTS hearings (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      hearing_code TEXT UNIQUE NOT NULL,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      courtroom TEXT NOT NULL,
      presiding_judge_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      scheduled_date DATE NOT NULL,
      scheduled_time TIME NOT NULL,
      duration_minutes INT NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 480),
      hearing_type TEXT NOT NULL CHECK (hearing_type IN ('first_hearing', 'evidence_session', 'plea_hearing', 'judgment_delivery', 'appellate_review', 'case_management')),
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'adjourned', 'cancelled')),
      procedural_minutes TEXT NULL,
      recorded_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_hearings_date ON hearings(scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_hearings_courtroom ON hearings(court_id, courtroom, scheduled_date, scheduled_time);

    CREATE TABLE IF NOT EXISTS judgments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      judgment_number TEXT UNIQUE NOT NULL,
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      presiding_judge_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      judgment_type TEXT NOT NULL CHECK (judgment_type IN ('final_judgment', 'interlocutory_order', 'consent_decree', 'dismissal', 'appellate_ruling')),
      title_so TEXT NOT NULL,
      title_en TEXT NOT NULL,
      legal_basis_so TEXT NOT NULL,
      legal_basis_en TEXT NOT NULL,
      operative_text_so TEXT NOT NULL,
      operative_text_en TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft_pending_signature' CHECK (status IN ('draft_pending_signature', 'approved_issued', 'amended', 'sealed')),
      recorded_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      approved_by_id UUID REFERENCES users(id) ON DELETE RESTRICT,
      approved_at TIMESTAMPTZ NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS appeals (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      appeal_number TEXT UNIQUE NOT NULL,
      original_case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      appealed_judgment_id UUID NOT NULL REFERENCES judgments(id) ON DELETE CASCADE,
      originating_court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      appellate_court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      appellant_demo TEXT NOT NULL,
      respondent_demo TEXT NOT NULL,
      grounds_so TEXT NOT NULL,
      grounds_en TEXT NOT NULL,
      assigned_judge_id UUID REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'filed_pending_review' CHECK (status IN ('filed_pending_review', 'admitted', 'under_deliberation', 'decided_upheld', 'decided_modified', 'decided_remanded', 'withdrawn')),
      appellate_summary_so TEXT NULL,
      appellate_summary_en TEXT NULL,
      filed_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      decided_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      filed_date DATE NOT NULL,
      decision_date DATE NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS supreme_court_referrals (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      referral_number TEXT UNIQUE NOT NULL,
      appeal_id UUID REFERENCES appeals(id) ON DELETE SET NULL,
      original_case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      referring_court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      authorized_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      statutory_authorization_ref TEXT NOT NULL,
      referral_grounds_so TEXT NOT NULL,
      referral_grounds_en TEXT NOT NULL,
      external_registry_ref TEXT NULL,
      external_status TEXT NOT NULL DEFAULT 'prepared' CHECK (external_status IN ('prepared', 'submitted_external', 'acknowledged_by_registry', 'remanded_external', 'closed_external')),
      transmitted_date DATE NULL,
      external_notes TEXT NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      actor_id UUID NULL,
      actor_username TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'WARNING', 'ERROR')),
      details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      ip_address TEXT,
      user_agent TEXT,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_occurred ON audit_logs(occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action);
    CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_username);

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json JSONB NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('general', 'security', 'backup', 'legal')),
      description_so TEXT NOT NULL,
      description_en TEXT NOT NULL,
      updated_by_id UUID NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS backup_records (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      filename TEXT NOT NULL,
      file_size_bytes BIGINT NOT NULL,
      sha256_hash TEXT NOT NULL,
      backup_type TEXT NOT NULL CHECK (backup_type IN ('manual_snapshot', 'pg_dump')),
      status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
      triggered_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      notes TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    INSERT INTO schema_migrations (name) VALUES ('001_initial_rcms_sool_schema')
    ON CONFLICT (name) DO NOTHING;
  `);

  // 002 — additive workflow modules (registrar review, assignment, closure, appeals
  // transfer, judgment revisions, timeline). Existing tables and data are untouched.
  await runWorkflowMigrations(pool);

  // 003 — additive security hardening (append-only audit log, scheduler index).
  await runSecurityMigrations(pool);

  // 004 — session idle tracking + MFA readiness.
  await runHardeningMigrations(pool);
}
