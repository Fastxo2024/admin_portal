// cron.js  (CommonJS)
const cron = require('node-cron');
const mysql = require('mysql2/promise');

const TZ = 'America/La_Paz';
const CRON_EXPR = process.env.CRON_EXPR || '20 10 * * *'; // 10:05 La Paz (cambia a '6 10 * * *' para 10:06)

const BILLING_WEBHOOK = 'https://n8n.uqminds.org/webhook/d005f867-3f6f-415e-8068-57d6b22b691a';
const MANAGEMENT_STATUS = process.env.MANAGEMENT_STATUS || 'TRIAL';
const MANAGEMENT_DATE = process.env.MANAGEMENT_DATE || '';
const COMPANY_NAME = process.env.COMPANY_NAME || 'Acme Inc.';
const COMPANY_KEY = process.env.COMPANY_KEY || 'default';
const EMAIL_FOR_INVOICE = process.env.EMAIL_FOR_INVOICE || ''; // 📧 Email para recibir facturas
const USER_PRICE = Number(process.env.USER_PRICE || 0); // 💰 Rate por usuario
const AI_PRICE = Number(process.env.AI_PRICE || 0); // 🤖 Rate por AI report
const AI_BILLING_ENABLED = process.env.AI_BILLING_ENABLED === 'true'; // Enable AI billing
const DB_URL = process.env.DATABASE_URL;

let pool = null;
async function getPool() {
  if (pool) return pool;
  if (!DB_URL) throw new Error('DATABASE_URL no definido');
  pool = await mysql.createPool(DB_URL);
  return pool;
}

// Helpers de fecha (zona America/La_Paz)
function localParts(tz, d = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, dd] = f.format(d).split('-').map(Number);
  return { y, m, d: dd };
}
function localYmd(tz, d = new Date()) {
  const { y, m, d: dd } = localParts(tz, d);
  return `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}
function isBeforeLocalDate(tz, compareYmd, d = new Date()) {
  if (!compareYmd) return false;
  const { y, m, d: dd } = localParts(tz, d);
  const [cy, cm, cd] = compareYmd.split('-').map(Number);
  if (y !== cy) return y < cy;
  if (m !== cm) return m < cm;
  return dd < cd;
}

// DB snapshot
async function getBillingSnapshot(companyKey) {
  const pool = await getPool();
  const conn = await pool.getConnection();
  try {
    const [[{ users }]] = await conn.query(`SELECT COUNT(*) AS users FROM users WHERE company_key = ?`, [companyKey]);
    const [[{ clients }]] = await conn.query(`SELECT COUNT(*) AS clients FROM clients WHERE company_key = ?`, [companyKey]);
    const [[{ providers }]] = await conn.query(`SELECT COUNT(*) AS providers FROM providers WHERE company_key = ?`, [companyKey]);
    const [[{ admins }]] = await conn.query(`SELECT COUNT(*) AS admins FROM users WHERE company_key = ? AND role = 'admin'`, [companyKey]);

    // Get billing plan rate (fallback to env USER_PRICE)
    const [[plan]] = await conn.query(
      `SELECT rate_per_user FROM billing_plan WHERE company_key = ? ORDER BY updated_at DESC LIMIT 1`, [companyKey]
    );

    // Count AI Reports generated (from ai_usage_logs table)
    let aiReports = 0;
    try {
      const [[{ count }]] = await conn.query(
        `SELECT COUNT(*) AS count FROM ai_usage_logs WHERE company_key = ? AND session_type = 'report_query'`,
        [companyKey]
      );
      aiReports = Number(count || 0);
    } catch (err) {
      console.warn('[getBillingSnapshot] AI reports table not found or error:', err.message);
    }

    return {
      users: Number(users),
      clients: Number(clients),
      providers: Number(providers),
      admins: Number(admins),
      ratePerUser: Number(plan?.rate_per_user ?? USER_PRICE ?? 0),
      aiReports,
    };
  } finally { conn.release(); }
}

// POST al webhook (envía JSON con emailTo, subject, emailDescription)
async function postInvoice({ emailTo, subject, emailDescription }) {
  const payload = {
    emailTo,
    subject,
    emailDescription
  };

  const resp = await fetch(BILLING_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const text = await resp.text();
  console.log('[billing-cron] POST n8n ->', resp.status, text.slice(0, 200));
  if (!resp.ok) throw new Error(`Webhook respondió ${resp.status}`);
}

// Job principal
async function runBilling() {
  const nowLP = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, dateStyle: 'short', timeStyle: 'medium', hour12: false }).format(new Date());
  const timestamp = new Date().toISOString();
  const hostname = require('os').hostname();

  console.log('='.repeat(80));
  console.log(`[${timestamp}] [BILLING-CRON] ======== BILLING RUN STARTED ========`);
  console.log(`[${timestamp}] [BILLING-CRON] Local Time (La Paz): ${nowLP}`);
  console.log(`[${timestamp}] [BILLING-CRON] Company: ${COMPANY_NAME} (${COMPANY_KEY})`);
  console.log(`[${timestamp}] [BILLING-CRON] Management Status: ${MANAGEMENT_STATUS}`);
  console.log(`[${timestamp}] [BILLING-CRON] Management Date: ${MANAGEMENT_DATE || 'NOT SET'}`);

  if (MANAGEMENT_DATE && isBeforeLocalDate(TZ, MANAGEMENT_DATE)) {
    console.log(`[${timestamp}] [BILLING-CRON] SKIPPED: Before MANAGEMENT_DATE (${MANAGEMENT_DATE}), no action taken`);
    console.log('='.repeat(80));
    return;
  }

  console.log(`[${timestamp}] [BILLING-CRON] Fetching billing snapshot from database...`);
  const { users, clients, providers, admins, ratePerUser, aiReports } = await getBillingSnapshot(COMPANY_KEY);

  // Calculate Active Users (admins + providers for billing)
  const activeUsers = admins + providers;
  const userRate = ratePerUser || USER_PRICE;
  const userFees = activeUsers * userRate;

  // Calculate AI Reports (if enabled)
  const aiRate = AI_PRICE;
  const aiFees = AI_BILLING_ENABLED ? (aiReports * aiRate) : 0;

  // Total
  const totalFees = userFees + aiFees;

  const todayDate = localYmd(TZ);
  const subject = `${todayDate} — Scheduled Invoice (${MANAGEMENT_STATUS})`;
  const envFile = process.env.ENV_FILE || '/root/vivace-api/.env.' + COMPANY_KEY;

  // Generate HTML Description
  const emailDescription = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Invoice</title>
  <style>
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #1f2937;
      background-color: #f9fafb;
      line-height: 1.6;
    }
    .email-container {
      max-width: 600px;
      margin: 40px auto;
      background: #ffffff;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.07);
    }
    .header {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 40px 30px;
      text-align: center;
    }
    .header h1 {
      margin: 0 0 8px 0;
      font-size: 28px;
      font-weight: 600;
    }
    .header p {
      margin: 4px 0;
      opacity: 0.95;
      font-size: 16px;
    }
    .header .issued {
      margin-top: 12px;
      font-size: 13px;
      opacity: 0.85;
    }
    .content {
      padding: 30px;
    }
    .invoice-table {
      width: 100%;
      border-collapse: collapse;
      margin: 20px 0;
    }
    .invoice-table thead {
      background-color: #f3f4f6;
    }
    .invoice-table th {
      padding: 12px 16px;
      text-align: left;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #6b7280;
      border-bottom: 2px solid #e5e7eb;
    }
    .invoice-table td {
      padding: 16px;
      border-bottom: 1px solid #f3f4f6;
      vertical-align: top;
    }
    .item-name {
      font-weight: 600;
      color: #111827;
      margin-bottom: 4px;
    }
    .item-desc {
      font-size: 13px;
      color: #6b7280;
    }
    .total-section {
      margin-top: 24px;
      padding: 20px;
      background: linear-gradient(135deg, #667eea15 0%, #764ba215 100%);
      border-radius: 8px;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 0;
    }
    .total-label {
      font-size: 15px;
      color: #4b5563;
    }
    .total-amount {
      font-size: 24px;
      font-weight: 700;
      color: #111827;
    }
    .detail-section {
      margin-top: 20px;
      padding: 16px;
      background-color: #f9fafb;
      border-radius: 6px;
      font-size: 13px;
      color: #6b7280;
    }
    .footer {
      margin-top: 30px;
      padding-top: 20px;
      border-top: 1px solid #e5e7eb;
      text-align: center;
      font-size: 13px;
      color: #9ca3af;
    }
  </style>
</head>
<body>
  <div class="email-container">
    <div class="header">
      <h1>${COMPANY_NAME}</h1>
      <p>${todayDate} — Scheduled Invoice (${MANAGEMENT_STATUS})</p>
      <p class="issued">Issued on ${todayDate}</p>
    </div>
    
    <div class="content">
      <table class="invoice-table" role="presentation">
        <thead>
          <tr>
            <th>QUANTITY</th>
            <th style="text-align: right;">RATE</th>
            <th style="text-align: right;">TOTAL</th>
            <th>COMPANY NAME</th>
            <th>DETAIL</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${activeUsers}</td>
            <td style="text-align: right;">$${userRate.toFixed(2)}</td>
            <td style="text-align: right;">$${userFees.toFixed(2)}</td>
            <td>${COMPANY_NAME}</td>
            <td>${clients} clients, ${providers} providers, ${admins} admins — host=${hostname} envFile=${envFile}</td>
          </tr>
        </tbody>
      </table>

      ${AI_BILLING_ENABLED && aiReports > 0 ? `
      <div style="margin: 20px 0; padding: 16px; background-color: #f0f9ff; border-left: 4px solid #3b82f6; border-radius: 4px;">
        <div class="item-name" style="color: #1e40af;">AI Reports Generated</div>
        <div style="margin-top: 8px; color: #475569;">
          <strong>${aiReports}</strong> reports × <strong>$${aiRate.toFixed(2)}</strong> = <strong style="color: #1e40af;">$${aiFees.toFixed(2)}</strong>
        </div>
      </div>
      ` : ''}

      <div class="total-section">
        <div class="total-row">
          <div class="total-label">
            <strong>Subtotal • ${activeUsers} units × $${userRate.toFixed(2)}</strong>
          </div>
          <div class="total-amount">$${totalFees.toFixed(2)}</div>
        </div>
      </div>

      <div class="footer">
        This summary shows the charge details for your system usage.<br>
        If you have any questions, please reply to this email.
      </div>
    </div>
  </div>
</body>
</html>
  `.trim();

  console.log(`[${timestamp}] [BILLING-CRON] Invoice Summary:`, {
    COMPANY_NAME,
    ACTIVE_USERS: activeUsers,
    USER_RATE: `$${userRate.toFixed(2)}`,
    USER_FEES: `$${userFees.toFixed(2)}`,
    AI_REPORTS: aiReports,
    AI_RATE: `$${aiRate.toFixed(2)}`,
    AI_FEES: `$${aiFees.toFixed(2)}`,
    TOTAL: `$${totalFees.toFixed(2)}`,
    EMAIL_TO: EMAIL_FOR_INVOICE || 'NOT SET',
  });

  console.log(`[${timestamp}] [BILLING-CRON] Sending invoice to n8n webhook...`);
  await postInvoice({
    emailTo: EMAIL_FOR_INVOICE,
    subject: subject,
    emailDescription: emailDescription,
  });

  console.log(`[${timestamp}] [BILLING-CRON] ======== BILLING RUN COMPLETED SUCCESSFULLY ========`);
  console.log('='.repeat(80));
}

// === Scheduler ===
console.log(`[billing-cron] Boot: TZ=${TZ} CRON="${CRON_EXPR}" nowUTC=${new Date().toISOString()}`);
if (!cron.validate(CRON_EXPR)) {
  console.error('[billing-cron] EXPRESIÓN CRON INVÁLIDA:', CRON_EXPR);
}

cron.schedule(CRON_EXPR, async () => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [BILLING-CRON] ⏰ CRON TICK DETECTED`);

  // 1. Run Legacy Billing
  console.log(`[${timestamp}] [BILLING-CRON] Executing runBilling()...`);
  runBilling().catch(err => console.error(`[${timestamp}] [BILLING-CRON] ❌ ERROR in runBilling:`, err));

  // 2. Run Subscription Enforcement (via internal API)
  try {
    console.log(`[${timestamp}] [BILLING-CRON] Calling Subscription Check API...`);
    // Assuming running on localhost port 9002 based on package.json start script
    const res = await fetch('http://localhost:9002/api/cron/subscription-check', { method: 'POST' });
    const txt = await res.text();
    console.log(`[${timestamp}] [BILLING-CRON] Subscription Check Result: ${res.status} ${txt}`);
  } catch (err) {
    console.error(`[${timestamp}] [BILLING-CRON] ❌ ERROR calling Subscription API:`, err);
  }

}, { timezone: TZ });

console.log(`[billing-cron] Scheduler activo (${CRON_EXPR} ${TZ} daily).`);

// Exponer para pruebas manuales (docker exec …)
global.runBilling = runBilling;

// Shutdown limpio
async function shutdown(sig) {
  try { await pool?.end(); } catch { }
  finally { process.exit(0); }
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// (Opcional) Forzar una corrida al boot para verificar end-to-end
if (process.env.FORCE_RUN_ON_BOOT === '1') {
  runBilling().catch(e => console.error('[billing-cron] boot-run ERROR:', e?.stack || e));
}
