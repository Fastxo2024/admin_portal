import { NextRequest, NextResponse } from 'next/server';
import { loadTenants } from '@/lib/tenants';
import fs from 'fs/promises';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_ORIGIN = '*';

const corsHeaders = {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
    return NextResponse.json({}, { headers: corsHeaders });
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { tenantId, enabled } = body;

        if (!tenantId || typeof enabled !== 'boolean') {
            return NextResponse.json(
                { error: 'Invalid request. Required: tenantId (string), enabled (boolean)' },
                { status: 400, headers: corsHeaders }
            );
        }

        const tenants = await loadTenants();
        const tenant = tenants.find(t => t.id === tenantId);

        if (!tenant) {
            return NextResponse.json(
                { error: 'Tenant not found', tenantId },
                { status: 404, headers: corsHeaders }
            );
        }

        // Read the .env file
        const envContent = await fs.readFile(tenant.envPath, 'utf8');

        // Update or add AI_REPORTS_ENABLED
        const lines = envContent.split(/\r?\n/);
        let found = false;
        const updatedLines = lines.map(line => {
            if (line.trim().startsWith('AI_REPORTS_ENABLED=')) {
                found = true;
                return `AI_REPORTS_ENABLED=${enabled}`;
            }
            return line;
        });

        // If not found, add it
        if (!found) {
            updatedLines.push(`AI_REPORTS_ENABLED=${enabled}`);
        }

        // Write back to file
        await fs.writeFile(tenant.envPath, updatedLines.join('\n'), 'utf8');

        return NextResponse.json(
            {
                success: true,
                tenantId,
                aiReportsEnabled: enabled,
                message: 'AI Reports setting updated successfully'
            },
            { headers: corsHeaders }
        );

    } catch (e: any) {
        console.error('[AI-REPORTS-API] Error:', e);
        return NextResponse.json(
            { error: e?.message || 'failed_to_update_ai_reports_setting' },
            { status: 500, headers: corsHeaders }
        );
    }
}
