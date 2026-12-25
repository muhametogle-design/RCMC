import type pg from 'pg';
import { getOwnerPool } from './postgres.js';

/**
 * Migration 002 — interactive workflow modules (purely additive).
 *
 * Adds the missing workflow domains used by the registrar-review, judicial
 * assignment, hearing-outcome, judgment-revision, appeal-transfer, case-closure
 * and case-timeline interfaces. No existing table is dropped, no existing row is
 * modified, and no existing constraint is replaced: `cases.status` keeps its
 * original CHECK values so previously seeded DEMO DATA stays valid.
 */
export async function runWorkflowMigrations(target?: pg.Pool): Promise<void> {
  const pool = target ?? getOwnerPool();

  await pool.query(`
    /* ---------- Registrar review decisions ---------- */
    CREATE TABLE IF NOT EXISTS case_reviews (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      decision TEXT NOT NULL CHECK (decision IN ('accepted', 'returned_for_correction')),
      reason TEXT NOT NULL DEFAULT '',
      notes TEXT NULL,
      decided_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resulting_status TEXT NOT NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE INDEX IF NOT EXISTS idx_case_reviews_case ON case_reviews(case_id, decided_at DESC);

    /* ---------- Judicial assignment / reassignment history ---------- */
    CREATE TABLE IF NOT EXISTS case_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      judge_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assigned_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      assignment_type TEXT NOT NULL CHECK (assignment_type IN ('initial_assignment', 'reassignment')),
      reason TEXT NULL,
      assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ NULL,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE INDEX IF NOT EXISTS idx_case_assignments_case ON case_assignments(case_id, assigned_at DESC);
    CREATE INDEX IF NOT EXISTS idx_case_assignments_judge ON case_assignments(judge_id);

    /* ---------- Authorised case closure ---------- */
    CREATE TABLE IF NOT EXISTS case_closures (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      closure_type TEXT NOT NULL CHECK (closure_type IN ('final_judgment', 'settlement', 'withdrawal', 'transfer_out', 'other')),
      reason_so TEXT NOT NULL,
      reason_en TEXT NOT NULL,
      closed_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE INDEX IF NOT EXISTS idx_case_closures_case ON case_closures(case_id, closed_at DESC);

    /* ---------- Appeal court transfers (hierarchy validated in the API) ---------- */
    CREATE TABLE IF NOT EXISTS appeal_transfers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      appeal_id UUID NOT NULL REFERENCES appeals(id) ON DELETE CASCADE,
      from_court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      to_court_id UUID NOT NULL REFERENCES courts(id) ON DELETE RESTRICT,
      transferred_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      reason TEXT NOT NULL,
      transferred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE INDEX IF NOT EXISTS idx_appeal_transfers_appeal ON appeal_transfers(appeal_id, transferred_at DESC);

    /* ---------- Judgment revision trail ---------- */
    CREATE TABLE IF NOT EXISTS judgment_revisions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      judgment_id UUID NOT NULL REFERENCES judgments(id) ON DELETE CASCADE,
      revision_number INT NOT NULL,
      revised_by_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      notes TEXT NOT NULL,
      content_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      revised_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
      UNIQUE(judgment_id, revision_number)
    );
    CREATE INDEX IF NOT EXISTS idx_judgment_revisions_judgment ON judgment_revisions(judgment_id, revision_number DESC);

    /* ---------- Unified case workflow event log (timeline / history) ---------- */
    CREATE TABLE IF NOT EXISTS case_workflow_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      actor_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
      actor_name_so TEXT NULL,
      actor_name_en TEXT NULL,
      actor_role TEXT NULL,
      summary_so TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      is_demo_data BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE INDEX IF NOT EXISTS idx_case_workflow_events_case ON case_workflow_events(case_id, event_at DESC);

    /* ---------- Hearing outcome fields (attendance / adjournment / next hearing) ---------- */
    ALTER TABLE hearings ADD COLUMN IF NOT EXISTS attendance_json JSONB NULL;
    ALTER TABLE hearings ADD COLUMN IF NOT EXISTS outcome_notes TEXT NULL;
    ALTER TABLE hearings ADD COLUMN IF NOT EXISTS adjournment_reason TEXT NULL;
    ALTER TABLE hearings ADD COLUMN IF NOT EXISTS next_hearing_id UUID NULL;

    INSERT INTO schema_migrations (name) VALUES ('002_workflow_modules')
    ON CONFLICT (name) DO NOTHING;
  `);
}
