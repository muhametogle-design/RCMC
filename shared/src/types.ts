export type Language = 'so' | 'en';

export type UserRole =
  | 'system_admin'
  | 'chief_justice'
  | 'court_admin'
  | 'judge'
  | 'court_clerk'
  | 'records_officer';

export type CourtLevel =
  | 'district_court'
  | 'regional_court'
  | 'court_of_appeal'
  | 'supreme_court_external';

export type CaseType =
  | 'civil'
  | 'criminal'
  | 'family'
  | 'land_property'
  | 'commercial'
  | 'administrative'
  | 'personal_status';

export type ConfidentialityLevel = 'public_record' | 'restricted' | 'confidential';

export type CaseStatus =
  | 'registered'
  | 'active'
  | 'scheduled'
  | 'under_judgment'
  | 'closed'
  | 'appealed'
  | 'archived';

export type HearingType =
  | 'first_hearing'
  | 'evidence_session'
  | 'plea_hearing'
  | 'judgment_delivery'
  | 'appellate_review'
  | 'case_management';

export type HearingStatus = 'scheduled' | 'completed' | 'adjourned' | 'cancelled';

export type JudgmentType =
  | 'final_judgment'
  | 'interlocutory_order'
  | 'consent_decree'
  | 'dismissal'
  | 'appellate_ruling';

export type JudgmentStatus = 'draft_pending_signature' | 'approved_issued' | 'amended' | 'sealed';

export type AppealStatus =
  | 'filed_pending_review'
  | 'admitted'
  | 'under_deliberation'
  | 'decided_upheld'
  | 'decided_modified'
  | 'decided_remanded'
  | 'withdrawn';

export type SupremeReferralStatus =
  | 'prepared'
  | 'submitted_external'
  | 'acknowledged_by_registry'
  | 'remanded_external'
  | 'closed_external';

export type ArchiveConfidentiality = 'public_archive' | 'restricted_archive' | 'confidential_archive';
export type RetentionPeriod = 'permanent' | '25_years' | '10_years';
export type DigitizationStatus = 'digitized' | 'indexed_only' | 'pending_scan';

export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'WARNING' | 'ERROR';

export interface Court {
  id: string;
  code: string;
  name_so: string;
  name_en: string;
  court_level: CourtLevel;
  jurisdiction_scope: 'regional' | 'national_external';
  controlled_by_regional_admin: boolean;
  district: string;
  location: string;
  presiding_officer_demo: string;
  status: 'active' | 'inactive' | 'external_tracking_only';
  is_demo_data: boolean;
  active_cases_count?: number;
  staff_count?: number;
  created_at: string;
  updated_at: string;
}

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  full_name_so: string;
  full_name_en: string;
  role: UserRole;
  court_id: string | null;
  court_name_so?: string | null;
  court_name_en?: string | null;
  court_code?: string | null;
  confidential_clearance: boolean;
  status: 'active' | 'suspended';
  last_login_at: string | null;
  is_demo_data: boolean;
  created_at?: string;
}

export interface CaseConfidentialAccess {
  id: string;
  case_id: string;
  user_id: string;
  user_full_name_so: string;
  user_full_name_en: string;
  user_role: UserRole;
  granted_by_id: string;
  granted_by_name: string;
  reason: string;
  granted_at: string;
  revoked_at: string | null;
}

export interface CourtCase {
  id: string;
  case_number: string;
  title_so: string;
  title_en: string;
  case_type: CaseType;
  court_id: string;
  court_name_so?: string;
  court_name_en?: string;
  court_code?: string;
  assigned_judge_id: string | null;
  assigned_judge_name_so?: string | null;
  assigned_judge_name_en?: string | null;
  filed_by_id: string;
  plaintiff_or_claimant_demo: string;
  defendant_or_respondent_demo: string;
  confidentiality_level: ConfidentialityLevel;
  status: CaseStatus;
  filing_date: string;
  summary_so: string;
  summary_en: string;
  legal_notes: string | null;
  is_demo_data: boolean;
  has_confidential_access?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CaseDocument {
  id: string;
  case_id: string | null;
  archive_id: string | null;
  title_so: string;
  title_en: string;
  document_type:
    | 'case_filing'
    | 'evidence_record'
    | 'hearing_minutes'
    | 'judgment_order'
    | 'appeal_submission'
    | 'archival_scan'
    | 'referral_package'
    | 'other';
  confidentiality_level: ConfidentialityLevel;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  uploaded_by_id: string;
  uploaded_by_name?: string;
  is_demo_data: boolean;
  created_at: string;
}

export interface Hearing {
  id: string;
  hearing_code: string;
  case_id: string;
  case_number?: string;
  case_title_so?: string;
  case_title_en?: string;
  case_confidentiality?: ConfidentialityLevel;
  court_id: string;
  court_name_so?: string;
  court_name_en?: string;
  courtroom: string;
  presiding_judge_id: string;
  presiding_judge_name_so?: string;
  presiding_judge_name_en?: string;
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes: number;
  hearing_type: HearingType;
  status: HearingStatus;
  procedural_minutes: string | null;
  recorded_by_id: string | null;
  is_demo_data: boolean;
  created_at: string;
  updated_at: string;
}

export interface Judgment {
  id: string;
  judgment_number: string;
  case_id: string;
  case_number?: string;
  case_title_so?: string;
  case_title_en?: string;
  case_confidentiality?: ConfidentialityLevel;
  court_id: string;
  court_name_so?: string;
  court_name_en?: string;
  presiding_judge_id: string;
  presiding_judge_name_so?: string;
  presiding_judge_name_en?: string;
  judgment_type: JudgmentType;
  title_so: string;
  title_en: string;
  legal_basis_so: string;
  legal_basis_en: string;
  operative_text_so: string;
  operative_text_en: string;
  status: JudgmentStatus;
  recorded_by_id: string;
  recorded_by_name?: string;
  approved_by_id: string | null;
  approved_by_name?: string | null;
  approved_at: string | null;
  is_demo_data: boolean;
  created_at: string;
  updated_at: string;
}

export interface Appeal {
  id: string;
  appeal_number: string;
  original_case_id: string;
  original_case_number?: string;
  original_case_title_so?: string;
  original_case_title_en?: string;
  appealed_judgment_id: string;
  appealed_judgment_number?: string;
  originating_court_id: string;
  originating_court_name_so?: string;
  originating_court_name_en?: string;
  appellate_court_id: string;
  appellate_court_name_so?: string;
  appellate_court_name_en?: string;
  appellant_demo: string;
  respondent_demo: string;
  grounds_so: string;
  grounds_en: string;
  assigned_judge_id: string | null;
  assigned_judge_name_so?: string | null;
  assigned_judge_name_en?: string | null;
  status: AppealStatus;
  appellate_summary_so: string | null;
  appellate_summary_en: string | null;
  filed_by_id: string;
  decided_by_id: string | null;
  filed_date: string;
  decision_date: string | null;
  is_demo_data: boolean;
  created_at: string;
  updated_at: string;
}

export interface SupremeCourtReferral {
  id: string;
  referral_number: string;
  appeal_id: string | null;
  original_case_id: string;
  original_case_number?: string;
  referring_court_id: string;
  referring_court_name_so?: string;
  referring_court_name_en?: string;
  authorized_by_id: string;
  authorized_by_name?: string;
  statutory_authorization_ref: string;
  referral_grounds_so: string;
  referral_grounds_en: string;
  external_registry_ref: string | null;
  external_status: SupremeReferralStatus;
  transmitted_date: string | null;
  external_notes: string | null;
  is_demo_data: boolean;
  created_at: string;
  updated_at: string;
}

export interface DigitalArchive {
  id: string;
  archive_code: string;
  original_case_id: string | null;
  original_case_number: string;
  court_id: string;
  court_name_so?: string;
  court_name_en?: string;
  district: string;
  archive_year: number;
  volume_box_ref: string;
  shelf_location: string;
  title_so: string;
  title_en: string;
  confidentiality_level: ArchiveConfidentiality;
  retention_period: RetentionPeriod;
  digitization_status: DigitizationStatus;
  integrity_sha256: string | null;
  archived_by_id: string;
  archived_by_name?: string;
  archived_at: string;
  notes_so: string;
  notes_en: string;
  is_demo_data: boolean;
  documents_count?: number;
  created_at: string;
  updated_at: string;
}

export interface AuditLogEntry {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_username: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  outcome: AuditOutcome;
  details_json: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  prev_hash: string;
  entry_hash: string;
}

export interface DashboardSummary {
  is_demo_data: boolean;
  role: UserRole;
  confidential_clearance: boolean;
  confidential_hidden_count: number;
  stats: {
    total_cases: number;
    active_cases: number;
    closed_cases: number;
    upcoming_hearings: number;
    recent_judgments: number;
    pending_appeals: number;
    pending_supreme_referrals: number;
    archived_files: number;
  };
  cases_by_court_level: Array<{ court_level: CourtLevel; label_so: string; label_en: string; count: number }>;
  cases_by_category: Array<{ case_type: CaseType; count: number }>;
  cases_by_status: Array<{ status: CaseStatus; count: number }>;
  upcoming_hearings: Hearing[];
  recent_judgments: Judgment[];
  pending_appeals: Appeal[];
  recent_audit: AuditLogEntry[];
}

export interface SystemSettingItem {
  key: string;
  value_json: Record<string, unknown>;
  category: 'general' | 'security' | 'backup' | 'legal';
  description_so: string;
  description_en: string;
  updated_by_id: string | null;
  updated_at: string;
}

export interface BackupRecord {
  id: string;
  filename: string;
  file_size_bytes: number;
  sha256_hash: string;
  backup_type: 'manual_snapshot' | 'pg_dump';
  status: 'completed' | 'failed';
  triggered_by_id: string;
  triggered_by_name?: string;
  notes: string | null;
  created_at: string;
}
