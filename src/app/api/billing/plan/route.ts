import { NextResponse } from 'next/server';
import { loadTenants } from '@/lib/tenants';
import fs from 'fs/promises';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const url = new URL(req.url);
        const tenantId = url.searchParams.get('tenantId');

        if (!tenantId) {
            return NextResponse.json({ ok: false, error: 'tenantId is required' }, { status: 400 });
        }

        const tenants = await loadTenants();
        const tenant = tenants.find(t => t.id === tenantId);

        if (!tenant) {
            return NextResponse.json({ ok: false, error: 'Tenant not found' }, { status: 404 });
        }

        // Read from .env file
        const envContent = await fs.readFile(tenant.envPath, 'utf8');
        const env = parseDotEnv(envContent);

        const ratePerUser = Number(env.USER_PRICE || 0);
        const aiRatePerReport = Number(env.AI_PRICE || 0.10);
        const aiEnabled = env.AI_BILLING_ENABLED === 'true';

        return NextResponse.json({
            ok: true,
            data: {
                ratePerUser,
                aiRatePerReport,
                aiEnabled
            }
        });
    } catch (e: any) {
        console.error('[BILLING_PLAN] Error fetching:', e);
        return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const body = await req.json();
        const { tenantId, aiRate, userRate, aiEnabled } = body;

        if (!tenantId) {
            return NextResponse.json({ ok: false, error: 'tenantId is required' }, { status: 400 });
        }

        const tenants = await loadTenants();
        const tenant = tenants.find(t => t.id === tenantId);

        if (!tenant) {
            return NextResponse.json({ ok: false, error: 'Tenant not found' }, { status: 404 });
        }

        // Read the .env file
        const envContent = await fs.readFile(tenant.envPath, 'utf8');
        const lines = envContent.split(/\r?\n/);

        // Track which variables we've updated
        const varsToUpdate: Record<string, string> = {};

        if (userRate !== undefined) {
            varsToUpdate['USER_PRICE'] = String(Number(userRate));
        }
        if (aiRate !== undefined) {
            varsToUpdate['AI_PRICE'] = String(Number(aiRate));
        }
        if (aiEnabled !== undefined) {
            varsToUpdate['AI_BILLING_ENABLED'] = aiEnabled ? 'true' : 'false';
        }

        // Add timestamp for tracking
        varsToUpdate['LAST_PRICING_UPDATE_AT'] = new Date().toISOString();

        // Update or add variables
        const updatedLines = [...lines];
        const foundVars = new Set<string>();

        for (let i = 0; i < updatedLines.length; i++) {
            const line = updatedLines[i].trim();
            for (const varName of Object.keys(varsToUpdate)) {
                if (line.startsWith(`${varName}=`)) {
                    updatedLines[i] = `${varName}=${varsToUpdate[varName]}`;
                    foundVars.add(varName);
                    break;
                }
            }
        }

        // Add any variables that weren't found
        for (const varName of Object.keys(varsToUpdate)) {
            if (!foundVars.has(varName)) {
                updatedLines.push(`${varName}=${varsToUpdate[varName]}`);
            }
        }

        // Write back to file
        await fs.writeFile(tenant.envPath, updatedLines.join('\n'), 'utf8');

        return NextResponse.json({ ok: true });
    } catch (e: any) {
        console.error('[BILLING_PLAN] Error updating:', e);
        return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
    }
}

function parseDotEnv(content: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const raw of content.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const i = line.indexOf('=');
        if (i === -1) continue;
        const key = line.slice(0, i).trim();
        let val = line.slice(i + 1).trim();
        const m = val.match(/^(['"])(.*)\1$/);
        if (m) val = m[2];
        out[key] = val;
    }
    return out;
}
