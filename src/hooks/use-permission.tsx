'use client'

import { useRole, type Role } from '@/contexts/role-context';
import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Lock } from 'lucide-react';

const PERMISSIONS: Record<string, Role[]> = {
    // Page access - TODAS LAS PÁGINAS ACCESIBLES (autenticación controlada por login)
    'page:home': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:billing': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:usage': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:support': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:feedback': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:payment': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:payment-history': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'page:activity': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    // Widget access - TODOS LOS WIDGETS ACCESIBLES
    'widget:mrr_arr': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:collections': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:seat_usage': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:uptime_incidents': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:invoices': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:dunning_pipeline': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:ar_aging': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:dau_mau': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:feature_adoption': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:activation_funnel': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:ticket_volume': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:sla_attainment': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:csat': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:api_keys': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'widget:portal_users': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],

    // Action access - TODAS LAS ACCIONES ACCESIBLES
    'action:export_data': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
    'action:invite_user': ['OWNER', 'FINANCE', 'SUPPORT', 'CSM', 'ADMIN'],
};

export function usePermission(permissionKey: string) {
    const { role } = useRole();
    const allowedRoles = PERMISSIONS[permissionKey];

    if (!allowedRoles) {
        console.warn(`Permission key "${permissionKey}" not found.`);
        return false;
    }

    return allowedRoles.includes(role);
}


export function ProtectedComponent({
    permissionKey,
    children,
    fallback,
}: {
    permissionKey: string,
    children: ReactNode,
    fallback?: ReactNode,
}) {
    const hasPermission = usePermission(permissionKey);

    if (hasPermission) {
        return <>{children}</>;
    }

    return fallback === undefined ? <AccessDeniedFallback /> : fallback;
}

export function AccessDeniedFallback() {
    return (
        <Card className="flex h-full min-h-[200px] items-center justify-center bg-muted/30 shadow-none">
            <CardContent className="p-6 text-center text-muted-foreground">
                <Lock className="mx-auto h-8 w-8" />
                <p className="mt-2 text-sm font-medium">Access Denied</p>
                <p className="mt-1 text-xs">You do not have permission to view this section.</p>
            </CardContent>
        </Card>
    );
}
