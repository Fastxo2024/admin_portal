import { NextResponse } from 'next/server';
import { runSubscriptionCheck } from '@/lib/billing/subscription-manager';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
    try {
        await runSubscriptionCheck();
        return NextResponse.json({ ok: true, message: 'Subscription check completed' });
    } catch (error: any) {
        console.error('[API] Subscription Check Failed:', error);
        return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
}
