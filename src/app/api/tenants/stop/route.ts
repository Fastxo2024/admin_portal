// src/app/api/tenants/stop/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadTenants } from '@/lib/tenants';

const exec = promisify(execFile);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Convención: cómo se llaman los contenedores por tenant
function containersForTenant(tenantId: string) {
  return [
    `vivace-app-${tenantId}`,
    // `vivace-webserver-${tenantId}`, // Commented: webserver containers no longer exist
  ];
}

export async function POST(req: NextRequest) {
  const timestamp = new Date().toISOString();
  const requestOrigin = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown';
  const userAgent = req.headers.get('user-agent') || 'unknown';

  console.log('='.repeat(80));
  console.log(`[${timestamp}] [STOP-TENANT] 🚀 NEW REQUEST RECEIVED`);
  console.log(`[${timestamp}] [STOP-TENANT] 📍 Origin: ${requestOrigin}`);
  console.log(`[${timestamp}] [STOP-TENANT] 🌐 User-Agent: ${userAgent}`);
  console.log('='.repeat(80));

  // 1) Leer body
  let body: any;
  try {
    body = await req.json();
    console.log(`[${timestamp}] [STOP-TENANT] ✅ JSON body parsed successfully`);
  } catch (error: any) {
    console.error('='.repeat(80));
    console.error(`[${timestamp}] [STOP-TENANT] ❌ ERROR: Invalid JSON body`);
    console.error(`[${timestamp}] [STOP-TENANT] 📍 Origin: ${requestOrigin}`);
    console.error(`[${timestamp}] [STOP-TENANT] 📝 Error: ${error?.message || 'Unknown error'}`);
    console.error('='.repeat(80));
    return NextResponse.json({ error: 'invalid json body' }, { status: 400 });
  }

  const tenantId = String(body.tenantId || '').trim();
  const reason = String(body.reason || 'No reason provided').trim();

  console.log(`[${timestamp}] [STOP-TENANT] 📦 Request Data:`, {
    tenantId,
    reason,
    bodyKeys: Object.keys(body),
  });

  if (!tenantId || !/^[a-zA-Z0-9_-]+$/.test(tenantId)) {
    console.error('='.repeat(80));
    console.error(`[${timestamp}] [STOP-TENANT] ❌ VALIDATION ERROR: Invalid tenantId`);
    console.error(`[${timestamp}] [STOP-TENANT] 🔍 Received: "${tenantId}"`);
    console.error(`[${timestamp}] [STOP-TENANT] 📍 Origin: ${requestOrigin}`);
    console.error(`[${timestamp}] [STOP-TENANT] ℹ️  Expected format: alphanumeric, underscore, or dash`);
    console.error('='.repeat(80));
    return NextResponse.json({ error: 'invalid tenantId' }, { status: 400 });
  }

  console.log(`[${timestamp}] [STOP-TENANT] ✅ TenantId validation passed: "${tenantId}"`);

  // 2) Validar que el tenant exista según tus .env.*
  console.log(`[${timestamp}] [STOP-TENANT] 🔍 Verifying tenant existence...`);
  try {
    const tenants = await loadTenants();
    console.log(`[${timestamp}] [STOP-TENANT] 📋 Total tenants loaded: ${tenants.length}`);

    const exists = tenants.some((t) => t.id === tenantId);
    if (!exists) {
      console.error('='.repeat(80));
      console.error(`[${timestamp}] [STOP-TENANT] ❌ TENANT NOT FOUND`);
      console.error(`[${timestamp}] [STOP-TENANT] 🔍 Requested: "${tenantId}"`);
      console.error(`[${timestamp}] [STOP-TENANT] 📋 Available tenants: ${tenants.map(t => t.id).join(', ')}`);
      console.error('='.repeat(80));
      return NextResponse.json(
        { error: 'unknown tenantId', tenantId },
        { status: 400 },
      );
    }
    console.log(`[${timestamp}] [STOP-TENANT] ✅ Tenant verified: "${tenantId}" exists in configuration`);
  } catch (e: any) {
    console.error('='.repeat(80));
    console.error(`[${timestamp}] [STOP-TENANT] ❌ CRITICAL ERROR: Failed to verify tenant`);
    console.error(`[${timestamp}] [STOP-TENANT] 🔍 TenantId: "${tenantId}"`);
    console.error(`[${timestamp}] [STOP-TENANT] 📝 Error: ${e?.message || String(e)}`);
    console.error(`[${timestamp}] [STOP-TENANT] 📚 Stack: ${e?.stack || 'No stack trace'}`);
    console.error('='.repeat(80));
    return NextResponse.json(
      { error: 'failed to verify tenant', detail: e?.message || String(e) },
      { status: 500 },
    );
  }

  const containers = containersForTenant(tenantId);

  console.log('='.repeat(80));
  console.log(`[${timestamp}] [STOP-TENANT] 🐳 DOCKER STOP OPERATION`);
  console.log(`[${timestamp}] [STOP-TENANT] 🎯 TenantId: "${tenantId}"`);
  console.log(`[${timestamp}] [STOP-TENANT] 📦 Containers to stop:`, containers);
  console.log(`[${timestamp}] [STOP-TENANT] 💬 Reason: ${reason}`);
  console.log(`[${timestamp}] [STOP-TENANT] 🔧 Command: docker stop ${containers.join(' ')}`);
  console.log('='.repeat(80));

  // 3) Ejecutar docker stop
  try {
    const startTime = Date.now();
    console.log(`[${timestamp}] [STOP-TENANT] ⏳ Executing docker stop command...`);

    const { stdout, stderr } = await exec('docker', ['stop', ...containers]);
    const duration = Date.now() - startTime;

    console.log('='.repeat(80));
    console.log(`[${timestamp}] [STOP-TENANT] ✅ SUCCESS - CONTAINERS STOPPED`);
    console.log(`[${timestamp}] [STOP-TENANT] 🎯 TenantId: "${tenantId}"`);
    console.log(`[${timestamp}] [STOP-TENANT] 📦 Containers stopped:`, containers);
    console.log(`[${timestamp}] [STOP-TENANT] ⏱️  Duration: ${duration}ms`);
    console.log(`[${timestamp}] [STOP-TENANT] 💬 Reason: ${reason}`);
    console.log(`[${timestamp}] [STOP-TENANT] 📤 Docker stdout:`, stdout || '(empty)');
    if (stderr) {
      console.warn(`[${timestamp}] [STOP-TENANT] ⚠️  Docker stderr:`, stderr);
    }
    console.log('='.repeat(80));

    return NextResponse.json({
      ok: true,
      tenantId,
      containers,
      stdout,
      stderr,
      duration,
      reason,
    });
  } catch (e: any) {
    console.error('='.repeat(80));
    console.error(`[${timestamp}] [STOP-TENANT] ❌ DOCKER STOP FAILED`);
    console.error(`[${timestamp}] [STOP-TENANT] 🎯 TenantId: "${tenantId}"`);
    console.error(`[${timestamp}] [STOP-TENANT] 📦 Attempted containers:`, containers);
    console.error(`[${timestamp}] [STOP-TENANT] 💬 Reason: ${reason}`);
    console.error(`[${timestamp}] [STOP-TENANT] 📝 Error message:`, e?.message || 'docker stop failed');
    console.error(`[${timestamp}] [STOP-TENANT] 🔢 Error code:`, e?.code || 'N/A');
    console.error(`[${timestamp}] [STOP-TENANT] 📤 Docker stdout:`, e?.stdout || '(empty)');
    console.error(`[${timestamp}] [STOP-TENANT] 📥 Docker stderr:`, e?.stderr || '(empty)');
    console.error(`[${timestamp}] [STOP-TENANT] 📚 Stack trace:`, e?.stack || 'No stack trace');
    console.error('='.repeat(80));

    return NextResponse.json(
      {
        ok: false,
        tenantId,
        containers,
        reason,
        error: e?.message || 'docker stop failed',
        code: e?.code,
        stderr: e?.stderr,
        stdout: e?.stdout,
      },
      { status: 500 },
    );
  }
}
