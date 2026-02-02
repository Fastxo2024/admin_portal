type CompanyKey = string; // lo que recibes del combo (ambiente/tenant)

export interface TenantCounts {
  clients: number;
  providers: number;
  admins: number;
  totalUsers: number; // normalmente = clients + providers + admins (+ otros roles si aplica)
  ai_templates?: number; // ALL AI-generated reports (for billing)
}

export interface BuildInvoiceInput {
  company: CompanyKey;
  managementStatus: 'TRIAL' | 'ACTIVE' | string;
  managementDateIso: string; // env MANAGEMENT_DATE
  counts: TenantCounts;
  userRate: number; // costo por usuario
  aiRate?: number; // cost per AI template (optional)
  runDateIso?: string; // opcional para pruebas
}

/** Texto en DETAIL, ej: "58 clients, 31 providers, 2 admins, 5 AI reports" */
export function detailString(c: TenantCounts): string {
  const parts = [`${c.clients} clients`, `${c.providers} providers`, `${c.admins} admins`];
  if (c.ai_templates && c.ai_templates > 0) {
    parts.push(`${c.ai_templates} AI report${c.ai_templates !== 1 ? 's' : ''}`);
  }
  return parts.join(', ');
}

/** Arma el objeto que espera tu n8n (en body.*) */
export function buildInvoiceBody(input: BuildInvoiceInput) {
  const runDate = input.runDateIso ?? todayUtcMinus4();
  const DESCRIPTION = `${runDate} - scheduled Invoice Notification`;
  const QUANTITY = input.counts.totalUsers;
  const RATE = input.userRate;
  const USER_TOTAL = +(QUANTITY * RATE).toFixed(2);

  // AI reports calculation (all generated reports, not just templates)
  const AI_QUANTITY = input.counts.ai_templates || 0;
  const AI_RATE = input.aiRate || 0;
  const AI_TOTAL = +(AI_QUANTITY * AI_RATE).toFixed(2);

  const TOTAL = +(USER_TOTAL + AI_TOTAL).toFixed(2);
  const COMPANY_NAME = input.company;
  const DETAIL = detailString(input.counts);

  return {
    body: {
      DESCRIPTION,
      QUANTITY,
      RATE,
      TOTAL, // ← Now includes AI fees
      COMPANY_NAME,
      DETAIL, // ← Now includes "X AI reports"
      USER_TOTAL, // ← Subtotal for users
      AI_QUANTITY, // ← Number of AI reports generated
      AI_RATE, // ← Rate per AI report
      AI_TOTAL // ← Subtotal for AI reports
    }
  };
}

const N8N_WEBHOOK = 'https://n8n.uqminds.org/webhook/invoice/8face104-05ef-4944-b956-de775fbf389d';

export async function postInvoiceToN8N(payload: ReturnType<typeof buildInvoiceBody>) {
  const res = await fetch(N8N_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`n8n error ${res.status}: ${text}`);
  }
  return text;
}

// ===== Helpers de fecha (copiados del módulo date.ts si prefieres no importar) =====
function todayUtcMinus4(): string {
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  return new Date(utc - 4 * 60 * 60000).toISOString().slice(0, 10);
}
