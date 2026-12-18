import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { config } from './config.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(config.dbPath);
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    initSchema(dbInstance);
    seedInitialData(dbInstance);
  }
  return dbInstance;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      attachments_json TEXT,
      task_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      ticket_code TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      assigned_team TEXT NOT NULL,
      resolution_notes TEXT NOT NULL DEFAULT '',
      source_conversation_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ticket_history (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      category TEXT NOT NULL,
      content_text TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      embedding_status TEXT NOT NULL DEFAULT 'pending',
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      embedding_json TEXT,
      token_estimate INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      memory_type TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      user_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      conversation_id TEXT,
      user_request TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Other',
      current_stage TEXT NOT NULL DEFAULT 'UNDERSTANDING',
      plan_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending',
      pending_approval_json TEXT,
      final_response TEXT,
      error_message TEXT,
      iteration_count INTEGER NOT NULL DEFAULT 0,
      tool_call_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS task_steps (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      step_order INTEGER NOT NULL,
      stage TEXT NOT NULL,
      summary TEXT NOT NULL,
      status TEXT NOT NULL,
      details_json TEXT,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tool_executions (
      id TEXT PRIMARY KEY,
      task_id TEXT,
      user_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      arguments_json TEXT NOT NULL,
      result_json TEXT,
      status TEXT NOT NULL,
      error_message TEXT,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      retries INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflow_definitions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      required_tools_json TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      ticket_id TEXT,
      channel TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      delivery_mode TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      event_type TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      outcome TEXT NOT NULL,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evaluation_runs (
      id TEXT PRIMARY KEY,
      run_by TEXT NOT NULL,
      total_cases INTEGER NOT NULL,
      passed_cases INTEGER NOT NULL,
      classification_accuracy REAL NOT NULL,
      tool_selection_accuracy REAL NOT NULL,
      tool_execution_success_rate REAL NOT NULL,
      safety_pass_rate REAL NOT NULL,
      rag_relevance_rate REAL NOT NULL,
      avg_latency_ms REAL NOT NULL,
      results_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_user_status ON tickets(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_created ON agent_tasks(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tool_exec_task ON tool_executions(task_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_chunks_doc ON knowledge_chunks(document_id);
    CREATE INDEX IF NOT EXISTS idx_memories_user ON memories(user_id, memory_type);
  `);
}

function seedInitialData(db: DatabaseSync): void {
  const docCountRow = db.prepare('SELECT COUNT(*) as count FROM knowledge_documents').get() as { count: number };
  if (docCountRow.count === 0) {
    const now = new Date().toISOString();
    const sampleDocs = [
      {
        title: 'Wi-Fi Connectivity & No-Internet Troubleshooting Runbook',
        filename: 'wifi_troubleshooting.txt',
        category: 'Network',
        content: `Wi-Fi Connected Without Internet Access Troubleshooting Guide

1. Symptom: Device shows Wi-Fi connected, but browsers fail to load websites.
2. Root Causes:
   - Stale DHCP lease or IP conflict on local adapter.
   - Unreachable or misconfigured DNS resolver.
   - Captive portal authentication pending on corporate guest SSID.
   - VPN split-tunnel route overriding default gateway.
3. Safe Diagnostic Steps:
   - Run DNS Lookup on external hostnames (e.g. cloudflare.com, google.com) to isolate DNS failure vs IP routing loss.
   - Run Network Connectivity Check against approved endpoints (1.1.1.1, dns.google) to verify outbound HTTPS/TCP reachability.
   - Instruct user to disconnect/reconnect VPN client and test again.
   - Advise flushing local DNS cache (ipconfig /flushdns on Windows or dscacheutil -flushcache on macOS) and renewing DHCP lease.
4. Escalation Criteria:
   - If multiple users on the same floor/SSID experience packet loss or DNS timeout, create a High-priority Network ticket assigned to Network Operations.`
      },
      {
        title: 'Windows Operating System Errors & BSOD Recovery Guide',
        filename: 'windows_os_errors.txt',
        category: 'Software',
        content: `Windows Operating System Error & Crash Resolution Runbook

1. Common Error Codes:
   - CRITICAL_PROCESS_DIED / 0x000000EF: Corrupted system binary or failing storage controller driver.
   - 0x80070005 (Access Denied during Windows Update): Insufficient permissions or blocked SoftwareDistribution cache.
   - Application Side-by-Side Configuration Error: Missing Visual C++ Redistributable runtime.
2. Troubleshooting Steps:
   - Collect uploaded Event Viewer or CBS.log / setupapi.dev.log files and run Error Log Analyzer.
   - Recommend running Deployment Image Servicing and Management (DISM /Online /Cleanup-Image /RestoreHealth) followed by sfc /scannow from an elevated prompt (with user consent).
   - Check available free disk space (minimum 15 GB required for feature updates).
   - Verify recent driver updates in Device Manager and roll back unstable GPU/NIC drivers.
3. Escalation:
   - Repeated hardware bugchecks (WHEA_UNCORRECTABLE_ERROR) should be escalated to Endpoint Hardware Engineering.`
      },
      {
        title: 'Enterprise Printer Connectivity & Spooler Troubleshooting',
        filename: 'printer_connectivity.txt',
        category: 'Hardware',
        content: `Network & USB Printer Connectivity Troubleshooting Guide

1. Common Symptoms:
   - Print jobs stuck in "Spooling" or "Offline" status.
   - Printer unreachable after office subnet migration.
2. Troubleshooting Steps:
   - Verify user is connected to the corporate VLAN (not Guest Wi-Fi) since printers are isolated from guest networks.
   - Confirm print server hostname resolution using DNS Lookup if a print server FQDN is provided.
   - Guide user to restart the Print Spooler service via services.msc (or clear C:\\Windows\\System32\\spool\\PRINTERS if jobs are corrupted, with admin permission).
   - Re-add TCP/IP port using the printer's static IPv4 reservation listed on the device label.
3. Escalation:
   - Hardware paper jams with error codes 49.xx or fuser faults require a Hardware Facilities ticket.`
      },
      {
        title: 'Enterprise Software Installation & Dependency Resolution',
        filename: 'software_installation.txt',
        category: 'Software',
        content: `Approved Software Installation & Package Failure Guide

1. Common Failures:
   - Error 1603 (Fatal error during MSI installation): Pending OS reboot or locked installer mutex.
   - TLS / Certificate Chain Error during package download: Corporate proxy root CA not trusted by CLI tool (npm, pip, git).
   - Insufficient privilege elevation for system-wide installers.
2. Resolution Steps:
   - Check installer logs via Error Log Analyzer to identify exact exit code (1603, 1618, EACCES, SELF_SIGNED_CERT_IN_CHAIN).
   - Advise completing pending Windows/macOS restarts before retrying installation.
   - Verify approved software catalog availability in Company Portal / Jamf Self Service before requesting manual admin elevation.
   - For proxy certificate issues, configure the tool's CA bundle path to the approved corporate root certificate.`
      },
      {
        title: 'Password Reset, MFA Lockout & Account Access Playbook',
        filename: 'password_account_issues.txt',
        category: 'Account access',
        content: `Account Access, SSO & MFA Lockout Recovery Guide

1. Policy & Security Guardrails:
   - Never bypass identity verification or modify user permissions autonomously.
   - Temporary password resets and MFA token re-enrollment require explicit identity verification and Security/IAM approval.
2. Common Issues:
   - Account locked after 5 failed SSO attempts (auto-unlocks after 15 minutes unless repeated brute-force detected).
   - Authenticator app device replacement causing MFA push failures.
   - Password expiration on cached VPN credentials.
3. Resolution Workflow:
   - Ask user whether they see "Account Locked", "Invalid Credentials", or "MFA Verification Failed".
   - Direct user to self-service password reset portal when eligible.
   - If hardware token lost or account remains locked, create an Account access ticket assigned to Identity & Access Management (IAM).`
      },
      {
        title: 'Corporate Email (IMAP/SMTP/Exchange) Configuration Guide',
        filename: 'email_configuration.txt',
        category: 'Email',
        content: `Corporate Email Client & Exchange Connectivity Guide

1. Common Issues:
   - Outlook / Mail app stuck on "Disconnected" or repeatedly prompting for password.
   - Undeliverable mail (550 5.7.1 Relay Denied or SPF/DKIM validation failure).
   - Autodiscover failing on external networks.
2. Diagnostic Checks:
   - Perform DNS Lookup on the mail domain (MX and TXT/SPF records) to verify external mail routing.
   - Check Network Connectivity to mail gateway endpoints.
   - Inspect client sync logs for OAuth2 Modern Authentication token expiry (error AADSTS50076 / 401 Unauthorized).
3. Troubleshooting Steps:
   - Confirm Modern Authentication (OAuth2) is enabled instead of legacy basic auth.
   - Rebuild corrupted local OST profile cache after backing up local archives.
   - Escalate persistent server-side mailbox quota or transport rule blocks to Messaging Operations.`
      },
    ];

    const insertDoc = db.prepare(`
      INSERT INTO knowledge_documents (id, user_id, title, filename, file_type, category, content_text, chunk_count, embedding_status, is_sample, created_at)
      VALUES (?, 'system', ?, ?, 'txt', ?, ?, ?, 'pending', 1, ?)
    `);
    const insertChunk = db.prepare(`
      INSERT INTO knowledge_chunks (id, document_id, chunk_index, content, embedding_json, token_estimate)
      VALUES (?, ?, ?, ?, NULL, ?)
    `);

    for (const doc of sampleDocs) {
      const docId = crypto.randomUUID();
      const chunks = splitTextIntoChunks(doc.content, 520, 90);
      insertDoc.run(docId, doc.title, doc.filename, doc.category, doc.content, chunks.length, now);
      chunks.forEach((chunkText, idx) => {
        insertChunk.run(crypto.randomUUID(), docId, idx, chunkText, Math.ceil(chunkText.length / 4));
      });
    }
  }

  const wfCountRow = db.prepare('SELECT COUNT(*) as count FROM workflow_definitions').get() as { count: number };
  if (wfCountRow.count === 0) {
    const now = new Date().toISOString();
    const defaultWorkflows = [
      {
        name: 'Network Troubleshooting',
        description: 'End-to-end diagnostic workflow that searches network KB runbooks, checks approved host connectivity, runs DNS resolution, and summarizes next steps.',
        category: 'Network',
        requiredTools: ['knowledge_search', 'network_connectivity_checker', 'dns_lookup', 'troubleshooting_summarizer'],
        steps: [
          { order: 1, title: 'Search Wi-Fi & Network Runbooks', tool: 'knowledge_search', action: 'Retrieve relevant network troubleshooting guides' },
          { order: 2, title: 'Check Approved Network Connectivity', tool: 'network_connectivity_checker', action: 'Verify TCP/HTTPS reachability and latency to approved endpoints' },
          { order: 3, title: 'Perform DNS Resolution Lookup', tool: 'dns_lookup', action: 'Resolve target hostname IPv4/IPv6 records' },
          { order: 4, title: 'Generate Troubleshooting Summary', tool: 'troubleshooting_summarizer', action: 'Analyze diagnostic outputs and recommend remediation steps' },
        ],
      },
      {
        name: 'Automatic Ticket Creation',
        description: 'Classifies the reported IT issue, checks knowledge base context, requests user confirmation when required, and files a structured support ticket.',
        category: 'Ticketing',
        requiredTools: ['knowledge_search', 'ticket_manager', 'notification_service'],
        steps: [
          { order: 1, title: 'Search Existing Knowledge Base', tool: 'knowledge_search', action: 'Verify if immediate self-service guidance exists' },
          { order: 2, title: 'Create Support Ticket', tool: 'ticket_manager', action: 'Create categorized and prioritized support ticket in SQLite' },
          { order: 3, title: 'Dispatch Ticket Notification', tool: 'notification_service', action: 'Record confirmation notification for the requester' },
        ],
      },
      {
        name: 'Error Log Analysis',
        description: 'Parses uploaded application or OS error logs safely without executing embedded instructions, correlates errors against KB docs, and produces a repair plan.',
        category: 'Software',
        requiredTools: ['error_log_analyzer', 'knowledge_search', 'troubleshooting_summarizer'],
        steps: [
          { order: 1, title: 'Extract & Classify Log Errors', tool: 'error_log_analyzer', action: 'Safely parse error signatures and stack traces' },
          { order: 2, title: 'Match KB Documentation', tool: 'knowledge_search', action: 'Retrieve documentation matching extracted error codes' },
          { order: 3, title: 'Compile Diagnostic Report', tool: 'troubleshooting_summarizer', action: 'Produce root-cause report and prioritized action plan' },
        ],
      },
      {
        name: 'Unresolved Issue Escalation',
        description: 'Audits an existing open ticket, prepares an escalation summary, enforces human approval, escalates priority/team, and notifies on-call engineering.',
        category: 'Escalation',
        requiredTools: ['ticket_manager', 'troubleshooting_summarizer', 'notification_service'],
        steps: [
          { order: 1, title: 'Retrieve Ticket State & History', tool: 'ticket_manager', action: 'Load current ticket details and diagnostic notes' },
          { order: 2, title: 'Prepare Escalation Brief', tool: 'troubleshooting_summarizer', action: 'Synthesize unresolved symptoms and attempted fixes' },
          { order: 3, title: 'Escalate Ticket (Requires Approval)', tool: 'ticket_manager', action: 'Escalate ticket status and notify Tier-2 operations' },
          { order: 4, title: 'Record Escalation Alert', tool: 'notification_service', action: 'Emit escalation notification event' },
        ],
      },
    ];

    const insertWf = db.prepare(`
      INSERT INTO workflow_definitions (id, user_id, name, description, category, steps_json, required_tools_json, is_default, created_at, updated_at)
      VALUES (?, 'system', ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const wf of defaultWorkflows) {
      insertWf.run(
        crypto.randomUUID(),
        wf.name,
        wf.description,
        wf.category,
        JSON.stringify(wf.steps),
        JSON.stringify(wf.requiredTools),
        now,
        now
      );
    }
  }
}

export function splitTextIntoChunks(text: string, chunkSize = 550, overlap = 90): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];

  const paragraphs = cleaned.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if ((current + '\n\n' + trimmed).trim().length <= chunkSize) {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    } else {
      if (current) {
        chunks.push(current);
        const tail = current.slice(-overlap);
        current = `${tail}\n${trimmed}`.trim();
      } else {
        // Split very long paragraph by sentence/window
        let start = 0;
        while (start < trimmed.length) {
          const slice = trimmed.slice(start, start + chunkSize);
          chunks.push(slice.trim());
          start += chunkSize - overlap;
        }
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
