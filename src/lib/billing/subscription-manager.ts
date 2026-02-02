import mysql from 'mysql2/promise';
import { loadTenants, TenantConfig } from '../tenants';
import { stopTenantContainers } from './docker-control';
import { TenantSubscription } from './types';

// Billing Configuration
const BILLING_DAY = 1; // 1st of each month
const GRACE_PERIOD_DAYS = 7;
const RATE_PER_USER_DAY = 1.0; // Needs to be configurable per tenant ideally, or global

export async function runSubscriptionCheck() {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] [SUBSCRIPTION-MGR] Starting Daily Check...`);

    const tenants = await loadTenants();

    for (const tenant of tenants) {
        await processTenant(tenant);
    }

    console.log(`[${timestamp}] [SUBSCRIPTION-MGR] Daily Check Completed.`);
}

async function processTenant(tenant: TenantConfig) {
    const tId = tenant.id;
    console.log(`[SUBSCRIPTION-MGR] Processing Tenant: ${tId}`);

    let conn: mysql.Connection | null = null;
    try {
        conn = await mysql.createConnection(tenant.db);
        await ensureSchema(conn);

        // 1. Get or Create Subscription Record
        let sub = await getSubscription(conn);
        if (!sub) {
            console.log(`[SUBSCRIPTION-MGR] [${tId}] No subscription found. Creating default trial.`);
            await createDefaultSubscription(conn);
            sub = await getSubscription(conn);
            if (!sub) throw new Error('Failed to create subscription');
        }

        const now = new Date();

        // 2. Check Trial Expiry & Limits
        const userCount = await countActiveUsers(conn);
        const TRIAL_USER_LIMIT = 5;

        if (sub.status === 'trial') {
            const timeExpired = sub.trial_ends_at && new Date(sub.trial_ends_at) < now;
            const limitExceeded = userCount > TRIAL_USER_LIMIT;

            if (timeExpired) {
                console.log(`[SUBSCRIPTION-MGR] [${tId}] Trial expired (time). Converting to Active.`);
                await updateSubscriptionStatus(conn, sub.id, 'active');
                sub.status = 'active';
            } else if (limitExceeded) {
                console.log(`[SUBSCRIPTION-MGR] [${tId}] Trial limit exceeded (${userCount} users). Converting to Active.`);
                // Option: Could also suspend immediately if we want to force payment now?
                // For now, let's just convert to "Active" so billing starts next cycle.
                await updateSubscriptionStatus(conn, sub.id, 'active');
                sub.status = 'active';
            }
        }

        // 3. Billing (1st of Month)
        // Simplified: Check if we are on the 1st day of month. 
        // In production, robust "last_billed_at" check is better to avoid double/missed billing.
        // Here we check if invoice exists for previous month.
        const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);

        // Only bill if status is active or grace_period (not trial or suspended)
        if (['active', 'grace_period'].includes(sub.status)) {
            // Create Invoice Logic would go here
            // For brevity, let's assume we generated it and it's PENDING.
            // Real implementation needs to query UserDailyActivity from Tenant DB.

            // If Invoice Generated successfully -> Set Status to Grace Period
            // For this demo, let's check Grace Period Expiry.
        }

        // 4. Check Grace Period Expiry -> Suspend
        if (sub.status === 'grace_period' && sub.grace_period_ends_at && new Date(sub.grace_period_ends_at) < now) {
            console.log(`[SUBSCRIPTION-MGR] [${tId}] Grace period expired. Checking payment...`);

            const hasPending = await hasPendingInvoices(conn, sub.id);
            if (hasPending) {
                console.log(`[SUBSCRIPTION-MGR] [${tId}] Payment overdue. SUSPENDING.`);
                await updateSubscriptionStatus(conn, sub.id, 'suspended');

                // 🛑 STOP CONTAINER
                await stopTenantContainers(tId);
            } else {
                console.log(`[SUBSCRIPTION-MGR] [${tId}] Paid up. Restoring active.`);
                await updateSubscriptionStatus(conn, sub.id, 'active', true);
            }
        }

        // 5. If Active/Grace but Container Stopped? (Optional Health Check)

    } catch (err: any) {
        console.error(`[SUBSCRIPTION-MGR] [${tId}] Error:`, err.message);
    } finally {
        if (conn) await conn.end();
    }
}

async function getSubscription(conn: mysql.Connection): Promise<TenantSubscription | null> {
    const [rows] = await conn.query('SELECT * FROM tenant_subscriptions LIMIT 1');
    return (rows as any[])[0] || null;
}

async function createDefaultSubscription(conn: mysql.Connection) {
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 14); // 14 day trial default?
    await conn.query(`
        INSERT INTO tenant_subscriptions (status, trial_ends_at, created_at, updated_at)
        VALUES ('trial', ?, NOW(), NOW())
    `, [trialEnd]);
}

async function updateSubscriptionStatus(conn: mysql.Connection, id: number, status: string, clearGrace = false) {
    let sql = 'UPDATE tenant_subscriptions SET status = ?, updated_at = NOW()';
    const params: any[] = [status];

    if (status === 'grace_period') {
        const graceEnd = new Date();
        graceEnd.setDate(graceEnd.getDate() + 7);
        sql += ', grace_period_ends_at = ?';
        params.push(graceEnd);
    } else if (clearGrace) {
        sql += ', grace_period_ends_at = NULL';
    }

    sql += ' WHERE id = ?';
    params.push(id);
    await conn.query(sql, params);
}

async function hasPendingInvoices(conn: mysql.Connection, subId: number): Promise<boolean> {
    const [rows] = await conn.query(
        'SELECT COUNT(*) as c FROM tenant_invoices WHERE tenant_subscription_id = ? AND status = "pending"',
        [subId]
    );
    return ((rows as any[])[0].c) > 0;
}

export async function reactivateTenant(tenantId: string) {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] [SUBSCRIPTION-MGR] Reactivating Tenant: ${tenantId}`);

    const tenants = await loadTenants();
    const tenant = tenants.find(t => t.id === tenantId);
    if (!tenant) throw new Error(`Tenant ${tenantId} not found`);

    let conn: mysql.Connection | null = null;
    try {
        conn = await mysql.createConnection(tenant.db);
        const sub = await getSubscription(conn);

        if (sub) {
            // Update status to active
            await updateSubscriptionStatus(conn, sub.id, 'active', true);
            console.log(`[${timestamp}] [SUBSCRIPTION-MGR] DB Status set to Active.`);
        } else {
            console.warn(`[${timestamp}] [SUBSCRIPTION-MGR] No subscription found to update.`);
        }

        // Start Containers
        await import('./docker-control').then(m => m.startTenantContainers(tenantId));

    } finally {
        if (conn) await conn.end();
    }
}
