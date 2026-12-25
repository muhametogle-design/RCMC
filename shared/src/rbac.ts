import type { UserRole } from './types.js';

export type Permission =
  | 'dashboard:view'
  | 'courts:view'
  | 'courts:manage_local'
  | 'users:view'
  | 'users:create'
  | 'users:update'
  | 'users:manage_clearance'
  | 'cases:view'
  | 'cases:create'
  | 'cases:update'
  | 'cases:close_judicial'
  | 'cases:manage_confidential_access'
  | 'documents:upload'
  | 'documents:download'
  | 'documents:verify_integrity'
  | 'hearings:view'
  | 'hearings:schedule'
  | 'hearings:record_minutes'
  | 'judgments:view'
  | 'judgments:record'
  | 'judgments:approve'
  | 'appeals:view'
  | 'appeals:file'
  | 'appeals:adjudicate'
  | 'appeals:initiate_supreme_referral'
  | 'appeals:update_supreme_referral'
  | 'archives:view'
  | 'archives:create'
  | 'archives:upload_scan'
  | 'reports:view'
  | 'reports:export'
  | 'audit:view'
  | 'audit:verify_chain'
  | 'settings:view'
  | 'settings:manage'
  | 'backup:create';

export interface RoleDefinition {
  role: UserRole;
  label_so: string;
  label_en: string;
  description_so: string;
  description_en: string;
  defaultConfidentialClearance: boolean;
  isJudicialOfficer: boolean;
  permissions: Permission[];
}

export const ROLE_DEFINITIONS: Record<UserRole, RoleDefinition> = {
  system_admin: {
    role: 'system_admin',
    label_so: 'Maamulaha Nidaamka',
    label_en: 'System Administrator',
    description_so:
      'Maamula qaab-dhismeedka nidaamka, isticmaalayaasha, dejinta amniga, iyo kaydka xogta. Ma diiwaangelin karo ama ansixin karo go\'aanno garsoor.',
    description_en:
      'Administers system configuration, user accounts, security policies, and backups. Strictly prohibited from recording or approving judicial judgments.',
    defaultConfidentialClearance: false,
    isJudicialOfficer: false,
    permissions: [
      'dashboard:view',
      'courts:view',
      'courts:manage_local',
      'users:view',
      'users:create',
      'users:update',
      'users:manage_clearance',
      'cases:view',
      'documents:download',
      'documents:verify_integrity',
      'hearings:view',
      'judgments:view',
      'appeals:view',
      'appeals:update_supreme_referral',
      'archives:view',
      'reports:view',
      'reports:export',
      'audit:view',
      'audit:verify_chain',
      'settings:view',
      'settings:manage',
      'backup:create',
    ],
  },
  chief_justice: {
    role: 'chief_justice',
    label_so: 'Guddoomiyaha Maxkamadda / Cadaaladda Sare',
    label_en: 'Chief Justice / Court President',
    description_so:
      'Kormeeraha garsoorka gobolka Sool. Ansixiya go\'aannada, maamula gelitaanka kiisaska qarsoon, ansixiya racfaannada iyo gudbinta Maxkamadda Sare marka sharcigu idmo.',
    description_en:
      'Regional judicial head for Sool Region. Approves judgments, authorizes confidential access, oversees appeals, and authorizes lawful Supreme Court external referrals.',
    defaultConfidentialClearance: true,
    isJudicialOfficer: true,
    permissions: [
      'dashboard:view',
      'courts:view',
      'courts:manage_local',
      'users:view',
      'users:create',
      'users:update',
      'users:manage_clearance',
      'cases:view',
      'cases:create',
      'cases:update',
      'cases:close_judicial',
      'cases:manage_confidential_access',
      'documents:upload',
      'documents:download',
      'documents:verify_integrity',
      'hearings:view',
      'hearings:schedule',
      'hearings:record_minutes',
      'judgments:view',
      'judgments:record',
      'judgments:approve',
      'appeals:view',
      'appeals:file',
      'appeals:adjudicate',
      'appeals:initiate_supreme_referral',
      'appeals:update_supreme_referral',
      'archives:view',
      'archives:create',
      'archives:upload_scan',
      'reports:view',
      'reports:export',
      'audit:view',
      'audit:verify_chain',
      'settings:view',
    ],
  },
  court_admin: {
    role: 'court_admin',
    label_so: 'Maamulaha Maxkamadda',
    label_en: 'Court Administrator',
    description_so:
      'Maamula hawlaha maamulka maxkamadda, jadwalka maxkamadaha, iyo shaqaalaha diiwaanka. Ma gaadho go\'aanno garsoor.',
    description_en:
      'Manages court administration, court calendars, and clerical operations. Prohibited from approving or recording judicial judgments.',
    defaultConfidentialClearance: false,
    isJudicialOfficer: false,
    permissions: [
      'dashboard:view',
      'courts:view',
      'users:view',
      'users:create',
      'users:update',
      'cases:view',
      'cases:create',
      'cases:update',
      'documents:upload',
      'documents:download',
      'documents:verify_integrity',
      'hearings:view',
      'hearings:schedule',
      'hearings:record_minutes',
      'judgments:view',
      'appeals:view',
      'appeals:file',
      'archives:view',
      'archives:create',
      'reports:view',
      'reports:export',
      'audit:view',
      'settings:view',
    ],
  },
  judge: {
    role: 'judge',
    label_so: 'Garsoore',
    label_en: 'Judge',
    description_so:
      'Sarkaalka garsoorka ee idman. Dhageysta kiisaska, diiwaangeliya oo ansixiya go\'aannada garsoorka, kana shaqeeya racfaannada marka loo xilsaaro.',
    description_en:
      'Authorized judicial officer. Presides over hearings, records and approves judicial judgments, and adjudicates assigned appeals.',
    defaultConfidentialClearance: true,
    isJudicialOfficer: true,
    permissions: [
      'dashboard:view',
      'courts:view',
      'users:view',
      'cases:view',
      'cases:create',
      'cases:update',
      'cases:close_judicial',
      'cases:manage_confidential_access',
      'documents:upload',
      'documents:download',
      'documents:verify_integrity',
      'hearings:view',
      'hearings:schedule',
      'hearings:record_minutes',
      'judgments:view',
      'judgments:record',
      'judgments:approve',
      'appeals:view',
      'appeals:file',
      'appeals:adjudicate',
      'appeals:initiate_supreme_referral',
      'archives:view',
      'reports:view',
      'settings:view',
    ],
  },
  court_clerk: {
    role: 'court_clerk',
    label_so: 'Xaafiiska Diiwaanka / Karraani',
    label_en: 'Court Clerk / Registrar',
    description_so:
      'Diiwaangeliya kiisaska cusub, diiwaangeliya dukumentiyada, diyaariya jadwalka dhageysiga, diiwaangeliya qoraallada fadhiga. Ma geli karo kiisaska qarsoon fasix la\'aan, mana ansixin karo go\'aan.',
    description_en:
      'Registers new cases, files court documents, schedules hearings, and records procedural minutes. Cannot approve judgments or access confidential records without explicit authorization.',
    defaultConfidentialClearance: false,
    isJudicialOfficer: false,
    permissions: [
      'dashboard:view',
      'courts:view',
      'cases:view',
      'cases:create',
      'cases:update',
      'documents:upload',
      'documents:download',
      'hearings:view',
      'hearings:schedule',
      'hearings:record_minutes',
      'judgments:view',
      'appeals:view',
      'appeals:file',
      'archives:view',
      'archives:upload_scan',
      'reports:view',
      'settings:view',
    ],
  },
  records_officer: {
    role: 'records_officer',
    label_so: 'Sarkaalka Diiwaanka Kaydka',
    label_en: 'Records Officer',
    description_so:
      'Maamula kaydka taariikhiga ah iyo faylasha xiran, hubinta hufnaanta dukumentiyada (SHA-256), iyo kala-horeynta muggiyada kaydka.',
    description_en:
      'Manages historical and closed case archives, digitizes and indexes archival records, and verifies document integrity hashes.',
    defaultConfidentialClearance: false,
    isJudicialOfficer: false,
    permissions: [
      'dashboard:view',
      'courts:view',
      'cases:view',
      'documents:upload',
      'documents:download',
      'documents:verify_integrity',
      'hearings:view',
      'judgments:view',
      'appeals:view',
      'archives:view',
      'archives:create',
      'archives:upload_scan',
      'reports:view',
      'reports:export',
      'settings:view',
    ],
  },
};

export const ALL_ROLES: UserRole[] = [
  'system_admin',
  'chief_justice',
  'court_admin',
  'judge',
  'court_clerk',
  'records_officer',
];

export function hasPermission(role: UserRole, permission: Permission): boolean {
  const def = ROLE_DEFINITIONS[role];
  if (!def) return false;
  return def.permissions.includes(permission);
}

export function isJudicialOfficerRole(role: UserRole): boolean {
  return role === 'judge' || role === 'chief_justice';
}

export function isSeniorJudicialRole(role: UserRole): boolean {
  return role === 'chief_justice';
}

export function canViewNavSection(role: UserRole, path: string): boolean {
  switch (path) {
    case '/':
      return hasPermission(role, 'dashboard:view');
    case '/courts':
      return hasPermission(role, 'courts:view');
    case '/users':
      return hasPermission(role, 'users:view');
    case '/cases':
      return hasPermission(role, 'cases:view');
    case '/hearings':
      return hasPermission(role, 'hearings:view');
    case '/judgments':
      return hasPermission(role, 'judgments:view');
    case '/appeals':
      return hasPermission(role, 'appeals:view');
    case '/archives':
      return hasPermission(role, 'archives:view');
    case '/reports':
      return hasPermission(role, 'reports:view');
    case '/audit-logs':
      return hasPermission(role, 'audit:view');
    case '/settings':
      return hasPermission(role, 'settings:view');
    default:
      return false;
  }
}

export function courtLevelRank(level: string): number {
  switch (level) {
    case 'district_court':
      return 1;
    case 'regional_court':
      return 2;
    case 'court_of_appeal':
      return 3;
    case 'supreme_court_external':
      return 4;
    default:
      return 0;
  }
}
