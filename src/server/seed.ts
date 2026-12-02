import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { getRiskBand } from '../types/grc.js';
import { recordAuditEvent } from './auditLedger.js';
import { compareRegulatoryVersions, parseRegulatorySections } from './diffEngine.js';
import { storePrivateObject } from './vault.js';

export const DEFAULT_TENANT_ID = 'tenant-meridian';

interface ControlSeed {
  id: string;
  framework: string;
  framework_version: string;
  control_id: string;
  domain: string;
  title: string;
  statement: string;
  implementation_guidance: string;
}

const FRAMEWORK_CONTROLS: ControlSeed[] = [
  // ISO/IEC 27001:2022
  {
    id: 'ctrl-iso-a5-1',
    framework: 'ISO/IEC 27001:2022',
    framework_version: '2022',
    control_id: 'A.5.1',
    domain: 'Organizational Controls',
    title: 'Policies for information security',
    statement: 'Information security policy and topic-specific policies shall be defined, approved by management, published, communicated to and acknowledged by relevant personnel and relevant interested parties, and reviewed at planned intervals and if significant changes occur.',
    implementation_guidance: 'Maintain versioned policy register with annual board sign-off and employee attestation logs.',
  },
  {
    id: 'ctrl-iso-a5-24',
    framework: 'ISO/IEC 27001:2022',
    framework_version: '2022',
    control_id: 'A.5.24',
    domain: 'Organizational Controls',
    title: 'Information security incident management planning and preparation',
    statement: 'The organization shall plan and prepare for managing information security incidents by defining, establishing and communicating information security incident management processes, roles and responsibilities.',
    implementation_guidance: 'Establish 24/7 incident escalation runbooks, statutory notification timelines, and tabletop exercises.',
  },
  {
    id: 'ctrl-iso-a5-31',
    framework: 'ISO/IEC 27001:2022',
    framework_version: '2022',
    control_id: 'A.5.31',
    domain: 'Organizational Controls',
    title: 'Legal, statutory, regulatory and contractual requirements',
    statement: 'Legal, statutory, regulatory and contractual requirements relevant to information security and the organization’s approach to meet these requirements shall be identified, documented and kept up to date.',
    implementation_guidance: 'Map each statutory circular to accountable obligation owners and review regulatory diffs quarterly.',
  },
  {
    id: 'ctrl-iso-a8-15',
    framework: 'ISO/IEC 27001:2022',
    framework_version: '2022',
    control_id: 'A.8.15',
    domain: 'Technological Controls',
    title: 'Logging',
    statement: 'Logs that record activities, exceptions, faults and other relevant events shall be produced, stored, protected and analysed.',
    implementation_guidance: 'Forward security and governance events to a write-once tamper-evident log store with synchronized UTC timestamps.',
  },
  {
    id: 'ctrl-iso-a8-24',
    framework: 'ISO/IEC 27001:2022',
    framework_version: '2022',
    control_id: 'A.8.24',
    domain: 'Technological Controls',
    title: 'Use of cryptography',
    statement: 'Rules for the effective use of cryptography, including cryptographic key management, shall be defined and implemented.',
    implementation_guidance: 'Enforce TLS 1.3 in transit, AES-256 at rest, and SHA-256 integrity verification for regulated artifacts.',
  },
  {
    id: 'ctrl-iso-a5-19',
    framework: 'ISO/IEC 27001:2022',
    framework_version: '2022',
    control_id: 'A.5.19',
    domain: 'Organizational Controls',
    title: 'Information security in supplier relationships',
    statement: 'Processes and procedures shall be defined and implemented to manage the information security risks associated with the use of supplier products or services.',
    implementation_guidance: 'Maintain critical ICT third-party register, contractual SLAs, and annual SOC 2 / ISO 27001 vendor reviews.',
  },

  // AICPA SOC 2 (2017 Trust Services Criteria with 2022 Points of Focus)
  {
    id: 'ctrl-soc2-cc1-2',
    framework: 'AICPA SOC 2',
    framework_version: '2017/2022-POF',
    control_id: 'CC1.2',
    domain: 'Control Environment',
    title: 'Board Independence and Oversight',
    statement: 'The board of directors demonstrates independence from management and exercises oversight of the development and performance of internal control.',
    implementation_guidance: 'Document quarterly Audit & Risk Committee briefings covering material cyber risks and regulatory gaps.',
  },
  {
    id: 'ctrl-soc2-cc3-2',
    framework: 'AICPA SOC 2',
    framework_version: '2017/2022-POF',
    control_id: 'CC3.2',
    domain: 'Risk Assessment',
    title: 'Risk Identification and Analysis',
    statement: 'The entity identifies risks to the achievement of its objectives across the entity and analyzes risks as a basis for determining how the risks should be managed.',
    implementation_guidance: 'Score inherent and residual risk using a quantitative 5x5 matrix with documented treatment plans.',
  },
  {
    id: 'ctrl-soc2-cc6-1',
    framework: 'AICPA SOC 2',
    framework_version: '2017/2022-POF',
    control_id: 'CC6.1',
    domain: 'Logical and Physical Access',
    title: 'Logical Access Security Controls',
    statement: 'The entity implements logical access security software, infrastructure, and architectures over protected information assets to protect them from security events.',
    implementation_guidance: 'Enforce role-based access control, least privilege, MFA for privileged accounts, and tenant isolation.',
  },
  {
    id: 'ctrl-soc2-cc7-3',
    framework: 'AICPA SOC 2',
    framework_version: '2017/2022-POF',
    control_id: 'CC7.3',
    domain: 'System Operations',
    title: 'Security Event Evaluation and Incident Determination',
    statement: 'The entity evaluates security events to determine whether they could or have resulted in a failure of the entity to meet its objectives and takes actions to prevent or address such failures.',
    implementation_guidance: 'Triage incidents against severity thresholds and trigger regulatory disclosure workflows within SLA.',
  },
  {
    id: 'ctrl-soc2-cc8-1',
    framework: 'AICPA SOC 2',
    framework_version: '2017/2022-POF',
    control_id: 'CC8.1',
    domain: 'Change Management',
    title: 'Authorization and Testing of Changes',
    statement: 'The entity authorizes, designs, develops or acquires, configures, documents, tests, approves, and implements changes to infrastructure, data, software, and procedures.',
    implementation_guidance: 'Require peer review, automated regression tests, and change approvals prior to production deployment.',
  },
  {
    id: 'ctrl-soc2-cc9-2',
    framework: 'AICPA SOC 2',
    framework_version: '2017/2022-POF',
    control_id: 'CC9.2',
    domain: 'Risk Mitigation',
    title: 'Vendor and Business Partner Risk Management',
    statement: 'The entity assesses and manages risks associated with vendors and business partners.',
    implementation_guidance: 'Track subprocessor inventory, data residency, and annual due-diligence evidence artifacts.',
  },

  // NIST SP 800-53 Rev 5
  {
    id: 'ctrl-nist-ac-2',
    framework: 'NIST SP 800-53 Rev 5',
    framework_version: 'Rev 5',
    control_id: 'AC-2',
    domain: 'Access Control',
    title: 'Account Management',
    statement: 'Define and document the types of accounts allowed and specifically prohibited for use within the system; assign account managers; require approvals for requests to create accounts; review accounts regularly.',
    implementation_guidance: 'Enforce quarterly user access reviews, automated deprovisioning, and separation of duties.',
  },
  {
    id: 'ctrl-nist-au-9',
    framework: 'NIST SP 800-53 Rev 5',
    framework_version: 'Rev 5',
    control_id: 'AU-9',
    domain: 'Audit and Accountability',
    title: 'Protection of Audit Information',
    statement: 'Protect audit information and audit logging tools from unauthorized access, modification, and deletion.',
    implementation_guidance: 'Use database-level append-only triggers, cryptographic hash chaining, and restricted read-only auditor views.',
  },
  {
    id: 'ctrl-nist-ir-6',
    framework: 'NIST SP 800-53 Rev 5',
    framework_version: 'Rev 5',
    control_id: 'IR-6',
    domain: 'Incident Response',
    title: 'Incident Reporting',
    statement: 'Require personnel to report suspected incidents to the organizational incident response capability within defined timeframes and report incident information to designated authorities.',
    implementation_guidance: 'Submit initial regulatory notification within 24 hours and intermediate/final reports per statutory schedule.',
  },
  {
    id: 'ctrl-nist-ra-3',
    framework: 'NIST SP 800-53 Rev 5',
    framework_version: 'Rev 5',
    control_id: 'RA-3',
    domain: 'Risk Assessment',
    title: 'Risk Assessment',
    statement: 'Conduct a risk assessment, including the likelihood and magnitude of harm, from the unauthorized access, use, disclosure, disruption, modification, or destruction of the system and the information it processes.',
    implementation_guidance: 'Maintain a documented risk register linking threats, vulnerabilities, inherent/residual scores, and owner approvals.',
  },
  {
    id: 'ctrl-nist-sc-28',
    framework: 'NIST SP 800-53 Rev 5',
    framework_version: 'Rev 5',
    control_id: 'SC-28',
    domain: 'System and Communications Protection',
    title: 'Protection of Information at Rest',
    statement: 'Protect the confidentiality and integrity of information at rest.',
    implementation_guidance: 'Store regulated evidence outside web roots with encryption at rest and periodic SHA-256 verification.',
  },
  {
    id: 'ctrl-nist-si-7',
    framework: 'NIST SP 800-53 Rev 5',
    framework_version: 'Rev 5',
    control_id: 'SI-7',
    domain: 'System and Information Integrity',
    title: 'Software, Firmware, and Information Integrity',
    statement: 'Employ integrity verification tools to detect unauthorized changes to software, firmware, and information.',
    implementation_guidance: 'Compute cryptographic digests at intake and re-verify stored evidence objects prior to audit reliance.',
  },
];

export function ensureBaseFrameworkCatalog(db: Database.Database): void {
  const existingTenant = db.prepare('SELECT id FROM tenants WHERE id = ?').get(DEFAULT_TENANT_ID);
  if (!existingTenant) {
    db.prepare('INSERT INTO tenants (id, name, slug, created_at) VALUES (?, ?, ?, ?)').run(
      DEFAULT_TENANT_ID,
      'Meridian Financial Holdings',
      'meridian-financial',
      new Date().toISOString()
    );
  }

  const insertControl = db.prepare(`
    INSERT OR IGNORE INTO framework_controls (
      id, framework, framework_version, control_id, domain, title, statement, implementation_guidance
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const c of FRAMEWORK_CONTROLS) {
    insertControl.run(
      c.id,
      c.framework,
      c.framework_version,
      c.control_id,
      c.domain,
      c.title,
      c.statement,
      c.implementation_guidance
    );
  }
}

export function seedSampleGrcCorpus(db: Database.Database, actor: {
  id: string;
  email: string;
  role: string;
  fullName: string;
}): void {
  ensureBaseFrameworkCatalog(db);

  const countSources = db.prepare('SELECT COUNT(*) as cnt FROM regulatory_sources WHERE tenant_id = ?').get(DEFAULT_TENANT_ID) as { cnt: number };
  if (countSources.cnt > 0) return;

  const now = new Date().toISOString();

  // Source 1: EU DORA Circular v1.0 & v2.0
  const src1Id = 'src-dora-2025';
  db.prepare(`
    INSERT INTO regulatory_sources (id, tenant_id, title, publisher, jurisdiction, instrument_type, source_url, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    src1Id,
    DEFAULT_TENANT_ID,
    'Digital Operational Resilience Act (DORA) — ICT Risk & Incident Reporting RTS',
    'European Supervisory Authorities (ESA)',
    'European Union',
    'Regulatory Technical Standard',
    'https://eur-lex.europa.eu/eli/reg/2022/2554',
    actor.id,
    now
  );

  const doraV1Text = `Article 1: Scope and Governance
Financial entities shall establish an internal governance and control framework that ensures effective and prudent management of ICT risk.
The management body shall define, approve, oversee, and be accountable for the implementation of all arrangements related to the ICT risk management framework.

Article 2: ICT Incident Classification and Initial Reporting
Financial entities shall classify ICT-related incidents and determine their impact based on clients affected, duration, and geographical spread.
Financial entities must submit an initial notification of a major ICT-related incident to the competent authority within 48 hours of classification.

Article 3: Cryptographic Controls and Evidence Retention
Financial entities shall implement cryptographic controls for data at rest and in transit based on asset classification.
Audit logs and incident evidence shall be retained for a minimum period of 3 years.

Article 4: Legacy Operational Reporting
Financial entities shall submit quarterly paper summaries of minor operational disruptions to regional supervisors.`;

  const doraV2Text = `Article 1: Scope and Governance
Financial entities shall establish an internal governance and control framework that ensures effective and prudent management of ICT risk.
The management body shall define, approve, oversee, and be accountable for the implementation of all arrangements related to the ICT risk management framework, including annual board sign-off.

Article 2: ICT Incident Classification and Initial Reporting
Financial entities shall classify ICT-related incidents and determine their impact based on clients affected, duration, data losses, and geographical spread.
Financial entities must submit an early-warning initial notification of a major ICT-related incident to the competent authority within 24 hours of detection, followed by an intermediate report within 72 hours.

Article 3: Cryptographic Controls and Evidence Retention
Financial entities shall implement cryptographic controls for data at rest and in transit based on asset classification.
Audit logs and incident evidence shall be stored in tamper-evident write-once repositories with SHA-256 verification and retained for a minimum period of 5 years.

Article 5: Critical ICT Third-Party Provider Register
Financial entities shall maintain and update a complete register of information covering all contractual arrangements on the use of ICT services provided by third-party service providers, including exit strategies and concentration risk assessments.`;

  const v1Buf = Buffer.from(doraV1Text, 'utf8');
  const v1Stored = storePrivateObject('sources', DEFAULT_TENANT_ID, v1Buf);
  const v1Id = 'ver-dora-v1';
  db.prepare(`
    INSERT INTO regulatory_versions (
      id, source_id, tenant_id, version_label, effective_date, publication_date,
      filename, mime_type, size_bytes, sha256_hash, storage_key, parser_version,
      parsing_status, parsing_notes, raw_text, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    v1Id, src1Id, DEFAULT_TENANT_ID, 'v1.0 (Draft RTS)', '2025-01-17', '2024-07-17',
    'eu_dora_rts_v1.txt', 'text/plain', v1Buf.length, v1Stored.sha256Hash, v1Stored.objectKey,
    'utf8-text-1.0', 'parsed', 'Parsed 4 articles cleanly', doraV1Text, actor.id, '2026-09-10T09:00:00.000Z'
  );
  for (const s of parseRegulatorySections(doraV1Text)) {
    db.prepare(`
      INSERT INTO regulatory_sections (id, version_id, section_ref, heading, content, line_start, line_end, order_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(s.id, v1Id, s.section_ref, s.heading, s.content, s.line_start, s.line_end, s.order_index);
  }

  const v2Buf = Buffer.from(doraV2Text, 'utf8');
  const v2Stored = storePrivateObject('sources', DEFAULT_TENANT_ID, v2Buf);
  const v2Id = 'ver-dora-v2';
  db.prepare(`
    INSERT INTO regulatory_versions (
      id, source_id, tenant_id, version_label, effective_date, publication_date,
      filename, mime_type, size_bytes, sha256_hash, storage_key, parser_version,
      parsing_status, parsing_notes, raw_text, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    v2Id, src1Id, DEFAULT_TENANT_ID, 'v2.0 (Final Enacted)', '2026-01-17', '2025-11-01',
    'eu_dora_rts_v2.txt', 'text/plain', v2Buf.length, v2Stored.sha256Hash, v2Stored.objectKey,
    'utf8-text-1.0', 'parsed', 'Parsed 4 articles cleanly', doraV2Text, actor.id, '2026-10-15T11:30:00.000Z'
  );
  for (const s of parseRegulatorySections(doraV2Text)) {
    db.prepare(`
      INSERT INTO regulatory_sections (id, version_id, section_ref, heading, content, line_start, line_end, order_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(s.id, v2Id, s.section_ref, s.heading, s.content, s.line_start, s.line_end, s.order_index);
  }

  // Generate Change Records between v1 and v2
  const diffs = compareRegulatoryVersions(doraV1Text, doraV2Text);
  const changeIds: string[] = [];
  diffs.forEach((d, idx) => {
    const chgId = `chg-dora-${idx + 1}`;
    changeIds.push(chgId);
    const isApproved = idx === 1; // Pre-approve Article 2 change to demonstrate traceability
    db.prepare(`
      INSERT INTO change_records (
        id, tenant_id, source_id, prior_version_id, new_version_id, change_type,
        section_ref, old_text, new_text, semantic_summary, confidence, disposition,
        reviewer_id, rationale, reviewed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      chgId,
      DEFAULT_TENANT_ID,
      src1Id,
      v1Id,
      v2Id,
      d.change_type,
      d.section_ref,
      d.old_text,
      d.new_text,
      d.semantic_summary,
      d.confidence,
      isApproved ? 'approved' : 'pending',
      isApproved ? actor.id : null,
      isApproved ? 'Shortened statutory notification SLA from 48h to 24h; requires immediate SOC & IR playbook update.' : '',
      isApproved ? '2026-10-16T14:20:00.000Z' : null,
      '2026-10-15T11:31:00.000Z'
    );
  });

  // Source 2: SEC Cybersecurity Disclosure Rule
  const src2Id = 'src-sec-229';
  db.prepare(`
    INSERT INTO regulatory_sources (id, tenant_id, title, publisher, jurisdiction, instrument_type, source_url, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    src2Id,
    DEFAULT_TENANT_ID,
    'SEC Cybersecurity Risk Management, Strategy, Governance & Incident Disclosure (17 CFR 229.106)',
    'U.S. Securities and Exchange Commission',
    'United States',
    'Federal Rule',
    'https://www.sec.gov/rules/final/2023/33-11216.pdf',
    actor.id,
    now
  );

  const secText = `Section 106.1: Material Cybersecurity Incident Disclosure
Registrants must disclose any cybersecurity incident they determine to be material on Form 8-K within four business days after determining materiality.

Section 106.2: Governance and Board Oversight
Registrants shall describe the board of directors' oversight of risks from cybersecurity threats and identify any board committee responsible for oversight of such risks.

Section 106.3: Third-Party Risk Assessment Processes
Registrants must describe processes for overseeing and identifying material risks from cybersecurity threats associated with the use of any third-party service provider.`;

  const secBuf = Buffer.from(secText, 'utf8');
  const secStored = storePrivateObject('sources', DEFAULT_TENANT_ID, secBuf);
  const secVerId = 'ver-sec-v1';
  db.prepare(`
    INSERT INTO regulatory_versions (
      id, source_id, tenant_id, version_label, effective_date, publication_date,
      filename, mime_type, size_bytes, sha256_hash, storage_key, parser_version,
      parsing_status, parsing_notes, raw_text, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    secVerId, src2Id, DEFAULT_TENANT_ID, 'v1.0 (Final Rule)', '2025-12-18', '2025-07-26',
    'sec_17cfr229_106.txt', 'text/plain', secBuf.length, secStored.sha256Hash, secStored.objectKey,
    'utf8-text-1.0', 'parsed', 'Parsed 3 sections cleanly', secText, actor.id, '2026-09-20T10:00:00.000Z'
  );
  for (const s of parseRegulatorySections(secText)) {
    db.prepare(`
      INSERT INTO regulatory_sections (id, version_id, section_ref, heading, content, line_start, line_end, order_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(s.id, secVerId, s.section_ref, s.heading, s.content, s.line_start, s.line_end, s.order_index);
  }

  // Seed Obligations (M03)
  const obl1Id = 'obl-dora-ir-24h';
  const obl2Id = 'obl-dora-worm-5y';
  const obl3Id = 'obl-sec-board-oversight';

  db.prepare(`
    INSERT INTO obligations (
      id, tenant_id, title, requirement_text, source_id, source_version_id, section_ref,
      change_record_id, applicability, owner, due_date, status, approved_by, approved_at, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    obl1Id,
    DEFAULT_TENANT_ID,
    'Major ICT Incident 24-Hour Early Warning Notification',
    'Submit an early-warning initial notification of any major ICT-related incident to the competent authority within 24 hours of detection and an intermediate report within 72 hours.',
    src1Id,
    v2Id,
    'Article 2',
    changeIds[1] ?? null,
    'applicable',
    'Elena Vance (CISO)',
    '2026-12-31',
    'active',
    actor.id,
    '2026-10-16T15:00:00.000Z',
    actor.id,
    '2026-10-16T15:00:00.000Z'
  );

  db.prepare(`
    INSERT INTO obligations (
      id, tenant_id, title, requirement_text, source_id, source_version_id, section_ref,
      change_record_id, applicability, owner, due_date, status, approved_by, approved_at, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    obl2Id,
    DEFAULT_TENANT_ID,
    'Tamper-Evident WORM Audit Log & 5-Year SHA-256 Evidence Retention',
    'Maintain audit logs and incident evidence in write-once repositories with cryptographic SHA-256 verification for a minimum 5-year retention period.',
    src1Id,
    v2Id,
    'Article 3',
    changeIds[2] ?? null,
    'applicable',
    'Marcus Thorne (VP Platform Engineering)',
    '2027-01-15',
    'in_review',
    null,
    null,
    actor.id,
    '2026-10-20T09:30:00.000Z'
  );

  db.prepare(`
    INSERT INTO obligations (
      id, tenant_id, title, requirement_text, source_id, source_version_id, section_ref,
      change_record_id, applicability, owner, due_date, status, approved_by, approved_at, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    obl3Id,
    DEFAULT_TENANT_ID,
    'Quarterly Board Risk Committee Cybersecurity Oversight Reporting',
    'Document and disclose board risk committee oversight of cybersecurity threats, risk treatments, and third-party ICT exposure.',
    src2Id,
    secVerId,
    'Section 106.2',
    null,
    'applicable',
    'Claire Sterling (Chief Legal Officer)',
    '2026-12-20',
    'compliant',
    actor.id,
    '2026-09-25T10:15:00.000Z',
    actor.id,
    '2026-09-25T10:15:00.000Z'
  );

  // Seed Mappings (M04)
  const mappings = [
    {
      id: 'map-1',
      obligation_id: obl1Id,
      control_pk: 'ctrl-iso-a5-24',
      framework_version: '2022',
      rationale: 'ISO A.5.24 governs incident response escalation SLAs including 24h regulatory notifications.',
    },
    {
      id: 'map-2',
      obligation_id: obl1Id,
      control_pk: 'ctrl-nist-ir-6',
      framework_version: 'Rev 5',
      rationale: 'NIST IR-6 explicitly mandates reporting incidents to designated external authorities within defined timeframes.',
    },
    {
      id: 'map-3',
      obligation_id: obl1Id,
      control_pk: 'ctrl-soc2-cc7-3',
      framework_version: '2017/2022-POF',
      rationale: 'SOC 2 CC7.3 covers security event triage and regulatory incident determination.',
    },
    {
      id: 'map-4',
      obligation_id: obl2Id,
      control_pk: 'ctrl-iso-a8-15',
      framework_version: '2022',
      rationale: 'ISO A.8.15 enforces protected, tamper-resistant logging of security and governance events.',
    },
    {
      id: 'map-5',
      obligation_id: obl2Id,
      control_pk: 'ctrl-nist-au-9',
      framework_version: 'Rev 5',
      rationale: 'NIST AU-9 requires protection of audit logs against modification or deletion.',
    },
    {
      id: 'map-6',
      obligation_id: obl3Id,
      control_pk: 'ctrl-soc2-cc1-2',
      framework_version: '2017/2022-POF',
      rationale: 'SOC 2 CC1.2 establishes board oversight and independence over internal control execution.',
    },
  ];
  for (const m of mappings) {
    db.prepare(`
      INSERT INTO obligation_control_mappings (id, tenant_id, obligation_id, control_pk, framework_version, mapping_rationale, mapped_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(m.id, DEFAULT_TENANT_ID, m.obligation_id, m.control_pk, m.framework_version, m.rationale, actor.id, now);
  }

  // Seed 5x5 Quantitative Risk Register (M05)
  const riskSeeds = [
    {
      id: 'risk-1',
      title: 'Delayed Major ICT Incident Notification Exceeding 24h DORA SLA',
      statement: 'Due to fragmented SIEM alert correlation across cloud regions (cause), major incident classification may exceed 18 hours (event), resulting in missed 24-hour ESA statutory notification and administrative fines (impact).',
      asset: 'Core Payment & Incident Response Platform',
      obligation_id: obl1Id,
      control_pk: 'ctrl-nist-ir-6',
      inhL: 4,
      inhI: 5,
      controls: 'Automated PagerDuty SOAR triage playbook + pre-approved regulatory notification templates',
      mitPct: 40,
      resL: 2,
      resI: 5,
      treatment: 'mitigate',
      owner: 'Elena Vance (CISO)',
      targetDate: '2026-12-28',
      authority: 'Audit & Risk Committee',
      status: 'treating',
      daysAgo: 42,
    },
    {
      id: 'risk-2',
      title: 'Evidence Repository Hash Drift or Unauthorized Modification',
      statement: 'If audit artifacts are stored on mutable shared drives without content-addressed hashing (cause), evidence tampering or silent corruption could occur prior to external inspection (event), invalidating SOC 2 / ISO 27001 audit reliance (impact).',
      asset: 'Compliance Evidence Vault & Backup Cluster',
      obligation_id: obl2Id,
      control_pk: 'ctrl-nist-au-9',
      inhL: 3,
      inhI: 5,
      controls: 'Private content-addressed storage outside web root + SHA-256 verification + append-only ledger',
      mitPct: 60,
      resL: 1,
      resI: 4,
      treatment: 'mitigate',
      owner: 'Marcus Thorne (VP Platform Engineering)',
      targetDate: '2027-01-10',
      authority: 'Chief Risk Officer',
      status: 'open',
      daysAgo: 18,
    },
    {
      id: 'risk-3',
      title: 'Critical ICT Subprocessor Concentration & Exit Readiness Gap',
      statement: 'High reliance on a single cloud identity provider without tested failover runbooks (cause) could cause prolonged authentication outage during regional failure (event), halting regulated payment settlements (impact).',
      asset: 'Enterprise Identity & SSO Infrastructure',
      obligation_id: obl3Id,
      control_pk: 'ctrl-iso-a5-19',
      inhL: 4,
      inhI: 4,
      controls: 'Annual vendor SOC 2 Type II review + contractual exit assistance clause',
      mitPct: 25,
      resL: 3,
      resI: 4,
      treatment: 'mitigate',
      owner: 'Claire Sterling (Chief Legal Officer)',
      targetDate: '2027-02-15',
      authority: 'Executive Risk Committee',
      status: 'treating',
      daysAgo: 26,
    },
    {
      id: 'risk-4',
      title: 'AI-Generated Regulatory Summary Citation Fabrication',
      statement: 'Unconstrained LLM synthesis of complex statutory texts (cause) could introduce unverified clause interpretations (event), causing misallocated engineering compliance work if acted on without human review (impact).',
      asset: 'ReguLens Grounded AI Synthesis Engine',
      obligation_id: obl1Id,
      control_pk: 'ctrl-iso-a5-31',
      inhL: 3,
      inhI: 3,
      controls: 'Untrusted-source delimiter isolation + automated citation verification + mandatory human sign-off gate',
      mitPct: 50,
      resL: 2,
      resI: 2,
      treatment: 'accept',
      owner: 'Compliance Architecture Lead',
      targetDate: '2026-12-31',
      authority: 'Chief Compliance Officer',
      status: 'accepted',
      daysAgo: 55,
    },
  ];

  for (const r of riskSeeds) {
    const inhScore = r.inhL * r.inhI;
    const resScore = r.resL * r.resI;
    const createdAt = new Date(Date.now() - r.daysAgo * 86_400_000).toISOString();
    db.prepare(`
      INSERT INTO risks (
        id, tenant_id, title, statement_cause_event_impact, asset_process, obligation_id, control_pk,
        inherent_likelihood, inherent_impact, inherent_score, inherent_band,
        existing_controls, mitigation_factor_pct, residual_likelihood, residual_impact, residual_score, residual_band,
        treatment_choice, action_owner, target_date, acceptance_authority, review_cadence, status,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      r.id, DEFAULT_TENANT_ID, r.title, r.statement, r.asset, r.obligation_id, r.control_pk,
      r.inhL, r.inhI, inhScore, getRiskBand(inhScore),
      r.controls, r.mitPct, r.resL, r.resI, resScore, getRiskBand(resScore),
      r.treatment, r.owner, r.targetDate, r.authority, 'Quarterly', r.status,
      actor.id, createdAt, now
    );
  }

  const mitigationTaskSeeds = [
    {
      id: 'mtask-1',
      risk_id: 'risk-1',
      title: 'Integrate regional SIEM alert streams into unified SOAR severity classifier',
      description: 'Correlate EU-West and US-East payment gateway telemetry to cut incident classification latency under 3 hours.',
      assignee: 'Elena Vance (CISO)',
      due_date: '2026-12-15',
      status: 'completed',
      progress_pct: 100,
      completion_notes: 'Deployed SOAR rules across all 4 production regions; verified in Q4 tabletop.',
      completed_at: now,
    },
    {
      id: 'mtask-2',
      risk_id: 'risk-1',
      title: 'Automate ESA 24-hour early-warning XML draft generation in IR portal',
      description: 'Pre-populate mandatory DORA Article 2 fields from incident ticket metadata for legal sign-off.',
      assignee: 'SOC Automation Team',
      due_date: '2026-12-26',
      status: 'in_progress',
      progress_pct: 65,
      completion_notes: 'Schema mapping finished; legal review of automated template underway.',
      completed_at: null,
    },
    {
      id: 'mtask-3',
      risk_id: 'risk-2',
      title: 'Enable automated nightly SHA-256 integrity sweep across private vault objects',
      description: 'Schedule background verification job comparing disk digests against recorded evidence_items rows.',
      assignee: 'Marcus Thorne (VP Platform Engineering)',
      due_date: '2027-01-05',
      status: 'in_progress',
      progress_pct: 40,
      completion_notes: 'On-demand verification API active; scheduled cron runner in staging.',
      completed_at: null,
    },
    {
      id: 'mtask-4',
      risk_id: 'risk-3',
      title: 'Execute Tier-1 cloud identity failover & data export tabletop drill',
      description: 'Validate secondary IdP SAML cutover within 4-hour RTO and capture signed exit evidence.',
      assignee: 'Claire Sterling (Chief Legal Officer)',
      due_date: '2027-01-20',
      status: 'todo',
      progress_pct: 0,
      completion_notes: '',
      completed_at: null,
    },
  ];

  for (const t of mitigationTaskSeeds) {
    db.prepare(`
      INSERT INTO risk_mitigation_tasks (
        id, tenant_id, risk_id, title, description, assignee, due_date,
        status, progress_pct, completion_notes, created_by, created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      t.id, DEFAULT_TENANT_ID, t.risk_id, t.title, t.description, t.assignee, t.due_date,
      t.status, t.progress_pct, t.completion_notes, actor.id, now, now, t.completed_at
    );
  }

  const mitigationProgressSeeds = [
    // risk-1: 2 tasks (mtask-1: 100%, mtask-2: 65%) -> avg 83%
    { risk_id: 'risk-1', daysAgo: 35, avg: 0, completed: 0, total: 1 },
    { risk_id: 'risk-1', daysAgo: 24, avg: 25, completed: 0, total: 1 },
    { risk_id: 'risk-1', daysAgo: 14, avg: 50, completed: 1, total: 2 },
    { risk_id: 'risk-1', daysAgo: 7, avg: 68, completed: 1, total: 2 },
    { risk_id: 'risk-1', daysAgo: 1, avg: 83, completed: 1, total: 2 },
    // risk-2: 1 task (mtask-3: 40%) -> avg 40%
    { risk_id: 'risk-2', daysAgo: 15, avg: 0, completed: 0, total: 1 },
    { risk_id: 'risk-2', daysAgo: 8, avg: 20, completed: 0, total: 1 },
    { risk_id: 'risk-2', daysAgo: 2, avg: 40, completed: 0, total: 1 },
    // risk-3: 1 task (mtask-4: 0%) -> avg 0%
    { risk_id: 'risk-3', daysAgo: 10, avg: 0, completed: 0, total: 1 },
    { risk_id: 'risk-3', daysAgo: 2, avg: 0, completed: 0, total: 1 },
  ];

  for (const pt of mitigationProgressSeeds) {
    const recordedAt = new Date(Date.now() - pt.daysAgo * 86_400_000).toISOString();
    db.prepare(`
      INSERT INTO risk_mitigation_progress_history (
        id, tenant_id, risk_id, avg_progress_pct, completed_tasks, total_tasks, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      DEFAULT_TENANT_ID,
      pt.risk_id,
      pt.avg,
      pt.completed,
      pt.total,
      recordedAt
    );
  }

  // Seed Cryptographic Evidence Vault Items (M06) with real files on disk
  const ev1Content = Buffer.from(
    `MERIDIAN FINANCIAL HOLDINGS - INCIDENT RESPONSE TABLETOP EXERCISE REPORT\nDate: 2026-10-18\nScenario: Simulated Core Payment Gateway DDoS & Ransomware Triage\nInitial Detection: 08:14 UTC\nClassification Completed: 11:02 UTC\nDraft ESA DORA Early Warning Prepared: 14:30 UTC (6h 16m elapsed — PASS < 24h SLA)\nParticipants: CISO, Legal, SOC Lead, Infrastructure Engineering\nSigned: Elena Vance, CISO`,
    'utf8'
  );
  const ev1Stored = storePrivateObject('evidence', DEFAULT_TENANT_ID, ev1Content);
  const ev1Id = 'ev-ir-tabletop-2026';
  db.prepare(`
    INSERT INTO evidence_items (
      id, tenant_id, title, description, filename, mime_type, size_bytes, sha256_hash,
      object_key, linked_type, linked_id, access_classification, integrity_status,
      last_verified_at, legal_hold, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ev1Id,
    DEFAULT_TENANT_ID,
    'Q4 2026 Incident Response 24h SLA Tabletop Exercise Report',
    'Signed exercise log demonstrating 6h 16m detection-to-regulatory-notification readiness under DORA Article 2.',
    'q4_2026_ir_tabletop_report.txt',
    'text/plain',
    ev1Content.length,
    ev1Stored.sha256Hash,
    ev1Stored.objectKey,
    'control',
    'ctrl-nist-ir-6',
    'restricted',
    'verified',
    now,
    1,
    actor.id,
    now
  );

  const ev2Content = Buffer.from(
    `BOARD AUDIT & RISK COMMITTEE - Q3 2026 CYBERSECURITY BRIEFING MINUTES\nDate: 2026-09-24\nAgenda Item 4: SEC 17 CFR 229.106 Governance & Materiality Framework\nResolution: Committee approved updated materiality threshold matrix and quarterly CISO reporting cadence.\nQuorum: 5/5 Independent Directors Present`,
    'utf8'
  );
  const ev2Stored = storePrivateObject('evidence', DEFAULT_TENANT_ID, ev2Content);
  const ev2Id = 'ev-board-minutes-q3';
  db.prepare(`
    INSERT INTO evidence_items (
      id, tenant_id, title, description, filename, mime_type, size_bytes, sha256_hash,
      object_key, linked_type, linked_id, access_classification, integrity_status,
      last_verified_at, legal_hold, uploaded_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ev2Id,
    DEFAULT_TENANT_ID,
    'Q3 2026 Board Audit & Risk Committee Cybersecurity Minutes',
    'Approved minutes confirming independent board oversight for SEC 17 CFR 229.106 and SOC 2 CC1.2.',
    'q3_2026_board_minutes.txt',
    'text/plain',
    ev2Content.length,
    ev2Stored.sha256Hash,
    ev2Stored.objectKey,
    'control',
    'ctrl-soc2-cc1-2',
    'confidential',
    'verified',
    now,
    0,
    actor.id,
    now
  );

  // Seed Audit & Remediation Lifecycle (M07)
  const audit1Id = 'audit-2026-dora-soc2';
  db.prepare(`
    INSERT INTO audits (
      id, tenant_id, title, framework, scope, period_start, period_end,
      lead_auditor_id, test_procedures, sampling_notes, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    audit1Id,
    DEFAULT_TENANT_ID,
    'FY2026 Integrated DORA & SOC 2 Type II Readiness Audit',
    'AICPA SOC 2',
    'Incident management (IR-6/CC7.3), cryptographic evidence retention (AU-9/A.8.15), and third-party ICT governance (CC9.2).',
    '2026-10-01',
    '2026-12-31',
    actor.id,
    '1. Inspect incident triage timestamps for 25 sampled alerts.\n2. Recompute SHA-256 digests on 100% of restricted vault artifacts.\n3. Verify append-only DB triggers on audit_events ledger.',
    'Stratified sample of 25 production incidents and 12 critical ICT vendors.',
    'in_progress',
    now
  );

  db.prepare(`
    INSERT INTO audit_findings (
      id, tenant_id, audit_id, control_pk, title, severity, observation,
      root_cause, corrective_action, action_owner, due_date, status, evidence_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'fnd-1',
    DEFAULT_TENANT_ID,
    audit1Id,
    'ctrl-iso-a5-19',
    'Missing Exit Strategy Validation for Tier-1 Cloud Identity Subprocessor',
    'high',
    'Contractual SLA exists, but annual portability and exit-drill evidence has not been logged for the primary identity provider.',
    'Vendor governance workflow did not enforce exit-test attachment prior to annual renewal.',
    'Execute documented identity failover & data export tabletop drill and upload signed verification report to Evidence Vault.',
    'Claire Sterling (Chief Legal Officer)',
    '2026-12-22',
    'in_remediation',
    null,
    now
  );

  db.prepare(`
    INSERT INTO audit_findings (
      id, tenant_id, audit_id, control_pk, title, severity, observation,
      root_cause, corrective_action, action_owner, due_date, status, evidence_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'fnd-2',
    DEFAULT_TENANT_ID,
    audit1Id,
    'ctrl-nist-ir-6',
    'Update Incident Escalation Matrix for 24-Hour DORA Notification SLA',
    'medium',
    'Legacy runbook referenced 48-hour draft RTS window instead of enacted 24-hour early warning threshold.',
    'Runbook update lagged behind v2.0 DORA RTS publication.',
    'Revised SOAR playbook and conducted Q4 tabletop exercise verifying 6h 16m notification readiness.',
    'Elena Vance (CISO)',
    '2026-11-30',
    'pending_verification',
    ev1Id,
    now
  );

  // Seed historical monthly risk snapshots (showing progressive reduction of High & Critical items)
  const monthlySnapshots = [
    { month: '2026-07', inhHigh: 5, resHigh: 5, mod: 1, low: 0, avgRes: 15.2, avgInh: 18.4 },
    { month: '2026-08', inhHigh: 5, resHigh: 4, mod: 2, low: 0, avgRes: 13.5, avgInh: 18.0 },
    { month: '2026-09', inhHigh: 4, resHigh: 4, mod: 1, low: 1, avgRes: 12.1, avgInh: 16.8 },
    { month: '2026-10', inhHigh: 4, resHigh: 3, mod: 1, low: 1, avgRes: 10.6, avgInh: 16.2 },
    { month: '2026-11', inhHigh: 3, resHigh: 2, mod: 1, low: 1, avgRes: 8.8, avgInh: 15.0 },
    { month: '2026-12', inhHigh: 3, resHigh: 2, mod: 0, low: 2, avgRes: 7.5, avgInh: 15.0 },
  ];

  for (const snap of monthlySnapshots) {
    db.prepare(`
      INSERT OR IGNORE INTO risk_monthly_snapshots (
        id, tenant_id, month, inherent_high_critical_count, high_critical_count,
        moderate_count, low_count, avg_residual_score, avg_inherent_score, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `snap-${snap.month}`,
      DEFAULT_TENANT_ID,
      snap.month,
      snap.inhHigh,
      snap.resHigh,
      snap.mod,
      snap.low,
      snap.avgRes,
      snap.avgInh,
      now
    );
  }

  seedAdvancedGrcModules(db, DEFAULT_TENANT_ID, actor.fullName);

  // Record initial audit ledger events (M09)
  recordAuditEvent(db, {
    tenantId: DEFAULT_TENANT_ID,
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'corpus.initialized',
    resourceType: 'tenant',
    resourceId: DEFAULT_TENANT_ID,
    afterState: { sources: 2, controls: FRAMEWORK_CONTROLS.length, obligations: 3, risks: 4, evidence: 2 },
    payload: { initialized_by: actor.fullName },
  });
}

export function seedAdvancedGrcModules(
  db: Database.Database,
  tenantId = DEFAULT_TENANT_ID,
  actorName = 'System Administrator'
): void {
  const now = new Date().toISOString();
  const vendorCnt = (db.prepare('SELECT COUNT(*) as c FROM vendors WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
  if (vendorCnt === 0) {
    const vendors = [
      {
        id: 'vnd-cloud-idp',
        name: 'OktaShield Identity Cloud',
        service_category: 'Enterprise SSO & Workforce IAM',
        criticality_tier: 'Critical',
        data_access_level: 'restricted',
        soc2_iso_status: 'certified',
        exit_readiness_score: 62,
        residual_risk_score: 12,
        contract_renewal_date: '2027-03-31',
        owner: 'Claire Sterling (Chief Legal Officer)',
        status: 'under_review',
      },
      {
        id: 'vnd-payment-rail',
        name: 'EuroClear Instant Settlement Rail',
        service_category: 'Core Payment Clearing Infrastructure',
        criticality_tier: 'Critical',
        data_access_level: 'restricted',
        soc2_iso_status: 'certified',
        exit_readiness_score: 78,
        residual_risk_score: 9,
        contract_renewal_date: '2027-06-15',
        owner: 'Elena Vance (CISO)',
        status: 'active',
      },
      {
        id: 'vnd-siem-cloud',
        name: 'SentinelGrid Telemetry SaaS',
        service_category: 'Security Operations & Log Retention',
        criticality_tier: 'High',
        data_access_level: 'confidential',
        soc2_iso_status: 'gap_identified',
        exit_readiness_score: 45,
        residual_risk_score: 15,
        contract_renewal_date: '2027-01-30',
        owner: 'Marcus Thorne (VP Platform Engineering)',
        status: 'under_review',
      },
    ];
    for (const v of vendors) {
      db.prepare(`
        INSERT INTO vendors (
          id, tenant_id, name, service_category, criticality_tier, data_access_level,
          soc2_iso_status, exit_readiness_score, residual_risk_score, contract_renewal_date,
          owner, status, last_assessed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        v.id, tenantId, v.name, v.service_category, v.criticality_tier, v.data_access_level,
        v.soc2_iso_status, v.exit_readiness_score, v.residual_risk_score, v.contract_renewal_date,
        v.owner, v.status, now, now
      );
    }

    db.prepare(`
      INSERT INTO vendor_assessments (
        id, tenant_id, vendor_id, assessment_type, outcome, findings_summary, assessor, assessed_at, next_review_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'va-1', tenantId, 'vnd-cloud-idp', 'DORA ICT Exit & SOC 2 Type II Review', 'conditional',
      'SOC 2 Type II report clean; tabletop failover drill pending completion prior to Q1 renewal.',
      actorName, now.slice(0, 10), '2027-02-01'
    );
    db.prepare(`
      INSERT INTO vendor_assessments (
        id, tenant_id, vendor_id, assessment_type, outcome, findings_summary, assessor, assessed_at, next_review_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'va-2', tenantId, 'vnd-siem-cloud', 'Annual Subprocessor Security Questionnaire', 'failed',
      'EU data residency addendum missing signed subprocessor list update; remediation SLA set to 30 days.',
      actorName, now.slice(0, 10), '2027-01-10'
    );
  }

  const policyCnt = (db.prepare('SELECT COUNT(*) as c FROM policies WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
  if (policyCnt === 0) {
    const policies = [
      {
        id: 'pol-ir-24h',
        code: 'POL-SEC-001',
        title: 'Major ICT Incident Response & 24-Hour Statutory Notification Policy',
        category: 'Incident & Resilience',
        version: 'v3.2',
        owner: 'Elena Vance (CISO)',
        status: 'published',
        effective_date: '2026-10-01',
        next_review_date: '2027-10-01',
        summary: 'Mandates 3-hour severity triage, 24-hour DORA early-warning filing, and quarterly SOAR tabletop validation.',
      },
      {
        id: 'pol-ai-gov',
        code: 'POL-AI-004',
        title: 'Enterprise AI Governance & Human-in-the-Loop Verification Standard',
        category: 'AI & Data Governance',
        version: 'v1.4',
        owner: 'Compliance Architecture Lead',
        status: 'published',
        effective_date: '2026-09-15',
        next_review_date: '2027-03-15',
        summary: 'Requires delimiter-isolated retrieval, automated citation checking, and human Compliance Officer sign-off before policy adoption.',
      },
      {
        id: 'pol-tprm-exit',
        code: 'POL-TPRM-002',
        title: 'Critical ICT Third-Party Risk & Exit Readiness Policy',
        category: 'Third-Party Risk',
        version: 'v2.0',
        owner: 'Claire Sterling (Chief Legal Officer)',
        status: 'published',
        effective_date: '2026-08-01',
        next_review_date: '2027-08-01',
        summary: 'Enforces annual SOC 2 / ISO 27001 attestation and tested portability drills for all Critical-tier cloud subprocessors.',
      },
    ];
    for (const p of policies) {
      db.prepare(`
        INSERT INTO policies (
          id, tenant_id, code, title, category, version, owner, status, effective_date, next_review_date, summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        p.id, tenantId, p.code, p.title, p.category, p.version, p.owner, p.status,
        p.effective_date, p.next_review_date, p.summary, now
      );
    }

    db.prepare(`
      INSERT INTO policy_exceptions (
        id, tenant_id, policy_id, requester, business_justification, compensating_controls, expires_at, status, approver_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'pex-1', tenantId, 'pol-tprm-exit', 'Marcus Thorne (VP Platform Engineering)',
      'Legacy telemetry ingest cluster requires 45-day dual-write migration before switching log vendor.',
      'Encrypted S3 mirror + daily SHA-256 checksum reconciliation.',
      '2027-01-25', 'approved', actorName, now
    );
  }

  const kriCnt = (db.prepare('SELECT COUNT(*) as c FROM kri_metrics WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
  if (kriCnt === 0) {
    const kris = [
      {
        id: 'kri-mttc',
        name: 'Mean Time to Classify Critical Security Alerts',
        category: 'Incident Response',
        current_value: 2.8,
        unit: 'hrs',
        target_threshold: 4.0,
        critical_threshold: 12.0,
        direction: 'lower_is_better',
        status: 'healthy',
        linked_control_code: 'IR-6',
        owner: 'SOC Automation Team',
      },
      {
        id: 'kri-vault-hash',
        name: 'Cryptographic Evidence Vault Integrity Pass Rate',
        category: 'Audit Assurance',
        current_value: 100.0,
        unit: '%',
        target_threshold: 100.0,
        critical_threshold: 99.0,
        direction: 'higher_is_better',
        status: 'healthy',
        linked_control_code: 'AU-9',
        owner: 'Marcus Thorne',
      },
      {
        id: 'kri-vendor-exit',
        name: 'Critical ICT Vendors with Verified Exit Drills',
        category: 'Third-Party Risk',
        current_value: 50.0,
        unit: '%',
        target_threshold: 95.0,
        critical_threshold: 75.0,
        direction: 'higher_is_better',
        status: 'breached',
        linked_control_code: 'A.5.19',
        owner: 'Claire Sterling',
      },
      {
        id: 'kri-patch-sla',
        name: 'High/Critical Vulnerability 14-Day Patch Compliance',
        category: 'Infrastructure Security',
        current_value: 88.5,
        unit: '%',
        target_threshold: 95.0,
        critical_threshold: 85.0,
        direction: 'higher_is_better',
        status: 'warning',
        linked_control_code: 'SI-7',
        owner: 'Platform Security',
      },
    ];
    for (const k of kris) {
      db.prepare(`
        INSERT INTO kri_metrics (
          id, tenant_id, name, category, current_value, unit, target_threshold, critical_threshold,
          direction, status, linked_control_code, owner, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        k.id, tenantId, k.name, k.category, k.current_value, k.unit, k.target_threshold, k.critical_threshold,
        k.direction, k.status, k.linked_control_code, k.owner, now
      );
    }

    db.prepare(`
      INSERT INTO control_tests (
        id, tenant_id, control_pk, test_method, sample_size, exceptions_found, effectiveness, tester_name, notes, tested_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ctest-1', tenantId, 'ctrl-nist-au-9', 'automated_telemetry', 48, 0, 'effective',
      'Security & Control Engineer', '100% of audit_events hash chain links and vault SHA-256 digests verified clean.', now
    );
    db.prepare(`
      INSERT INTO control_tests (
        id, tenant_id, control_pk, test_method, sample_size, exceptions_found, effectiveness, tester_name, notes, tested_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ctest-2', tenantId, 'ctrl-iso-a5-19', 'sampling_inspection', 6, 2, 'partially_effective',
      'Vendor Risk Specialist', 'Two Tier-1 subprocessors missing current-year exit portability drill artifacts.', now
    );

    const incDetected = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const incDeadline = new Date(Date.now() + 18 * 3_600_000).toISOString();
    db.prepare(`
      INSERT INTO security_incidents (
        id, tenant_id, title, severity, regulatory_sla_hours, detected_at, sla_deadline,
        notification_submitted, containment_status, lead_responder, root_cause_summary, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'inc-1', tenantId, 'API Gateway Rate-Limiter Anomalous Burst (EU-West Edge)', 'high', 24,
      incDetected, incDeadline, 0, 'contained', 'Elena Vance (CISO)',
      'Automated WAF throttled credential-stuffing burst from ASN cluster; zero customer PII exposure confirmed.', now
    );
  }

  const bcmCnt = (db.prepare('SELECT COUNT(*) as c FROM bcm_plans WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
  if (bcmCnt === 0) {
    db.prepare(`
      INSERT INTO bcm_plans (
        id, tenant_id, business_process, criticality, rto_hours, rpo_hours,
        failover_strategy, last_drill_date, drill_outcome, next_drill_date, owner
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'bcm-1', tenantId, 'Core Instant Payment Clearing & Settlement', 'tier_1_mission_critical',
      2.0, 0.25, 'Active-Active multi-region Kubernetes failover with synchronous ledger replication',
      '2026-10-18', 'passed', '2027-01-18', 'Elena Vance (CISO)'
    );
    db.prepare(`
      INSERT INTO bcm_plans (
        id, tenant_id, business_process, criticality, rto_hours, rpo_hours,
        failover_strategy, last_drill_date, drill_outcome, next_drill_date, owner
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'bcm-2', tenantId, 'Enterprise Workforce SSO & Identity Federation', 'tier_1_mission_critical',
      4.0, 1.0, 'Secondary warm-standby SAML IdP break-glass cutover runbook',
      '2026-05-12', 'overdue', '2026-12-20', 'Claire Sterling (Chief Legal Officer)'
    );

    db.prepare(`
      INSERT INTO privacy_ropa (
        id, tenant_id, processing_activity, lawful_basis, data_subjects, data_categories,
        cross_border_transfer, retention_period, dpia_status, dpo_owner, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ropa-1', tenantId, 'Customer AML / KYC Identity Verification & Fraud Telemetry',
      'Legal Obligation (EU AMLD6 / PSD2)', 'Retail & Institutional Banking Customers',
      'Government ID hashes, IBAN, IP telemetry, Sanctions screening logs',
      'EU/EEA Primary + UK Adequacy Decision', '7 Years Post-Relationship', 'approved',
      'Privacy & Policy Counsel (DPO)', now
    );
    db.prepare(`
      INSERT INTO privacy_ropa (
        id, tenant_id, processing_activity, lawful_basis, data_subjects, data_categories,
        cross_border_transfer, retention_period, dpia_status, dpo_owner, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ropa-2', tenantId, 'Grounded AI Regulatory Document & Obligation Synthesis',
      'Legitimate Interest (Compliance Governance)', 'Internal Compliance Officers & Auditors',
      'Regulatory statutes, internal control metadata (zero customer PII)',
      'Region-pinned Vertex / Gemini API endpoint', '3 Years Audit Trail', 'approved',
      'Privacy & Policy Counsel (DPO)', now
    );
  }
}
