import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Convención: cómo se llaman los contenedores por tenant
export function containersForTenant(tenantId: string) {
    return [
        `vivace-app-${tenantId}`,
    ];
}

export type DockerStopResult = {
    ok: boolean;
    tenantId: string;
    containers: string[];
    stdout?: string;
    stderr?: string;
    error?: string;
};

export async function stopTenantContainers(tenantId: string): Promise<DockerStopResult> {
    const containers = containersForTenant(tenantId);
    const timestamp = new Date().toISOString();

    console.log(`[${timestamp}] [DOCKER-CONTROL] Stopping containers for tenant="${tenantId}":`, containers);

    try {
        const { stdout, stderr } = await exec('docker', ['stop', ...containers]);
        console.log(`[${timestamp}] [DOCKER-CONTROL] SUCCESS: Stopped containers for "${tenantId}"`);
        return { ok: true, tenantId, containers, stdout, stderr };
    } catch (e: any) {
        console.error(`[${timestamp}] [DOCKER-CONTROL] FAILED: Could not stop containers for "${tenantId}"`, e);
        return {
            ok: false,
            tenantId,
            containers,
            error: e?.message || 'docker stop failed',
            stderr: e?.stderr,
            stdout: e?.stdout,
        };
    }
}

export async function startTenantContainers(tenantId: string): Promise<DockerStopResult> {
    const containers = containersForTenant(tenantId);
    const timestamp = new Date().toISOString();

    console.log(`[${timestamp}] [DOCKER-CONTROL] Starting containers for tenant="${tenantId}":`, containers);

    try {
        const { stdout, stderr } = await exec('docker', ['start', ...containers]);
        console.log(`[${timestamp}] [DOCKER-CONTROL] SUCCESS: Started containers for "${tenantId}"`);
        return { ok: true, tenantId, containers, stdout, stderr };
    } catch (e: any) {
        console.error(`[${timestamp}] [DOCKER-CONTROL] FAILED: Could not start containers for "${tenantId}"`, e);
        return {
            ok: false,
            tenantId,
            containers,
            error: e?.message || 'docker start failed',
            stderr: e?.stderr,
            stdout: e?.stdout,
        };
    }
}
