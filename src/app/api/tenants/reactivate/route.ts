import { NextRequest, NextResponse } from 'next/server';
import { reactivateTenant } from '@/lib/billing/subscription-manager';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { tenantId } = body;

        if (!tenantId) {
            return NextResponse.json({ error: 'tenantId is required' }, { status: 400 });
        }

        await reactivateTenant(tenantId);
        return NextResponse.json({ ok: true, message: `Tenant ${tenantId} reactivated successfully` });
    } catch (error: any) {
        console.error('[API] Reactivation Failed:', error);
        return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
}
