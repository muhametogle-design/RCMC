import fs from 'node:fs';
import { config } from '../config.js';
import { ROLE_DEFINITIONS, type UserRole } from '@rcms/shared';
import { getOwnerPool } from './postgres.js';
import { hashPassword } from '../security/crypto.js';
import { recordAuditEvent } from '../security/audit.js';
import { storeSecureBuffer } from '../storage/documents.js';

export const DEMO_PASSWORD = 'Demo@RCMS2026!';

function createDemoDocumentText(titleEn: string, caseNumber: string, bodyLines: string[]): Buffer {
  const content = [
    '======================================================================',
    'REGIONAL COURT MANAGEMENT SYSTEM (RCMS) — SOOL REGION, SOMALIA',
    'OFFICIAL DEMO DOCUMENT — FICTITIOUS DEMO DATA ONLY — NOT A REAL ORDER',
    'NIDAAMKA MAAMULKA MAXKAMADDA GOBOLKA — XOGTA TUSAALE (DEMO DATA)',
    '======================================================================',
    `Document Title : ${titleEn}`,
    `Reference No   : ${caseNumber}`,
    `Generated (EAT): ${new Date().toISOString()}`,
    '',
    ...bodyLines,
    '',
    '----------------------------------------------------------------------',
    'LEGAL NOTICE: This file was generated strictly as DEMO DATA to test',
    'secure document storage, access controls, and SHA-256 verification.',
    '======================================================================',
  ].join('\n');
  return Buffer.from(content, 'utf8');
}

export async function seedDemoDataIfEmpty(): Promise<{ seeded: boolean; reason: string }> {
  const pool = getOwnerPool();
  if (!config.demoMode) {
    // Production deployments never receive shared demo credentials.
    return { seeded: false, reason: 'DEMO mode disabled (RCMS_ENABLE_DEMO_MODE != true).' };
  }

  const existingUsers = await pool.query('SELECT COUNT(*)::int AS count FROM users');
  if (existingUsers.rows[0].count > 0) {
    // Ensure seeded demo documents exist on disk if sandbox storage was reset
    const docs = await pool.query('SELECT id, stored_filename, original_filename, title_en, sha256_hash FROM case_documents WHERE is_demo_data = TRUE');
    for (const d of docs.rows) {
      const p = (await import('../storage/documents.js')).getSecureDocumentPath(d.stored_filename);
      if (!fs.existsSync(p)) {
        const buf = createDemoDocumentText(d.title_en, d.original_filename, [
          'Restored DEMO placeholder file for workspace persistence recovery.',
        ]);
        fs.writeFileSync(p, buf, { mode: 0o600 });
      }
    }
    return { seeded: false, reason: 'Database already populated.' };
  }

  // 1. Seed System Settings
  await pool.query(`
    INSERT INTO system_settings (key, value_json, category, description_so, description_en) VALUES
    ('general.localization', '{"default_language":"so","supported_languages":["so","en"],"region_name_so":"Gobolka Sool, Soomaaliya","region_name_en":"Sool Region, Somalia","timezone":"Africa/Mogadishu","timezone_label":"EAT (UTC+3)"}'::jsonb, 'general',
     'Dejinta luqadda rasmiga ah, gobolka, iyo aagga waqtiga.',
     'Official language defaults, regional judicial title, and timezone.'),
    ('general.notices', '{"demo_banner_enabled":true,"judicial_safeguard_enabled":true,"supreme_court_boundary_enabled":true,"maintenance_mode":false,"custom_announcement_so":"Nidaamkani wuxuu ku jiraa heerka tijaabada (DEMO DATA).","custom_announcement_en":"This system is operating in DEMO DATA evaluation mode."}'::jsonb, 'legal',
     'Ogeysiisyada sharciga ah iyo calaamadaha XOGTA TUSAALE.',
     'Mandatory DEMO DATA indicators and judicial safeguard notices.'),
    ('security.policy', '{"min_password_length":10,"require_alphanumeric":true,"max_failed_logins":5,"lockout_minutes":15,"session_ttl_hours":8,"confidential_default_deny":true,"audit_hash_chain_enabled":true,"allow_demo_quick_login":true}'::jsonb, 'security',
     'Siyaasadda amniga gelitaanka, xidhitaanka akoonnada, iyo qarsoodiga kiisaska.',
     'Authentication security policy, account lockout thresholds, and confidential default-deny rules.'),
    ('backup.architecture', '{"auto_snapshot_schedule":"0 2 * * * (Daily 02:00 EAT)","retention_days":30,"encryption_target":"AES-256 at rest (OS/Volume level)","offsite_replication_required":true,"rpo_hours":24,"rto_hours":4}'::jsonb, 'backup',
     'Qaab-dhismeedka kaydka xogta ee PostgreSQL iyo soo-celinta musiibyada.',
     'PostgreSQL backup architecture, retention policy, and disaster recovery targets.')
    ON CONFLICT (key) DO NOTHING;
  `);

  // 2. Seed Courts (Sool Region judicial hierarchy + National Supreme Court external reference)
  const courtsData = [
    {
      code: 'DC-LC',
      name_so: 'Maxkamadda Degmada Laas Caanood (Tusaale)',
      name_en: 'Las Anod District Court (DEMO)',
      court_level: 'district_court',
      jurisdiction_scope: 'regional',
      controlled_by_regional_admin: true,
      district: 'Laas Caanood',
      location: 'Laas Caanood, Xarunta Gobolka Sool',
      presiding_officer_demo: 'Guddoomiye Maxamuud Tusaale (DEMO)',
      status: 'active',
    },
    {
      code: 'DC-TL',
      name_so: 'Maxkamadda Degmada Taleex (Tusaale)',
      name_en: 'Taleh District Court (DEMO)',
      court_level: 'district_court',
      jurisdiction_scope: 'regional',
      controlled_by_regional_admin: true,
      district: 'Taleex',
      location: 'Taleex, Gobolka Sool',
      presiding_officer_demo: 'Guddoomiye Xasan Tusaale (DEMO)',
      status: 'active',
    },
    {
      code: 'DC-XD',
      name_so: 'Maxkamadda Degmada Xudun (Tusaale)',
      name_en: 'Hudun District Court (DEMO)',
      court_level: 'district_court',
      jurisdiction_scope: 'regional',
      controlled_by_regional_admin: true,
      district: 'Xudun',
      location: 'Xudun, Gobolka Sool',
      presiding_officer_demo: 'Guddoomiye Cabdi Tusaale (DEMO)',
      status: 'active',
    },
    {
      code: 'DC-CY',
      name_so: 'Maxkamadda Degmada Caynaba (Tusaale)',
      name_en: 'Aynabo District Court (DEMO)',
      court_level: 'district_court',
      jurisdiction_scope: 'regional',
      controlled_by_regional_admin: true,
      district: 'Caynaba',
      location: 'Caynaba, Gobolka Sool',
      presiding_officer_demo: 'Guddoomiye Hodan Tusaale (DEMO)',
      status: 'active',
    },
    {
      code: 'RC-SOOL',
      name_so: 'Maxkamadda Gobolka Sool (Tusaale)',
      name_en: 'Sool Regional Court (DEMO)',
      court_level: 'regional_court',
      jurisdiction_scope: 'regional',
      controlled_by_regional_admin: true,
      district: 'Laas Caanood',
      location: 'Xarunta Garsoorka Gobolka Sool, Laas Caanood',
      presiding_officer_demo: 'Guddoomiyaha Cadaaladda Faarax Tusaale (DEMO)',
      status: 'active',
    },
    {
      code: 'CA-SOOL',
      name_so: 'Maxkamadda Racfaanka ee Gobolka Sool (Tusaale)',
      name_en: 'Sool Regional Court of Appeal (DEMO)',
      court_level: 'court_of_appeal',
      jurisdiction_scope: 'regional',
      controlled_by_regional_admin: true,
      district: 'Laas Caanood',
      location: 'Laas Caanood, Gobolka Sool',
      presiding_officer_demo: 'Guddoomiyaha Racfaanka Maryan Tusaale (DEMO)',
      status: 'active',
    },
    {
      code: 'SC-NAT-EXT',
      name_so: 'Maxkamadda Sare ee Qaranka (Dibadda — Gudbin Kaliya)',
      name_en: 'National Supreme Court (External — Referral Tracking Only)',
      court_level: 'supreme_court_external',
      jurisdiction_scope: 'national_external',
      controlled_by_regional_admin: false,
      district: 'Qaran (National)',
      location: 'Dibadda Maamulka Gobolka — Hay\'ad Qaran',
      presiding_officer_demo: 'Maamul Qaran oo Ka Madax-bannaan Gobolka',
      status: 'external_tracking_only',
    },
  ];

  const courtIds: Record<string, string> = {};
  for (const c of courtsData) {
    const r = await pool.query(
      `INSERT INTO courts (code, name_so, name_en, court_level, jurisdiction_scope, controlled_by_regional_admin, district, location, presiding_officer_demo, status, is_demo_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE) RETURNING id`,
      [
        c.code,
        c.name_so,
        c.name_en,
        c.court_level,
        c.jurisdiction_scope,
        c.controlled_by_regional_admin,
        c.district,
        c.location,
        c.presiding_officer_demo,
        c.status,
      ]
    );
    courtIds[c.code] = r.rows[0].id;
  }

  // 3. Seed 6 DEMO Role Users (fictitious names ONLY)
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const demoUsers: Array<{
    username: string;
    email: string;
    full_name_so: string;
    full_name_en: string;
    role: UserRole;
    court_code: string | null;
    confidential_clearance: boolean;
  }> = [
    {
      username: 'admin.demo',
      email: 'admin.demo@rcms-sool.example',
      full_name_so: 'Cali Maamule Tusaale (DEMO)',
      full_name_en: 'Ali Admin Demo (DEMO)',
      role: 'system_admin',
      court_code: null,
      confidential_clearance: false, // System admin does NOT automatically see confidential judicial cases!
    },
    {
      username: 'chiefjustice.demo',
      email: 'chiefjustice.demo@rcms-sool.example',
      full_name_so: 'Guddoomiye Faarax Tusaale (DEMO)',
      full_name_en: 'Chief Justice Farah Demo (DEMO)',
      role: 'chief_justice',
      court_code: 'CA-SOOL',
      confidential_clearance: true,
    },
    {
      username: 'courtadmin.demo',
      email: 'courtadmin.demo@rcms-sool.example',
      full_name_so: 'Hodan Maamule Tusaale (DEMO)',
      full_name_en: 'Hodan Court Admin Demo (DEMO)',
      role: 'court_admin',
      court_code: 'RC-SOOL',
      confidential_clearance: false,
    },
    {
      username: 'judge.demo',
      email: 'judge.demo@rcms-sool.example',
      full_name_so: 'Garsoore Maryan Tusaale (DEMO)',
      full_name_en: 'Judge Maryan Demo (DEMO)',
      role: 'judge',
      court_code: 'RC-SOOL',
      confidential_clearance: true,
    },
    {
      username: 'judge.appeal.demo',
      email: 'judge.appeal.demo@rcms-sool.example',
      full_name_so: 'Garsoore C/raxmaan Tusaale (DEMO)',
      full_name_en: 'Judge Abdirahman Appeal Demo (DEMO)',
      role: 'judge',
      court_code: 'CA-SOOL',
      confidential_clearance: true,
    },
    {
      username: 'clerk.demo',
      email: 'clerk.demo@rcms-sool.example',
      full_name_so: 'Xaafiis Axmed Tusaale (DEMO)',
      full_name_en: 'Clerk Ahmed Demo (DEMO)',
      role: 'court_clerk',
      court_code: 'DC-LC',
      confidential_clearance: false,
    },
    {
      username: 'records.demo',
      email: 'records.demo@rcms-sool.example',
      full_name_so: 'Sarkaalka Kaydka Sahra Tusaale (DEMO)',
      full_name_en: 'Records Officer Sahra Demo (DEMO)',
      role: 'records_officer',
      court_code: 'RC-SOOL',
      confidential_clearance: false,
    },
  ];

  const userIds: Record<string, string> = {};
  for (const u of demoUsers) {
    const r = await pool.query(
      `INSERT INTO users (username, email, full_name_so, full_name_en, role, court_id, password_hash, confidential_clearance, status, is_demo_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',TRUE) RETURNING id`,
      [
        u.username,
        u.email,
        u.full_name_so,
        u.full_name_en,
        u.role,
        u.court_code ? courtIds[u.court_code] : null,
        passwordHash,
        u.confidential_clearance,
      ]
    );
    userIds[u.username] = r.rows[0].id;
  }

  const today = new Date();
  const offsetDate = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  // 4. Seed 12 Realistic DEMO Cases across courts, categories, statuses, and confidentiality levels
  const casesData = [
    {
      case_number: 'RCMS/DC-LC/2026/0101',
      title_so: 'Kiiska Deegaanka Dhulka — Axmed Demo-A vs Faadumo Demo-B',
      title_en: 'Land Boundary Dispute — Ahmed Demo-A vs Fadumo Demo-B',
      case_type: 'land_property',
      court_code: 'DC-LC',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Axmed Demo-A (Shakhsi Tusaale)',
      defendant: 'Faadumo Demo-B (Shakhsi Tusaale)',
      confidentiality_level: 'public_record',
      status: 'active',
      filing_date: offsetDate(-45),
      summary_so: 'Kiis ku saabsan xadka dhul deegaan oo ku yaalla Laas Caanood. Waxaa la dhageysan doonaa maragga.',
      summary_en: 'Civil boundary dispute concerning residential plot in Las Anod. Witness hearing scheduled.',
      legal_notes: 'Faylka tusaalaha ah (DEMO DATA) — diiwaanka caadiga ah.',
    },
    {
      case_number: 'RCMS/DC-LC/2026/0102',
      title_so: 'Kiiska Heshiis Ganacsi — Shirkadda Tusaale 1 vs Cabdilaahi Demo-C',
      title_en: 'Commercial Contract Dispute — Demo Trading Co. vs Abdillahi Demo-C',
      case_type: 'commercial',
      court_code: 'DC-LC',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Shirkadda Ganacsi Tusaale 1 (DEMO)',
      defendant: 'Cabdilaahi Demo-C (Shakhsi Tusaale)',
      confidentiality_level: 'public_record',
      status: 'scheduled',
      filing_date: offsetDate(-30),
      summary_so: 'Khilaaf heshiis ganacsi oo u dhexeeya laba dhinac oo tusaale ah oo ku saabsan bixinta deyn.',
      summary_en: 'Commercial dispute between two fictitious parties regarding contractual payment terms.',
      legal_notes: 'Dhageysiga koowaad waa la qorsheeyay.',
    },
    {
      case_number: 'RCMS/DC-TL/2026/0103',
      title_so: 'Kiiska Qoyska & Nafaqada — Xaliimo Demo-D vs Maxamed Demo-E',
      title_en: 'Family Maintenance Case — Halimo Demo-D vs Mohamed Demo-E',
      case_type: 'family',
      court_code: 'DC-TL',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Xaliimo Demo-D (Shakhsi Tusaale)',
      defendant: 'Maxamed Demo-E (Shakhsi Tusaale)',
      confidentiality_level: 'restricted',
      status: 'active',
      filing_date: offsetDate(-22),
      summary_so: 'Kiis qoys oo xaddidan oo ku saabsan masruufka qoyska (Xogta Tusaalaha — Restricted).',
      summary_en: 'Restricted family maintenance matter recorded for Taleh District Court (DEMO DATA).',
      legal_notes: 'Diiwaan xaddidan — waxaa arki kara oo keliya garsoorayaasha iyo shaqaalaha fasixa haysta.',
    },
    {
      case_number: 'RCMS/DC-XD/2026/0104',
      title_so: 'Kiiska Dembi Yar — Xasan Demo-F (Tusaale)',
      title_en: 'Criminal Property Offence — Hassan Demo-F (DEMO)',
      case_type: 'criminal',
      court_code: 'DC-XD',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Xafiiska Xeer Ilaalinta Tusaale (DEMO)',
      defendant: 'Xasan Demo-F (Shakhsi Tusaale)',
      confidentiality_level: 'public_record',
      status: 'closed',
      filing_date: offsetDate(-95),
      summary_so: 'Kiis dembi oo tusaale ah oo maxkamadda degmada Xudun ay soo xidhay.',
      summary_en: 'Demonstration criminal case concluded and recorded in Hudun District Court.',
      legal_notes: 'Go\'aanka kama-dambaysta ah waa la ansixiyay.',
    },
    {
      case_number: 'RCMS/DC-CY/2026/0105',
      title_so: 'Kiiska Magaca & Dhalashada — Sahra Demo-G',
      title_en: 'Personal Status Registration — Sahra Demo-G (DEMO)',
      case_type: 'personal_status',
      court_code: 'DC-CY',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Sahra Demo-G (Shakhsi Tusaale)',
      defendant: 'Diiwaanka Dadweynaha Tusaale (DEMO)',
      confidentiality_level: 'public_record',
      status: 'closed',
      filing_date: offsetDate(-120),
      summary_so: 'Kiis diiwaangelin xaalad shakhsi ah oo tusaale ah.',
      summary_en: 'Demonstration personal status adjudication finalized at Aynabo District Court.',
      legal_notes: 'Xidhay — diyaar u ah kaydka.',
    },
    {
      case_number: 'RCMS/RC/2026/0201',
      title_so: 'Kiiska Dhulka & Magdhawga Deeqda — Beelaha Tusaale 2 vs Wasaaradda Tusaale',
      title_en: 'Regional Land Compensation Claim — Demo Group 2 vs Demo Agency',
      case_type: 'land_property',
      court_code: 'RC-SOOL',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Wakiillada Beelaha Tusaale 2 (DEMO)',
      defendant: 'Hay\'adda Tusaale ee Maamulka (DEMO)',
      confidentiality_level: 'public_record',
      status: 'under_judgment',
      filing_date: offsetDate(-70),
      summary_so: 'Kiis madani oo heer gobol ah oo ku saabsan magdhaw dhul. Waxaa sugaya diyaarinta go\'aanka garsooraha.',
      summary_en: 'Regional civil claim regarding land compensation awaiting judicial determination by presiding judge.',
      legal_notes: 'Garsooraha ayaa gacanta ku haya qoraalka go\'aanka.',
    },
    {
      case_number: 'RCMS/RC/2026/0202',
      title_so: 'Kiiska Dembi Culus (Qarsoon) — Dacwadda Qarsoon Tusaale #4',
      title_en: 'Sealed Criminal Matter — Confidential Demo File #4',
      case_type: 'criminal',
      court_code: 'RC-SOOL',
      judge_user: 'judge.demo',
      filed_by: 'chiefjustice.demo',
      plaintiff: 'Xeer Ilaaliye Qarsoon (DEMO)',
      defendant: 'Shakhsi Qarsoon Tusaale #4 (DEMO)',
      confidentiality_level: 'confidential',
      status: 'active',
      filing_date: offsetDate(-28),
      summary_so: 'KIIS QARSOON (CONFIDENTIAL — DEMO): Dacwaddan waxay u xaddidan tahay Guddoomiyaha Maxkamadda iyo Garsooraha loo xilsaaray oo keliya ilaa fasax rasmi ah la siiyo sarkaalka.',
      summary_en: 'CONFIDENTIAL CASE (DEMO): Access restricted strictly to the Chief Justice, assigned Judge, and specifically cleared judicial officers.',
      legal_notes: 'Qarsoodi adag — tijaabi xannibaadda adigoo galaya akoonka clerk.demo!',
    },
    {
      case_number: 'RCMS/RC/2026/0203',
      title_so: 'Kiiska Maamulka & Rafcaanka Sharciga — Shirkadda Dhismaha Tusaale',
      title_en: 'Administrative Review — Demo Construction Enterprise',
      case_type: 'administrative',
      court_code: 'RC-SOOL',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Shirkadda Dhismaha Tusaale (DEMO)',
      defendant: 'Guddiga Qandaraasyada Tusaale (DEMO)',
      confidentiality_level: 'public_record',
      status: 'appealed',
      filing_date: offsetDate(-110),
      summary_so: 'Kiis maamul oo go\'aan laga gaadhay kadibna racfaan loo geeyay Maxkamadda Racfaanka.',
      summary_en: 'Administrative claim decided at Regional Court and currently under appellate review.',
      legal_notes: 'Racfaan ka furmay Maxkamadda Racfaanka.',
    },
    {
      case_number: 'RCMS/CA/2026/0301',
      title_so: 'Racfaanka Kiiska Ganacsiga — Cabdirsita Demo-H vs Shirkadda Tusaale 3',
      title_en: 'Appeal Matter — Abdisamad Demo-H vs Demo Company 3',
      case_type: 'commercial',
      court_code: 'CA-SOOL',
      judge_user: 'judge.appeal.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Cabdirsita Demo-H (Rafcaan-qaade — DEMO)',
      defendant: 'Shirkadda Ganacsi Tusaale 3 (DEMO)',
      confidentiality_level: 'public_record',
      status: 'active',
      filing_date: offsetDate(-40),
      summary_so: 'Dib-u-eegis racfaan oo ka yimid go\'aankii Maxkamadda Degmada Laas Caanood.',
      summary_en: 'Appellate review filed against a commercial judgment of Las Anod District Court.',
      legal_notes: 'Waxaa loo xilsaaray Garsooraha Maxkamadda Racfaanka.',
    },
    {
      case_number: 'RCMS/CA/2026/0302',
      title_so: 'Dacwadda Garsoorka ee Gudbinta Maxkamadda Sare — Kiiska Tusaale #9',
      title_en: 'Appellate Case Eligible for Supreme Court Referral — Demo Matter #9',
      case_type: 'land_property',
      court_code: 'CA-SOOL',
      judge_user: 'chiefjustice.demo',
      filed_by: 'chiefjustice.demo',
      plaintiff: 'Guuraha Beesha Tusaale (DEMO)',
      defendant: 'Qoyska Demo-J (Shakhsi Tusaale)',
      confidentiality_level: 'restricted',
      status: 'appealed',
      filing_date: offsetDate(-140),
      summary_so: 'Kiis racfaan oo tusaale ah oo loo diyaariyay gudbin sharci ah oo ku aaddan Maxkamadda Sare (la-socod dibadeed).',
      summary_en: 'Appellate matter with authorized external referral tracking to the National Supreme Court (DEMO).',
      legal_notes: 'Gudbinta Maxkamadda Sare waa la-socod dibadeed oo keliya.',
    },
    {
      case_number: 'RCMS/DC-LC/2025/0088',
      title_so: 'Kiis Taariikhi ah oo Xiran — Dacwadda Deegaanka 2025 (Tusaale)',
      title_en: 'Historical Closed Civil Case — Las Anod 2025 (DEMO)',
      case_type: 'civil',
      court_code: 'DC-LC',
      judge_user: 'judge.demo',
      filed_by: 'clerk.demo',
      plaintiff: 'Maxamuud Demo-K (Shakhsi Tusaale)',
      defendant: 'Cawad Demo-L (Shakhsi Tusaale)',
      confidentiality_level: 'public_record',
      status: 'archived',
      filing_date: '2025-03-14',
      summary_so: 'Kiis taariikhi ah oo la xidhay isla markaana loo wareejiyay Kaydka Dijitaalka.',
      summary_en: 'Concluded 2025 civil matter transferred into the Sool Digital Archives.',
      legal_notes: 'Kaydka dijitaalka ayaa loo wareejiyay.',
    },
    {
      case_number: 'RCMS/DC-TL/2025/0091',
      title_so: 'Kiis Taariikhi ah oo Qarsoon — Kaydka Xaddidan Taleex 2025 (Tusaale)',
      title_en: 'Historical Restricted Archive Case — Taleh 2025 (DEMO)',
      case_type: 'family',
      court_code: 'DC-TL',
      judge_user: 'chiefjustice.demo',
      filed_by: 'chiefjustice.demo',
      plaintiff: 'Shakhsi Qarsoon M (DEMO)',
      defendant: 'Shakhsi Qarsoon N (DEMO)',
      confidentiality_level: 'confidential',
      status: 'archived',
      filing_date: '2025-06-20',
      summary_so: 'Fayl taariikhi ah oo qarsoon (DEMO) oo ku jira kaydka xaddidan ee Maxkamadda Degmada Taleex.',
      summary_en: 'Confidential historical family case archived under restricted clearance at Taleh District Court.',
      legal_notes: 'Kayd qarsoon — fasix gaar ah ayaa loo baahan yahay.',
    },
  ];

  const caseIds: Record<string, string> = {};
  for (const c of casesData) {
    const r = await pool.query(
      `INSERT INTO cases (
         case_number, title_so, title_en, case_type, court_id, assigned_judge_id, filed_by_id,
         plaintiff_or_claimant_demo, defendant_or_respondent_demo, confidentiality_level, status,
         filing_date, summary_so, summary_en, legal_notes, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE) RETURNING id`,
      [
        c.case_number,
        c.title_so,
        c.title_en,
        c.case_type,
        courtIds[c.court_code],
        userIds[c.judge_user],
        userIds[c.filed_by],
        c.plaintiff,
        c.defendant,
        c.confidentiality_level,
        c.status,
        c.filing_date,
        c.summary_so,
        c.summary_en,
        c.legal_notes,
      ]
    );
    caseIds[c.case_number] = r.rows[0].id;
  }

  // 5. Seed Hearings (mix of upcoming and recent completed hearings)
  const hearingsData = [
    {
      hearing_code: 'HRG-2026-0041',
      case_number: 'RCMS/DC-LC/2026/0101',
      court_code: 'DC-LC',
      courtroom: 'Qolka 1A',
      judge_user: 'judge.demo',
      scheduled_date: offsetDate(2),
      scheduled_time: '09:30',
      duration_minutes: 60,
      hearing_type: 'evidence_session',
      status: 'scheduled',
      procedural_minutes: null,
      recorded_by: null,
    },
    {
      hearing_code: 'HRG-2026-0042',
      case_number: 'RCMS/DC-LC/2026/0102',
      court_code: 'DC-LC',
      courtroom: 'Qolka 2A',
      judge_user: 'judge.demo',
      scheduled_date: offsetDate(4),
      scheduled_time: '10:00',
      duration_minutes: 90,
      hearing_type: 'first_hearing',
      status: 'scheduled',
      procedural_minutes: null,
      recorded_by: null,
    },
    {
      hearing_code: 'HRG-2026-0043',
      case_number: 'RCMS/RC/2026/0201',
      court_code: 'RC-SOOL',
      courtroom: 'Qolka Weyn 1',
      judge_user: 'judge.demo',
      scheduled_date: offsetDate(6),
      scheduled_time: '09:00',
      duration_minutes: 60,
      hearing_type: 'judgment_delivery',
      status: 'scheduled',
      procedural_minutes: null,
      recorded_by: null,
    },
    {
      hearing_code: 'HRG-2026-0044',
      case_number: 'RCMS/RC/2026/0202',
      court_code: 'RC-SOOL',
      courtroom: 'Qolka Qarsoon 3',
      judge_user: 'judge.demo',
      scheduled_date: offsetDate(3),
      scheduled_time: '11:00',
      duration_minutes: 60,
      hearing_type: 'case_management',
      status: 'scheduled',
      procedural_minutes: null,
      recorded_by: null,
    },
    {
      hearing_code: 'HRG-2026-0045',
      case_number: 'RCMS/CA/2026/0301',
      court_code: 'CA-SOOL',
      courtroom: 'Qolka Racfaanka 1',
      judge_user: 'judge.appeal.demo',
      scheduled_date: offsetDate(8),
      scheduled_time: '10:30',
      duration_minutes: 90,
      hearing_type: 'appellate_review',
      status: 'scheduled',
      procedural_minutes: null,
      recorded_by: null,
    },
    {
      hearing_code: 'HRG-2026-0039',
      case_number: 'RCMS/RC/2026/0203',
      court_code: 'RC-SOOL',
      courtroom: 'Qolka Weyn 2',
      judge_user: 'judge.demo',
      scheduled_date: offsetDate(-5),
      scheduled_time: '09:30',
      duration_minutes: 60,
      hearing_type: 'evidence_session',
      status: 'completed',
      procedural_minutes: 'Fadhiga waa la furmay, labada dhinac waa la maqlay, dukumentiyada waa la diiwaangeliyay (Qoraal nidaam — DEMO).',
      recorded_by: 'clerk.demo',
    },
    {
      hearing_code: 'HRG-2026-0040',
      case_number: 'RCMS/DC-TL/2026/0103',
      court_code: 'DC-TL',
      courtroom: 'Qolka 1',
      judge_user: 'judge.demo',
      scheduled_date: offsetDate(-2),
      scheduled_time: '10:00',
      duration_minutes: 45,
      hearing_type: 'first_hearing',
      status: 'adjourned',
      procedural_minutes: 'Dhageysiga waxaa loo dhigay toddobaad kale si loo soo gudbiyo dukumenti dheeraad ah (DEMO).',
      recorded_by: 'clerk.demo',
    },
  ];

  for (const h of hearingsData) {
    await pool.query(
      `INSERT INTO hearings (
         hearing_code, case_id, court_id, courtroom, presiding_judge_id,
         scheduled_date, scheduled_time, duration_minutes, hearing_type, status,
         procedural_minutes, recorded_by_id, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)`,
      [
        h.hearing_code,
        caseIds[h.case_number],
        courtIds[h.court_code],
        h.courtroom,
        userIds[h.judge_user],
        h.scheduled_date,
        h.scheduled_time,
        h.duration_minutes,
        h.hearing_type,
        h.status,
        h.procedural_minutes,
        h.recorded_by ? userIds[h.recorded_by] : null,
      ]
    );
  }

  // 6. Seed Judgments (recorded & approved exclusively by authorized judicial officers)
  const judgmentsData = [
    {
      judgment_number: 'JDG/RC/2026/0012',
      case_number: 'RCMS/RC/2026/0203',
      court_code: 'RC-SOOL',
      judge_user: 'judge.demo',
      judgment_type: 'final_judgment',
      title_so: 'Go\'aanka Kiiska Maamulka — Shirkadda Dhismaha Tusaale',
      title_en: 'Final Administrative Judgment — Demo Construction Enterprise',
      legal_basis_so: 'Qodobka 18 ee Xeerka Habka Maxkamadaha (Tusaale DEMO)',
      legal_basis_en: 'Article 18 of the Civil Procedure Code (DEMO Reference)',
      operative_text_so: 'Garsooruhu wuxuu ku xukumay in heshiiska dib loo eego sida ku qoran qodobka 3aad (XOGTA TUSAALE — go\'aan tusaale ah).',
      operative_text_en: 'The presiding judicial officer ordered contractual reconsideration per clause 3 (DEMO DATA — sample record entered by judge).',
      status: 'approved_issued',
      approved_at: offsetDate(-14) + 'T10:15:00Z',
    },
    {
      judgment_number: 'JDG/DC-XD/2026/0008',
      case_number: 'RCMS/DC-XD/2026/0104',
      court_code: 'DC-XD',
      judge_user: 'judge.demo',
      judgment_type: 'final_judgment',
      title_so: 'Go\'aanka Kiiska Dembi Yar — Xasan Demo-F (Tusaale)',
      title_en: 'Final Judgment — Hassan Demo-F (DEMO)',
      legal_basis_so: 'Qodobka 42 ee Xeerka Ciqaabta (Tusaale DEMO)',
      legal_basis_en: 'Article 42 of the Penal Code (DEMO Reference)',
      operative_text_so: 'Maxkamaddu waxay dhammaatay dhageysiga kiiskan, go\'aankana waa la ansixiyay (XOGTA TUSAALE).',
      operative_text_en: 'The court concluded proceedings and issued its final order (DEMO DATA).',
      status: 'approved_issued',
      approved_at: offsetDate(-20) + 'T11:00:00Z',
    },
    {
      judgment_number: 'JDG/DC-CY/2026/0005',
      case_number: 'RCMS/DC-CY/2026/0105',
      court_code: 'DC-CY',
      judge_user: 'judge.demo',
      judgment_type: 'consent_decree',
      title_so: 'Go\'aanka Diiwaangelinta Xaaladda Shakhsiga — Sahra Demo-G',
      title_en: 'Personal Status Consent Decree — Sahra Demo-G',
      legal_basis_so: 'Xeerka Diiwaangelinta Xaaladda Shakhsiga (Tusaale DEMO)',
      legal_basis_en: 'Personal Status Registration Statute (DEMO Reference)',
      operative_text_so: 'Diiwaanka xaaladda shakhsiga ah waa la xaqiijiyay (XOGTA TUSAALE).',
      operative_text_en: 'Personal status registration confirmed by presiding judicial officer (DEMO DATA).',
      status: 'approved_issued',
      approved_at: offsetDate(-35) + 'T09:45:00Z',
    },
    {
      judgment_number: 'JDG/DC-LC/2026/0019',
      case_number: 'RCMS/CA/2026/0301',
      court_code: 'DC-LC',
      judge_user: 'judge.demo',
      judgment_type: 'final_judgment',
      title_so: 'Go\'aankii Hore ee Kiiska Ganacsiga Laas Caanood (Tusaale)',
      title_en: 'Original Commercial Judgment — Las Anod District Court (DEMO)',
      legal_basis_so: 'Qodobka 27 ee Xeerka Ganacsiga (Tusaale DEMO)',
      legal_basis_en: 'Article 27 of the Commercial Code (DEMO Reference)',
      operative_text_so: 'Go\'aankii maxkamadda degmada ee kiiska ganacsiga (XOGTA TUSAALE — hadda racfaan ayaa laga qaaday).',
      operative_text_en: 'Original district court judgment in commercial matter (DEMO DATA — currently appealed).',
      status: 'approved_issued',
      approved_at: offsetDate(-55) + 'T10:00:00Z',
    },
    {
      judgment_number: 'JDG/RC/2026/0018',
      case_number: 'RCMS/RC/2026/0201',
      court_code: 'RC-SOOL',
      judge_user: 'judge.demo',
      judgment_type: 'interlocutory_order',
      title_so: 'Qabyo-qoraalka Amarka Garsooraha — Kiiska Magdhawga Dhulka (Tusaale)',
      title_en: 'Draft Judicial Order — Land Compensation Case (DEMO)',
      legal_basis_so: 'Qodobka 31 ee Xeerka Madaniga (Tusaale DEMO)',
      legal_basis_en: 'Article 31 of the Civil Code (DEMO Reference)',
      operative_text_so: 'Qoraal horudhac ah oo uu garsooruhu diyaariyay, sugaya saxeexa iyo ansixinta rasmiga ah (DEMO).',
      operative_text_en: 'Draft judicial order entered manually by presiding judge pending formal judicial approval (DEMO).',
      status: 'draft_pending_signature',
      approved_at: null,
    },
    {
      judgment_number: 'JDG/CA/2026/0004',
      case_number: 'RCMS/CA/2026/0302',
      court_code: 'CA-SOOL',
      judge_user: 'chiefjustice.demo',
      judgment_type: 'appellate_ruling',
      title_so: 'Go\'aanka Maxkamadda Racfaanka — Kiiska Dhulka #9 (Tusaale)',
      title_en: 'Court of Appeal Ruling — Land Matter #9 (DEMO)',
      legal_basis_so: 'Qodobka 55 ee Xeerka Racfaannada (Tusaale DEMO)',
      legal_basis_en: 'Article 55 of the Appellate Procedure Act (DEMO Reference)',
      operative_text_so: 'Maxkamadda Racfaanku waxay soo saartay go\'aan rasmi ah oo uu guddoomiyuhu ansixiyay (XOGTA TUSAALE).',
      operative_text_en: 'Court of Appeal issued its ruling approved by the Chief Justice (DEMO DATA).',
      status: 'approved_issued',
      approved_at: offsetDate(-12) + 'T13:30:00Z',
    },
  ];

  const judgmentIds: Record<string, string> = {};
  for (const j of judgmentsData) {
    const r = await pool.query(
      `INSERT INTO judgments (
         judgment_number, case_id, court_id, presiding_judge_id, judgment_type,
         title_so, title_en, legal_basis_so, legal_basis_en, operative_text_so, operative_text_en,
         status, recorded_by_id, approved_by_id, approved_at, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE) RETURNING id`,
      [
        j.judgment_number,
        caseIds[j.case_number],
        courtIds[j.court_code],
        userIds[j.judge_user],
        j.judgment_type,
        j.title_so,
        j.title_en,
        j.legal_basis_so,
        j.legal_basis_en,
        j.operative_text_so,
        j.operative_text_en,
        j.status,
        userIds[j.judge_user],
        j.approved_at ? userIds[j.judge_user] : null,
        j.approved_at,
      ]
    );
    judgmentIds[j.judgment_number] = r.rows[0].id;
  }

  // 7. Seed Appeals
  const appealsData = [
    {
      appeal_number: 'APL/CA/2026/0007',
      case_number: 'RCMS/RC/2026/0203',
      judgment_number: 'JDG/RC/2026/0012',
      orig_court: 'RC-SOOL',
      app_court: 'CA-SOOL',
      appellant: 'Shirkadda Dhismaha Tusaale (DEMO)',
      respondent: 'Guddiga Qandaraasyada Tusaale (DEMO)',
      grounds_so: 'Codsi dib-u-eegis ku saabsan fasiraadda qodobka qandaraaska (XOGTA TUSAALE).',
      grounds_en: 'Request for appellate review regarding interpretation of contractual clause (DEMO).',
      assigned_judge: 'judge.appeal.demo',
      status: 'admitted',
      summary_so: 'Racfaanka waa la aqbalay, dhageysiga maxkamadda racfaanka ayaa qorshaysan (DEMO).',
      summary_en: 'Appeal admitted by Court of Appeal; appellate hearing scheduled (DEMO).',
      filed_date: offsetDate(-10),
      decision_date: null,
      decided_by: null,
    },
    {
      appeal_number: 'APL/CA/2026/0008',
      case_number: 'RCMS/CA/2026/0301',
      judgment_number: 'JDG/DC-LC/2026/0019',
      orig_court: 'DC-LC',
      app_court: 'CA-SOOL',
      appellant: 'Cabdirsita Demo-H (DEMO)',
      respondent: 'Shirkadda Ganacsi Tusaale 3 (DEMO)',
      grounds_so: 'Cabasho ku saabsan caddaynta iyo xisaabta deynta (XOGTA TUSAALE).',
      grounds_en: 'Objection concerning evidentiary records and accounting calculation (DEMO).',
      assigned_judge: 'judge.appeal.demo',
      status: 'filed_pending_review',
      summary_so: null,
      summary_en: null,
      filed_date: offsetDate(-6),
      decision_date: null,
      decided_by: null,
    },
    {
      appeal_number: 'APL/CA/2026/0005',
      case_number: 'RCMS/CA/2026/0302',
      judgment_number: 'JDG/CA/2026/0004',
      orig_court: 'RC-SOOL',
      app_court: 'CA-SOOL',
      appellant: 'Qoyska Demo-J (DEMO)',
      respondent: 'Guuraha Beesha Tusaale (DEMO)',
      grounds_so: 'Dib-u-eegis xadka dhulka iyo saldhiga sharciga (XOGTA TUSAALE).',
      grounds_en: 'Appellate review on jurisdictional boundary and statutory interpretation (DEMO).',
      assigned_judge: 'chiefjustice.demo',
      status: 'decided_upheld',
      summary_so: 'Maxkamadda Racfaanku waxay xaqiijisay go\'aankii hore (XOGTA TUSAALE).',
      summary_en: 'Court of Appeal upheld the lower court determination (DEMO DATA).',
      filed_date: offsetDate(-50),
      decision_date: offsetDate(-12),
      decided_by: 'chiefjustice.demo',
    },
  ];

  const appealIds: Record<string, string> = {};
  for (const a of appealsData) {
    const r = await pool.query(
      `INSERT INTO appeals (
         appeal_number, original_case_id, appealed_judgment_id, originating_court_id, appellate_court_id,
         appellant_demo, respondent_demo, grounds_so, grounds_en, assigned_judge_id, status,
         appellate_summary_so, appellate_summary_en, filed_by_id, decided_by_id, filed_date, decision_date, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,TRUE) RETURNING id`,
      [
        a.appeal_number,
        caseIds[a.case_number],
        judgmentIds[a.judgment_number],
        courtIds[a.orig_court],
        courtIds[a.app_court],
        a.appellant,
        a.respondent,
        a.grounds_so,
        a.grounds_en,
        userIds[a.assigned_judge],
        a.status,
        a.summary_so,
        a.summary_en,
        userIds['clerk.demo'],
        a.decided_by ? userIds[a.decided_by] : null,
        a.filed_date,
        a.decision_date,
      ]
    );
    appealIds[a.appeal_number] = r.rows[0].id;
  }

  // 8. Seed Authorized Supreme Court External Referral Tracking Record
  await pool.query(
    `INSERT INTO supreme_court_referrals (
       referral_number, appeal_id, original_case_id, referring_court_id, authorized_by_id,
       statutory_authorization_ref, referral_grounds_so, referral_grounds_en,
       external_registry_ref, external_status, transmitted_date, external_notes, is_demo_data
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)`,
    [
      'SCR/SOOL/2026/0001',
      appealIds['APL/CA/2026/0005'],
      caseIds['RCMS/CA/2026/0302'],
      courtIds['CA-SOOL'],
      userIds['chiefjustice.demo'],
      'Fasax-Sharci Demo/Ref-2026-09 (Qodobka 62 — Tixraac Sharci DEMO)',
      'Gudbin sharci ah oo tusaale ah oo ku saabsan midnimada fasiraadda sharciga. Maamulka Gobolka Sool ma maamulo Maxkamadda Sare ee Qaranka.',
      'Authorized external referral package for uniform statutory interpretation. Sool regional administration does not exercise control over the National Supreme Court.',
      'EXT-SC-REG-2026-DEMO-14',
      'acknowledged_by_registry',
      offsetDate(-4),
      'Diiwaanka dibadda ee Maxkamadda Sare ayaa xaqiijiyay in xirmada gudbinta la helay (La-socod dibadeed keliya — DEMO).',
    ]
  );

  // 9. Seed Digital Archives (including restricted/confidential historical DEMO archives)
  const archivesData = [
    {
      archive_code: 'ARC-SOOL-2025-001',
      case_number: 'RCMS/DC-LC/2025/0088',
      court_code: 'DC-LC',
      district: 'Laas Caanood',
      archive_year: 2025,
      volume_box_ref: 'Vol-2025-B12',
      shelf_location: 'Qaybta A — Khaanadda 04',
      title_so: 'Kaydka Kiiska Madaniga ah 2025 — Laas Caanood (Tusaale)',
      title_en: 'Archived Civil Case Record 2025 — Las Anod (DEMO)',
      confidentiality_level: 'public_archive',
      retention_period: '25_years',
      digitization_status: 'digitized',
      archived_by: 'records.demo',
      notes_so: 'Fayl si buuxda loo dijitaaleeyay oo leh xaqiijin SHA-256 ah (DEMO).',
      notes_en: 'Fully digitized historical case file with verified SHA-256 checksum (DEMO).',
    },
    {
      archive_code: 'ARC-SOOL-2025-002',
      case_number: 'RCMS/DC-TL/2025/0091',
      court_code: 'DC-TL',
      district: 'Taleex',
      archive_year: 2025,
      volume_box_ref: 'Vol-2025-S03',
      shelf_location: 'Qaybta Qarsoon — Khaanadda 01',
      title_so: 'Kaydka Qarsoon ee Qoyska 2025 — Taleex (Tusaale)',
      title_en: 'Confidential Historical Family Archive 2025 — Taleh (DEMO)',
      confidentiality_level: 'confidential_archive',
      retention_period: 'permanent',
      digitization_status: 'digitized',
      archived_by: 'chiefjustice.demo',
      notes_so: 'Kayd qarsoon oo u baahan fasix sharci ah (DEMO).',
      notes_en: 'Confidential historical archive requiring explicit judicial clearance (DEMO).',
    },
    {
      archive_code: 'ARC-SOOL-2023-014',
      case_number: 'RCMS/DC-XD/2023/0044',
      court_code: 'DC-XD',
      district: 'Xudun',
      archive_year: 2023,
      volume_box_ref: 'Vol-2023-B07',
      shelf_location: 'Qaybta B — Khaanadda 09',
      title_so: 'Diiwaanka Dhulka 2023 — Xudun (Tusaale)',
      title_en: 'Historical Land Register 2023 — Hudun (DEMO)',
      confidentiality_level: 'public_archive',
      retention_period: 'permanent',
      digitization_status: 'indexed_only',
      archived_by: 'records.demo',
      notes_so: 'Mugga asalka ah waa la tixraacay, iskaanka buuxa waa la sugayaa (DEMO).',
      notes_en: 'Physical volume cataloged and indexed; full scan pending (DEMO).',
    },
    {
      archive_code: 'ARC-SOOL-2021-009',
      case_number: 'RCMS/DC-CY/2021/0019',
      court_code: 'DC-CY',
      district: 'Caynaba',
      archive_year: 2021,
      volume_box_ref: 'Vol-2021-C02',
      shelf_location: 'Qaybta C — Khaanadda 02',
      title_so: 'Diiwaanka Heshiisyada 2021 — Caynaba (Tusaale)',
      title_en: 'Historical Commercial Contracts Register 2021 — Aynabo (DEMO)',
      confidentiality_level: 'restricted_archive',
      retention_period: '25_years',
      digitization_status: 'pending_scan',
      archived_by: 'records.demo',
      notes_so: 'Fayl xaddidan oo sugaya iskaanka dijitaalka (DEMO).',
      notes_en: 'Restricted historical register queued for archival scanning (DEMO).',
    },
  ];

  const archiveIds: Record<string, string> = {};
  for (const a of archivesData) {
    const docBuf = createDemoDocumentText(a.title_en, a.archive_code, [
      `District: ${a.district}`,
      `Volume/Box: ${a.volume_box_ref}`,
      `Shelf: ${a.shelf_location}`,
      `Retention: ${a.retention_period}`,
    ]);
    const stored = a.digitization_status === 'digitized' ? storeSecureBuffer(`${a.archive_code}.txt`, docBuf) : null;
    const r = await pool.query(
      `INSERT INTO digital_archives (
         archive_code, original_case_id, original_case_number, court_id, district, archive_year,
         volume_box_ref, shelf_location, title_so, title_en, confidentiality_level, retention_period,
         digitization_status, integrity_sha256, archived_by_id, notes_so, notes_en, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,TRUE) RETURNING id`,
      [
        a.archive_code,
        caseIds[a.case_number] || null,
        a.case_number,
        courtIds[a.court_code],
        a.district,
        a.archive_year,
        a.volume_box_ref,
        a.shelf_location,
        a.title_so,
        a.title_en,
        a.confidentiality_level,
        a.retention_period,
        a.digitization_status,
        stored ? stored.sha256Hash : null,
        userIds[a.archived_by],
        a.notes_so,
        a.notes_en,
      ]
    );
    archiveIds[a.archive_code] = r.rows[0].id;

    if (stored) {
      await pool.query(
        `INSERT INTO case_documents (
           case_id, archive_id, title_so, title_en, document_type, confidentiality_level,
           original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, uploaded_by_id, is_demo_data
         ) VALUES ($1,$2,$3,$4,'archival_scan',$5,$6,$7,'text/plain',$8,$9,$10,TRUE)`,
        [
          caseIds[a.case_number] || null,
          archiveIds[a.archive_code],
          `Dukumentiga Kaydka — ${a.archive_code}`,
          `Archived Digital Record — ${a.archive_code}`,
          a.confidentiality_level === 'confidential_archive' ? 'confidential' : a.confidentiality_level === 'restricted_archive' ? 'restricted' : 'public_record',
          `${a.archive_code}.txt`,
          stored.storedFilename,
          stored.fileSizeBytes,
          stored.sha256Hash,
          userIds[a.archived_by],
        ]
      );
    }
  }

  // 10. Seed Real DEMO Case Documents stored securely on disk with SHA-256 hashes
  const demoCaseDocs = [
    {
      case_number: 'RCMS/DC-LC/2026/0101',
      title_so: 'Dukumentiga Gudbinta Kiiska Dhulka (Tusaale)',
      title_en: 'Land Case Filing Submission (DEMO)',
      document_type: 'case_filing',
      confidentiality_level: 'public_record',
      filename: 'DEMO-land-filing-0101.txt',
      uploaded_by: 'clerk.demo',
      lines: [
        'Case Number: RCMS/DC-LC/2026/0101',
        'Court: Las Anod District Court (DEMO)',
        'Parties: Ahmed Demo-A vs Fadumo Demo-B (Fictitious)',
        'Filed Documents: Preliminary claim sheet and plot sketch summary (DEMO).',
      ],
    },
    {
      case_number: 'RCMS/RC/2026/0203',
      title_so: 'Nuqulka Go\'aanka Maxkamadda Gobolka (Tusaale)',
      title_en: 'Certified Regional Court Judgment Copy (DEMO)',
      document_type: 'judgment_order',
      confidentiality_level: 'public_record',
      filename: 'DEMO-judgment-0203.txt',
      uploaded_by: 'judge.demo',
      lines: [
        'Judgment Number: JDG/RC/2026/0012',
        'Presiding Officer: Judge Maryan Demo (DEMO)',
        'Status: Approved & Issued',
        'Note: Fictitious sample order stored to verify SHA-256 integrity.',
      ],
    },
    {
      case_number: 'RCMS/RC/2026/0202',
      title_so: 'Dukumentiga Caddaynta Qarsoon — Dacwadda #4 (Tusaale)',
      title_en: 'Sealed Evidence Exhibit — Confidential File #4 (DEMO)',
      document_type: 'evidence_record',
      confidentiality_level: 'confidential',
      filename: 'DEMO-confidential-exhibit-0202.txt',
      uploaded_by: 'chiefjustice.demo',
      lines: [
        'CONFIDENTIAL RECORD (DEMO DATA)',
        'Case Number: RCMS/RC/2026/0202',
        'Access strictly restricted to authorized judicial officers.',
        'This file demonstrates server-side confidentiality protection and download audit logging.',
      ],
    },
    {
      case_number: 'RCMS/CA/2026/0302',
      title_so: 'Xirmada Gudbinta Maxkamadda Sare (Tusaale)',
      title_en: 'Supreme Court External Referral Package (DEMO)',
      document_type: 'referral_package',
      confidentiality_level: 'restricted',
      filename: 'DEMO-supreme-referral-0001.txt',
      uploaded_by: 'chiefjustice.demo',
      lines: [
        'Referral Number: SCR/SOOL/2026/0001',
        'Referring Court: Sool Regional Court of Appeal (DEMO)',
        'Scope: External transmission package only — National Supreme Court remains autonomous.',
      ],
    },
  ];

  for (const d of demoCaseDocs) {
    const buf = createDemoDocumentText(d.title_en, d.case_number, d.lines);
    const stored = storeSecureBuffer(d.filename, buf);
    await pool.query(
      `INSERT INTO case_documents (
         case_id, archive_id, title_so, title_en, document_type, confidentiality_level,
         original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, uploaded_by_id, is_demo_data
       ) VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,'text/plain',$8,$9,$10,TRUE)`,
      [
        caseIds[d.case_number],
        d.title_so,
        d.title_en,
        d.document_type,
        d.confidentiality_level,
        d.filename,
        stored.storedFilename,
        stored.fileSizeBytes,
        stored.sha256Hash,
        userIds[d.uploaded_by],
      ]
    );
  }

  // 11. Seed initial hash-chained Audit Log entries so audit trail starts with authentic genesis
  const initialAudits: Array<Parameters<typeof recordAuditEvent>[0]> = [
    {
      actorId: userIds['admin.demo'],
      actorUsername: 'admin.demo',
      actorRole: 'system_admin',
      action: 'SYSTEM_INITIALIZED',
      entityType: 'system',
      entityId: 'RCMS-SOOL-2026',
      outcome: 'SUCCESS',
      details: { mode: 'DEMO_DATA', region: 'Sool Region, Somalia', defaultLanguage: 'so' },
    },
    {
      actorId: userIds['chiefjustice.demo'],
      actorUsername: 'chiefjustice.demo',
      actorRole: 'chief_justice',
      action: 'CONFIDENTIAL_ACCESS_VERIFIED',
      entityType: 'case',
      entityId: caseIds['RCMS/RC/2026/0202'],
      outcome: 'SUCCESS',
      details: { caseNumber: 'RCMS/RC/2026/0202', reason: 'Assigned judicial oversight (DEMO)' },
    },
    {
      actorId: userIds['chiefjustice.demo'],
      actorUsername: 'chiefjustice.demo',
      actorRole: 'chief_justice',
      action: 'JUDGMENT_APPROVED',
      entityType: 'judgment',
      entityId: judgmentIds['JDG/CA/2026/0004'],
      outcome: 'SUCCESS',
      details: { judgmentNumber: 'JDG/CA/2026/0004', caseNumber: 'RCMS/CA/2026/0302' },
    },
    {
      actorId: userIds['chiefjustice.demo'],
      actorUsername: 'chiefjustice.demo',
      actorRole: 'chief_justice',
      action: 'SUPREME_REFERRAL_LOGGED',
      entityType: 'supreme_court_referral',
      entityId: 'SCR/SOOL/2026/0001',
      outcome: 'SUCCESS',
      details: { referralNumber: 'SCR/SOOL/2026/0001', scope: 'external_tracking_only' },
    },
    {
      actorId: userIds['records.demo'],
      actorUsername: 'records.demo',
      actorRole: 'records_officer',
      action: 'ARCHIVE_INTEGRITY_VERIFIED',
      entityType: 'digital_archive',
      entityId: archiveIds['ARC-SOOL-2025-001'],
      outcome: 'SUCCESS',
      details: { archiveCode: 'ARC-SOOL-2025-001', algorithm: 'SHA-256' },
    },
  ];

  for (const ev of initialAudits) {
    await recordAuditEvent(ev);
  }

  return { seeded: true, reason: 'Seeded Sool Region DEMO DATA successfully.' };
}

/**
 * Hard gate for production/staging-parity deployments.
 *
 * Refuses to start when the database still contains DEMO accounts (flagged or with the
 * `*.demo` username convention), when the DEMO quick-login policy is enabled, or when the
 * shared DEMO password is still accepted by the password policy. Exporting the production
 * switch allows the integration suite to prove the gate without booting a second server.
 */
export async function assertNoDemoDataInProduction(
  production = config.env === 'production',
  pool: ReturnType<typeof getOwnerPool> = getOwnerPool()
): Promise<void> {
  if (!production) return;

  // Defence in depth: the shared DEMO password must never satisfy the password policy.
  const demoPasswordAllowed = (await import('../security/crypto.js')).validatePasswordStrength(DEMO_PASSWORD).valid;
  if (demoPasswordAllowed) {
    throw new Error('Refusing to start in production: the shared DEMO password passes the password policy.');
  }

  const demo = await pool.query(
    `SELECT COUNT(*)::int AS c FROM users WHERE is_demo_data = TRUE OR username LIKE '%.demo'`
  );
  if (Number(demo.rows[0]?.c ?? 0) > 0) {
    throw new Error(
      `Refusing to start in production with ${demo.rows[0].c} DEMO account(s). Remove the demo seed and provision real accounts with unique credentials.`
    );
  }

  const policy = await pool.query(
    `SELECT value_json->>'allow_demo_quick_login' AS allow FROM system_settings WHERE key = 'security.policy'`
  );
  if (policy.rows[0]?.allow === 'true') {
    throw new Error(
      'Refusing to start in production: security.policy allow_demo_quick_login is enabled. Disable DEMO quick login before deployment.'
    );
  }
}
