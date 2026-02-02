// src/app/api/tenants/stop-expired/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadTenants } from '@/lib/tenants';

const exec = promisify(execFile);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GRACE_PERIOD_DAYS = 7;

// Convención: cómo se llaman los contenedores por tenant
function containersForTenant(tenantId: string) {
  return [
    `vivace-app-${tenantId}`,
    // `vivace-webserver-${tenantId}`, // Commented: webserver containers no longer exist
  ];
}

/**
 * Calculate days remaining until expiration
 * Returns negative number if already expired
 */
function calculateDaysRemaining(managementDate: string): number | null {
  if (!managementDate) return null;

  try {
    const now = new Date();
    const baseDate = new Date(managementDate);

    if (Number.isNaN(baseDate.getTime())) {
      return null;
    }

    // Add +1 month to match grace period calculation
    // The API returns MANAGEMENT_DATE, but actual expiration is +1 month
    const expiration = new Date(baseDate);
    expiration.setMonth(expiration.getMonth() + 1);

    // Calculate difference in days
    const diffTime = expiration.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    return diffDays;
  } catch (error) {
    console.error('[STOP-EXPIRED] Error calculating days remaining:', error);
    return null;
  }
}

/**
 * Check if tenant's grace period has expired
 * Grace period = 7 days AFTER expiration date
 */
function isGracePeriodExpired(managementDate: string): boolean {
  const daysRemaining = calculateDaysRemaining(managementDate);

  if (daysRemaining === null) {
    return false;
  }

  // If daysRemaining is negative, we're past expiration
  // Grace period ends at: expiration + 7 days
  // So if daysRemaining < -7, grace period has expired
  return daysRemaining < -GRACE_PERIOD_DAYS;
}

export async function POST(req: NextRequest) {
  const timestamp = new Date().toISOString();
  const requestOrigin = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown';

  console.log('='.repeat(80));
  console.log(`[${timestamp}] [STOP-EXPIRED] 🤖 AUTO-STOP GRACE PERIOD CHECK`);
  console.log(`[${timestamp}] [STOP-EXPIRED] 📍 Origin: ${requestOrigin}`);
  console.log('='.repeat(80));

  try {
    // Load all tenants
    const tenants = await loadTenants();
    console.log(`[${timestamp}] [STOP-EXPIRED] 📋 Total tenants to check: ${tenants.length}`);

    const results: Array<{
      tenantId: string;
      status: 'skipped' | 'stopped' | 'failed';
      reason?: string;
      daysRemaining?: number;
      managementDate?: string;
      containers?: string[];
      error?: string;
    }> = [];

    for (const tenant of tenants) {
      const tenantId = tenant.id;
      const managementDate = tenant.management.date;

      console.log('─'.repeat(80));
      console.log(`[${timestamp}] [STOP-EXPIRED] 🔍 Checking tenant: "${tenantId}"`);
      console.log(`[${timestamp}] [STOP-EXPIRED] 📅 Management Date: ${managementDate || 'N/A'}`);

      // Skip if no management date
      if (!managementDate) {
        console.log(`[${timestamp}] [STOP-EXPIRED] ⏭️  Skipped: No management date`);
        results.push({
          tenantId,
          status: 'skipped',
          reason: 'no-management-date',
        });
        continue;
      }

      const daysRemaining = calculateDaysRemaining(managementDate);

      if (daysRemaining === null) {
        console.log(`[${timestamp}] [STOP-EXPIRED] ⏭️  Skipped: Invalid date format`);
        results.push({
          tenantId,
          status: 'skipped',
          reason: 'invalid-date',
          managementDate,
        });
        continue;
      }

      console.log(`[${timestamp}] [STOP-EXPIRED] 📊 Days remaining: ${daysRemaining}`);

      const gracePeriodExpired = isGracePeriodExpired(managementDate);

      if (!gracePeriodExpired) {
        const daysAfterExpiration = Math.abs(Math.min(0, daysRemaining));
        const graceDaysRemaining = GRACE_PERIOD_DAYS - daysAfterExpiration;

        console.log(`[${timestamp}] [STOP-EXPIRED] ✅ Active: Grace period not expired`);
        console.log(`[${timestamp}] [STOP-EXPIRED] ⏰ Grace days remaining: ${graceDaysRemaining}`);
        results.push({
          tenantId,
          status: 'skipped',
          reason: 'grace-period-active',
          daysRemaining,
          managementDate,
        });
        continue;
      }

      // Grace period expired - stop containers
      const containers = containersForTenant(tenantId);
      const daysExpired = Math.abs(daysRemaining) - GRACE_PERIOD_DAYS;

      console.log('='.repeat(80));
      console.log(`[${timestamp}] [STOP-EXPIRED] ⚠️  GRACE PERIOD EXPIRED`);
      console.log(`[${timestamp}] [STOP-EXPIRED] 🎯 TenantId: "${tenantId}"`);
      console.log(`[${timestamp}] [STOP-EXPIRED] 📅 Management Date: ${managementDate}`);
      console.log(`[${timestamp}] [STOP-EXPIRED] 📊 Days past grace period: ${daysExpired}`);
      console.log(`[${timestamp}] [STOP-EXPIRED] 📦 Containers to stop:`, containers);
      console.log(`[${timestamp}] [STOP-EXPIRED] 🔧 Command: docker stop ${containers.join(' ')}`);
      console.log('='.repeat(80));

      // Execute docker stop
      try {
        const startTime = Date.now();
        console.log(`[${timestamp}] [STOP-EXPIRED] ⏳ Executing docker stop...`);

        const { stdout, stderr } = await exec('docker', ['stop', ...containers]);
        const duration = Date.now() - startTime;

        console.log('='.repeat(80));
        console.log(`[${timestamp}] [STOP-EXPIRED] ✅ SUCCESS - CONTAINERS STOPPED`);
        console.log(`[${timestamp}] [STOP-EXPIRED] 🎯 TenantId: "${tenantId}"`);
        console.log(`[${timestamp}] [STOP-EXPIRED] 📦 Containers stopped:`, containers);
        console.log(`[${timestamp}] [STOP-EXPIRED] ⏱️  Duration: ${duration}ms`);
        console.log(`[${timestamp}] [STOP-EXPIRED] 📤 Docker stdout:`, stdout || '(empty)');
        if (stderr) {
          console.warn(`[${timestamp}] [STOP-EXPIRED] ⚠️  Docker stderr:`, stderr);
        }
        console.log('='.repeat(80));

        results.push({
          tenantId,
          status: 'stopped',
          reason: 'grace-period-expired',
          daysRemaining,
          managementDate,
          containers,
        });
      } catch (e: any) {
        console.error('='.repeat(80));
        console.error(`[${timestamp}] [STOP-EXPIRED] ❌ DOCKER STOP FAILED`);
        console.error(`[${timestamp}] [STOP-EXPIRED] 🎯 TenantId: "${tenantId}"`);
        console.error(`[${timestamp}] [STOP-EXPIRED] 📦 Attempted containers:`, containers);
        console.error(`[${timestamp}] [STOP-EXPIRED] 📝 Error:`, e?.message || 'docker stop failed');
        console.error(`[${timestamp}] [STOP-EXPIRED] 🔢 Error code:`, e?.code || 'N/A');
        console.error(`[${timestamp}] [STOP-EXPIRED] 📥 Docker stderr:`, e?.stderr || '(empty)');
        console.error('='.repeat(80));

        results.push({
          tenantId,
          status: 'failed',
          reason: 'docker-stop-failed',
          daysRemaining,
          managementDate,
          containers,
          error: e?.message || 'docker stop failed',
        });
      }
    }

    console.log('='.repeat(80));
    console.log(`[${timestamp}] [STOP-EXPIRED] 📊 SUMMARY`);
    console.log(`[${timestamp}] [STOP-EXPIRED] Total tenants checked: ${results.length}`);
    console.log(`[${timestamp}] [STOP-EXPIRED] Containers stopped: ${results.filter(r => r.status === 'stopped').length}`);
    console.log(`[${timestamp}] [STOP-EXPIRED] Skipped: ${results.filter(r => r.status === 'skipped').length}`);
    console.log(`[${timestamp}] [STOP-EXPIRED] Failed: ${results.filter(r => r.status === 'failed').length}`);
    console.log('='.repeat(80));

    return NextResponse.json({
      ok: true,
      timestamp,
      checked: results.length,
      stopped: results.filter(r => r.status === 'stopped').length,
      skipped: results.filter(r => r.status === 'skipped').length,
      failed: results.filter(r => r.status === 'failed').length,
      results,
    });
  } catch (error: any) {
    console.error('='.repeat(80));
    console.error(`[${timestamp}] [STOP-EXPIRED] ❌ CRITICAL ERROR`);
    console.error(`[${timestamp}] [STOP-EXPIRED] 📝 Error:`, error?.message || 'Unknown error');
    console.error(`[${timestamp}] [STOP-EXPIRED] 📚 Stack:`, error?.stack || 'No stack trace');
    console.error('='.repeat(80));

    return NextResponse.json(
      {
        ok: false,
        error: error?.message || 'Unknown error',
        timestamp,
      },
      { status: 500 }
    );
  }
}
