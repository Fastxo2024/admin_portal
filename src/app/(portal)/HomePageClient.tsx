'use client';

import {
  useMemo,
  useTransition,
  useEffect,
  useState,
  useRef,
  useCallback,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { KpiCard } from '@/components/kpi-card';
import { CreditCard, Users, AlertTriangle, CalendarClock, ExternalLink, FileText, UserX, DollarSign, BrainCircuit } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ProtectedComponent, AccessDeniedFallback } from '@/hooks/use-permission';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { getAmplifyInfoForTenant } from '../../lib/tenantAmplifyWhiteList';
import type { TenantAgreements } from '@/lib/tenantAgreements';
import type { TenantGhostUsers } from '@/lib/tenantGhostUsers';

export type Org = { id: string; name: string };

export type CountRow = {
  tenantId: string;
  tenantName: string;
  companyKey: string;
  users: number;
  clients: number;
  admins: number;
  providers: number;
  management?: { status: string; date: string };
  pricing?: { user: number; ai: number; aiEnabled: boolean };
  aiReportsEnabled?: boolean; // Feature flag for AI Reports
  error?: string;
};

type ManagementStatus = 'TRIAL' | 'SUBSCRIBED' | '' | undefined;

/** Docker status types */
type TenantStatusOverall = 'up' | 'down' | 'missing';
type TenantContainerStatus = {
  name: string;
  rawStatus: string;
  isUp: boolean;
};
type TenantStatus = {
  tenantId: string;
  tenantName: string;
  overall: TenantStatusOverall;
  containers: TenantContainerStatus[];
};

/** Utilities de fechas */
function parseLocalDateFromYMD(ymd?: string | null): Date | null {
  if (!ymd) return null;
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function addOneMonth(date: Date | null): Date | null {
  if (!date) return null;
  const next = new Date(date);
  next.setMonth(next.getMonth() + 1);
  return next;
}

function formatLocal(d: Date | null): string | undefined {
  if (!d) return undefined;
  try {
    return d.toLocaleDateString();
  } catch {
    return undefined;
  }
}

/** Helpers para UI de cada tenant card */
type CardTone =
  | 'bg-yellow-50 border-yellow-200 text-yellow-700'
  | 'bg-red-50 border-red-200 text-red-700'
  | 'bg-green-50 border-green-200 text-green-700'
  | 'bg-blue-50 border-blue-200 text-blue-700';

type CtaInfo = {
  label: string;
  nextStatus: ManagementStatus;
};

function getCardTone(
  sinceDate: Date | null,
  isExpired: boolean,
  status: ManagementStatus,
): CardTone {
  if (!sinceDate) return 'bg-yellow-50 border-yellow-200 text-yellow-700';
  if (isExpired) return 'bg-red-50 border-red-200 text-red-700';
  if (status === 'SUBSCRIBED') {
    return 'bg-green-50 border-green-200 text-green-700';
  }
  return 'bg-blue-50 border-blue-200 text-blue-700';
}

function getStatusText(
  sinceDate: Date | null,
  renewalDate: Date | null,
  isExpired: boolean,
  status: ManagementStatus,
): string {
  if (!sinceDate) return '🆕 NEW CLIENT';

  if (isExpired && status === 'SUBSCRIBED') {
    return '⚠️ SUBSCRIPTION EXPIRED (renew now)';
  }
  if (isExpired) {
    return '⚠️ TRIAL EXPIRED';
  }
  if (status === 'SUBSCRIBED') {
    return `✅ SUBSCRIBED (renew by ${formatLocal(renewalDate) ?? 'N/A'})`;
  }
  return `⏳ TRIAL (until ${formatLocal(renewalDate) ?? 'N/A'})`;
}

function getCtaInfo(
  sinceDate: Date | null,
  isExpired: boolean,
  status: ManagementStatus,
): CtaInfo | null {
  if (!sinceDate) {
    return { label: 'Start Trial', nextStatus: 'TRIAL' };
  }
  if (isExpired) {
    if (status === 'SUBSCRIBED') {
      return { label: 'Renew', nextStatus: 'SUBSCRIBED' };
    }
    return { label: 'Activate Subscription', nextStatus: 'SUBSCRIBED' };
  }
  if (status === 'SUBSCRIBED') {
    return { label: 'Renew', nextStatus: 'SUBSCRIBED' };
  }
  return { label: 'Activate Subscription', nextStatus: 'SUBSCRIBED' };
}

function getDockerUiState(docker?: TenantStatus) {
  if (!docker) {
    return {
      label: 'Unknown',
      className: 'bg-slate-100 text-slate-600',
      isRunning: false,
    };
  }

  if (docker.overall === 'up') {
    return {
      label: 'Running',
      className: 'bg-emerald-50 text-emerald-700',
      isRunning: true,
    };
  }

  if (docker.overall === 'down') {
    return {
      label: 'Stopped / Partial',
      className: 'bg-rose-50 text-rose-700',
      isRunning: false,
    };
  }

  return {
    label: 'Not deployed',
    className: 'bg-slate-100 text-slate-600',
    isRunning: false,
  };
}

/** APIs internas */
const TENANT_STATUS_API = '/api/tenants/status';
const TENANT_UPDATE_API = '/api/tenants/update';
const TENANT_DEPLOY_API = '/api/tenants/deploy';
const TENANT_AGREEMENTS_API = '/api/tenants/agreements';
const TENANT_GHOST_USERS_API = '/api/tenants/ghost-users';
const PLAN_UPDATE_API = '/api/billing/plan';

export default function HomePageClient({
  orgs,
  counts,
  selectedClient,
}: {
  orgs: Org[];
  counts: CountRow[];
  selectedClient: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [isPending, startTransition] = useTransition();

  /** Estado docker por tenant */
  const [statuses, setStatuses] = useState<Record<string, TenantStatus>>({});
  const [deploying, setDeploying] = useState<string | null>(null);

  /** Pricing Modal State */
  const [selectedPricingTenant, setSelectedPricingTenant] = useState<CountRow | null>(null);
  const [pricingForm, setPricingForm] = useState({ user: 0, ai: 0.10, aiEnabled: true });
  const [savingPricing, setSavingPricing] = useState(false);

  /** Estado para agreements info */
  const [selectedTenantForAgreements, setSelectedTenantForAgreements] = useState<string | null>(null);
  const [agreementsData, setAgreementsData] = useState<TenantAgreements | null>(null);
  const [loadingAgreements, setLoadingAgreements] = useState(false);
  const [agreementsPage, setAgreementsPage] = useState(1);
  const [agreementsPageSize, setAgreementsPageSize] = useState(10);

  /** Estado para ghost users info */
  const [selectedTenantForGhostUsers, setSelectedTenantForGhostUsers] = useState<string | null>(null);
  const [ghostUsersData, setGhostUsersData] = useState<TenantGhostUsers | null>(null);
  const [loadingGhostUsers, setLoadingGhostUsers] = useState(false);
  const [ghostUsersPage, setGhostUsersPage] = useState(1);
  const [ghostUsersPageSize, setGhostUsersPageSize] = useState(10);

  // 🔍 Texto de búsqueda para CLIENTS
  const [clientSearch, setClientSearch] = useState(
    selectedClient === 'all'
      ? ''
      : orgs.find((o) => o.id === selectedClient)?.name ?? '',
  );

  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const clientBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedClient === 'all') {
      setClientSearch('');
    } else {
      const org = orgs.find((o) => o.id === selectedClient);
      setClientSearch(org?.name ?? '');
    }
  }, [selectedClient, orgs]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (clientBoxRef.current && !clientBoxRef.current.contains(event.target as Node)) {
        setClientDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectClient = useCallback(
    (val: string) => {
      startTransition(() => {
        const params = new URLSearchParams(search.toString());
        if (!val || val === 'all') params.delete('client');
        else params.set('client', val);
        router.replace(`${pathname}?${params.toString()}`);
      });
    },
    [pathname, router, search],
  );

  const filteredOrgsBySearch = useMemo(() => {
    if (!clientSearch.trim()) return orgs;
    const q = clientSearch.toLowerCase();
    return orgs.filter((o) => o.name.toLowerCase().includes(q));
  }, [orgs, clientSearch]);

  const filtered = useMemo(
    () =>
      selectedClient === 'all'
        ? counts
        : counts.filter((c) => c.tenantId === selectedClient),
    [counts, selectedClient],
  );

  const totalUsers = filtered.reduce((a, b) => a + b.users, 0);
  const totalClients = filtered.reduce((a, b) => a + b.clients, 0);
  const totalAdmins = filtered.reduce((a, b) => a + b.admins, 0);
  const totalProviders = filtered.reduce((a, b) => a + b.providers, 0);

  const barData = filtered.map((row) => ({
    name: row.tenantName,
    Users: row.users,
    Clients: row.clients,
    Admins: row.admins,
    Providers: row.providers,
  }));

  const errored = filtered.filter((r) => r.error);

  const loadStatuses = useCallback(async () => {
    try {
      const res = await fetch(TENANT_STATUS_API, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const map: Record<string, TenantStatus> = {};
      for (const item of data.items || []) {
        map[item.tenantId] = item as TenantStatus;
      }
      setStatuses(map);
    } catch (e) {
      console.error('Failed to load tenant statuses', e);
    }
  }, []);

  useEffect(() => {
    loadStatuses();
  }, [loadStatuses]);

  const refreshStatuses = useCallback(async () => {
    await loadStatuses();
  }, [loadStatuses]);

  const handleStatusChange = useCallback(
    async (tenantId: string, newStatus: ManagementStatus) => {
      await fetch(TENANT_UPDATE_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, status: newStatus }),
      });
      startTransition(() => router.refresh());
    },
    [router],
  );

  const handleDeployTenant = useCallback(
    async (tenantId: string) => {
      try {
        setDeploying(tenantId);
        const res = await fetch(TENANT_DEPLOY_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tenantId }),
        });
        await refreshStatuses();
      } catch (e) {
        console.error('Failed to trigger deploy', e);
      } finally {
        setDeploying(null);
      }
    },
    [refreshStatuses],
  );

  const handleSavePricing = async () => {
    if (!selectedPricingTenant) return;
    try {
      setSavingPricing(true);
      const res = await fetch(PLAN_UPDATE_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: selectedPricingTenant.tenantId,
          aiRate: pricingForm.ai,
          userRate: pricingForm.user,
          aiEnabled: pricingForm.aiEnabled
        })
      });
      if (res.ok) {
        setSelectedPricingTenant(null);
        startTransition(() => router.refresh());
      } else {
        alert("Failed to save pricing");
      }
    } catch (e) {
      console.error(e);
      alert("Error saving pricing");
    } finally {
      setSavingPricing(false);
    }
  }

  const handleToggleAIReports = async (tenantId: string, currentValue: boolean) => {
    try {
      const res = await fetch('/api/tenants/ai-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          enabled: !currentValue
        })
      });
      if (res.ok) {
        startTransition(() => router.refresh());
      } else {
        alert("Failed to toggle AI Reports");
      }
    } catch (e) {
      console.error('Error toggling AI Reports:', e);
      alert("Error toggling AI Reports");
    }
  }

  const handleShowAgreements = useCallback(async (tenantId: string) => {
    try {
      setLoadingAgreements(true);
      setSelectedTenantForAgreements(tenantId);
      setAgreementsPage(1);
      const res = await fetch(`${TENANT_AGREEMENTS_API}?tenantId=${encodeURIComponent(tenantId)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setAgreementsData(data.item || null);
    } catch (e) {
      console.error('Failed to load agreements', e);
    } finally {
      setLoadingAgreements(false);
    }
  }, []);

  const handleShowGhostUsers = useCallback(async (tenantId: string) => {
    try {
      setLoadingGhostUsers(true);
      setSelectedTenantForGhostUsers(tenantId);
      setGhostUsersPage(1);
      const res = await fetch(`${TENANT_GHOST_USERS_API}?tenantId=${encodeURIComponent(tenantId)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setGhostUsersData(data.item || null);
    } catch (e) {
      console.error('Failed to load ghost users', e);
    } finally {
      setLoadingGhostUsers(false);
    }
  }, []);

  return (
    <ProtectedComponent permissionKey="page:home" fallback={<AccessDeniedFallback />}>
      <PageHeader title="Executive Summary" description="De-identified ops metrics (direct DB).">
        <div className="flex flex-wrap items-center gap-2">
          <div ref={clientBoxRef} className="relative w-[260px]">
            <Input
              aria-busy={isPending}
              placeholder="Search client…"
              value={clientSearch}
              onFocus={() => setClientDropdownOpen(true)}
              onChange={(e) => {
                const value = e.target.value;
                setClientSearch(value);
                setClientDropdownOpen(true);
                if (!value) handleSelectClient('all');
              }}
            />
            {clientDropdownOpen && filteredOrgsBySearch.length > 0 && (
              <div className="absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover text-popover-foreground text-sm shadow-md">
                <button
                  type="button"
                  className="block w-full px-2 py-1 text-left hover:bg-accent hover:text-accent-foreground"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setClientSearch('');
                    handleSelectClient('all');
                    setClientDropdownOpen(false);
                  }}
                >
                  All Clients
                </button>
                {filteredOrgsBySearch.map((org) => (
                  <button
                    key={org.id}
                    type="button"
                    className="block w-full px-2 py-1 text-left hover:bg-accent hover:text-accent-foreground"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setClientSearch(org.name);
                      handleSelectClient(org.id);
                      setClientDropdownOpen(false);
                    }}
                  >
                    {org.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </PageHeader>

      {errored.length > 0 && (
        <Alert className="bg-red-50 border-red-200">
          <AlertTriangle className="h-4 w-4 text-red-500" aria-hidden="true" />
          <AlertTitle className="text-red-700 font-bold">Tenants with errors</AlertTitle>
          <AlertDescription className="text-red-700">
            {errored.map((e) => (
              <div key={e.tenantId}>
                <strong>{e.tenantName}:</strong> {e.error}
              </div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            title="Total Users"
            value={String(totalUsers)}
            icon={<Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            tooltip="Sum of users per tenant (direct DB query)."
          />
          <KpiCard
            title="Total Clients"
            value={String(totalClients)}
            change={0}
            changePeriod="now"
            icon={<CreditCard className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            tooltip="Sum of clients per tenant (direct DB query)."
          />
          <KpiCard
            title="Total Admins"
            value={String(totalAdmins)}
            change={0}
            changePeriod="now"
            icon={<AlertTriangle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            tooltip="Users with type='admin' in providers."
          />
          <KpiCard
            title="Total Providers"
            value={String(totalProviders)}
            change={0}
            changePeriod="now"
            icon={<Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            tooltip="Users with type='provider' in providers."
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 mt-4">
          {filtered.map((t) => {
            const status = (t.management?.status as ManagementStatus) || '';
            const sinceDate = parseLocalDateFromYMD(t.management?.date || null);
            const renewalDate = addOneMonth(sinceDate);
            const now = Date.now();
            const isExpired = !!renewalDate && now >= renewalDate.getTime();

            const cardTone = getCardTone(sinceDate, isExpired, status);
            const statusText = getStatusText(sinceDate, renewalDate, isExpired, status);
            const cta = getCtaInfo(sinceDate, isExpired, status);

            const docker = statuses[t.tenantId];
            const { label: dockerLabel, className: dockerClass, isRunning } = getDockerUiState(docker);

            const amplifyInfo = getAmplifyInfoForTenant(t.tenantId, t.tenantName);
            const priceInfo = t.pricing || { user: 0, ai: 0.10, aiEnabled: true };

            return (
              <Card key={t.tenantId} className={cardTone}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    {t.tenantName}
                    {renewalDate && (
                      <span className="text-xs font-normal text-muted-foreground ml-auto">
                        Due {formatLocal(renewalDate)}
                      </span>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <div className="text-sm font-semibold">{statusText}</div>

                  {/* Docker status */}
                  <div className="mt-1 flex items-center gap-2 text-xs">
                    <span className={`px-2 py-0.5 rounded-full ${dockerClass}`}>Docker: {dockerLabel}</span>
                  </div>

                  {/* Pricing Info */}
                  <div className="text-xs text-muted-foreground mt-1 flex gap-3 p-1.5 bg-white/50 rounded border border-black/5">
                    <span title="Rate per User" className='flex items-center gap-1 font-mono'>
                      <Users className='h-3 w-3' />
                      ${priceInfo.user.toFixed(2)}
                    </span>
                    <span title="Rate per AI Report" className='flex items-center gap-1 font-mono'>
                      <BrainCircuit className={`h-3 w-3 ${priceInfo.aiEnabled ? 'text-green-600' : 'text-gray-400'}`} />
                      ${priceInfo.ai.toFixed(2)}/AI
                    </span>
                  </div>

                  {/* AI Reports Feature Toggle */}
                  <div className="flex items-center justify-between p-2 bg-blue-50 rounded border border-blue-200">
                    <div className="flex items-center gap-2">
                      <BrainCircuit className={`h-4 w-4 ${t.aiReportsEnabled ? 'text-blue-600' : 'text-gray-400'}`} />
                      <span className="text-xs font-medium text-gray-700">AI Reports Feature</span>
                    </div>
                    <Switch
                      checked={t.aiReportsEnabled || false}
                      onCheckedChange={() => handleToggleAIReports(t.tenantId, t.aiReportsEnabled || false)}
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 mt-2">
                    {/* Edit Pricing Button */}
                    <button
                      onClick={() => {
                        setSelectedPricingTenant(t);
                        setPricingForm({ user: priceInfo.user, ai: priceInfo.ai, aiEnabled: priceInfo.aiEnabled });
                      }}
                      className="px-2 py-1 rounded bg-slate-200 text-slate-800 text-xs hover:bg-slate-300 font-medium"
                    >
                      Pricing
                    </button>

                    {!isRunning && (
                      <button
                        onClick={() => handleDeployTenant(t.tenantId)}
                        disabled={deploying === t.tenantId}
                        className="px-2 py-1 rounded bg-blue-600 text-white text-xs hover:bg-blue-700 disabled:opacity-60"
                      >
                        {deploying === t.tenantId ? 'Deploying…' : 'Deploy'}
                      </button>
                    )}

                    {/* CTA de trial/subscription */}
                    {cta && (
                      <button
                        onClick={() => handleStatusChange(t.tenantId, cta.nextStatus)}
                        className="px-2 py-1 rounded bg-primary text-white text-xs hover:opacity-90"
                      >
                        {cta.label}
                      </button>
                    )}

                    {/* Amplify */}
                    {amplifyInfo && (
                      <a
                        href={amplifyInfo.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 text-white text-xs hover:bg-slate-800"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Amplify
                      </a>
                    )}
                  </div>

                  {/* Tools */}
                  <div className="flex gap-3 mt-1 pt-2 border-t border-black/5">
                    <button
                      onClick={() => handleShowAgreements(t.tenantId)}
                      disabled={loadingAgreements}
                      className="inline-flex items-center gap-1 text-[10px] text-indigo-600 hover:underline"
                    >
                      Agreements
                    </button>
                    <button
                      onClick={() => handleShowGhostUsers(t.tenantId)}
                      disabled={loadingGhostUsers}
                      className="inline-flex items-center gap-1 text-[10px] text-amber-600 hover:underline"
                    >
                      Ghost Users
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
        <div className="grid gap-4 lg:grid-cols-1">
          <Card>
            <CardHeader>
              <CardTitle>Tenant Comparison (Users · Clients · Providers)</CardTitle>
            </CardHeader>
            <CardContent>
              <ChartContainer config={{}} className="h-64">
                <BarChart data={barData} margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis allowDecimals={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="Users" radius={4} fill="var(--color-chart-1)" />
                  <Bar dataKey="Clients" radius={4} fill="var(--color-chart-2)" />
                  <Bar dataKey="Admins" radius={4} fill="var(--color-chart-4)" />
                  <Bar dataKey="Providers" radius={4} fill="var(--color-chart-3)" />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Pricing Modal */}
      {selectedPricingTenant && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedPricingTenant(null)}
        >
          <div
            className="bg-white rounded-lg shadow-xl max-w-sm w-full p-6 animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-bold mb-4">Pricing: {selectedPricingTenant.tenantName}</h2>

            <div className="space-y-4">
              <div className="flex items-center justify-between border-b pb-4">
                <Label htmlFor="ai-enabled" className="text-base">Enable AI Reports</Label>
                <Switch
                  id="ai-enabled"
                  checked={pricingForm.aiEnabled}
                  onCheckedChange={(c) => setPricingForm(p => ({ ...p, aiEnabled: c }))}
                />
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="price-user">Rate Per User ($)</Label>
                <Input
                  id="price-user"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricingForm.user}
                  onFocus={e => e.target.select()}
                  onChange={e => {
                    const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                    setPricingForm(p => ({ ...p, user: isNaN(val) ? 0 : val }));
                  }}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="price-ai">Rate Per AI Report ($)</Label>
                <div className="text-xs text-muted-foreground mb-1">
                  Set custom price (e.g., $0.30/report).
                </div>
                <Input
                  id="price-ai"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pricingForm.ai}
                  disabled={!pricingForm.aiEnabled}
                  className={!pricingForm.aiEnabled ? 'opacity-50' : ''}
                  onFocus={e => e.target.select()}
                  onChange={e => {
                    const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                    setPricingForm(p => ({ ...p, ai: isNaN(val) ? 0 : val }));
                  }}
                />
              </div>

              <div className="flex justify-end gap-2 mt-6">
                <Button variant="outline" onClick={() => setSelectedPricingTenant(null)}>Cancel</Button>
                <Button onClick={handleSavePricing} disabled={savingPricing}>
                  {savingPricing ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Agreements Modal */}
      {agreementsData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => {
            setAgreementsData(null);
            setSelectedTenantForAgreements(null);
          }}
        >
          <div
            className="bg-white rounded-lg shadow-xl max-w-6xl w-full max-h-[80vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b flex justify-between items-center">
              <h2 className="text-xl font-bold">
                User Agreement Acceptances - {agreementsData.tenantName}
                {agreementsData.error && (
                  <span className="ml-2 text-sm text-red-600">({agreementsData.error})</span>
                )}
              </h2>
              <button
                onClick={() => {
                  setAgreementsData(null);
                  setSelectedTenantForAgreements(null);
                }}
                className="text-gray-500 hover:text-gray-700 text-2xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="p-4 overflow-y-auto max-h-[calc(80vh-80px)]">
              {agreementsData.agreements.length === 0 ? (
                <p className="text-center text-gray-500">No agreements found for this tenant.</p>
              ) : (
                <>
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-gray-600">Items per page:</span>
                      <select
                        value={agreementsPageSize}
                        onChange={(e) => {
                          setAgreementsPageSize(Number(e.target.value));
                          setAgreementsPage(1);
                        }}
                        className="border rounded px-2 py-1 text-sm"
                      >
                        <option value={5}>5</option>
                        <option value={10}>10</option>
                        <option value={15}>15</option>
                        <option value={30}>30</option>
                      </select>
                    </div>
                    <div className="text-sm text-gray-600">
                      Total: {agreementsData.agreements.length} agreements
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-100">
                        <tr>
                          <th className="px-3 py-2 text-left">ID</th>
                          <th className="px-3 py-2 text-left">User</th>
                          <th className="px-3 py-2 text-left">Agreement ID</th>
                          <th className="px-3 py-2 text-left">Accepted At</th>
                          <th className="px-3 py-2 text-left">Method</th>
                          <th className="px-3 py-2 text-left">IP Address</th>
                          <th className="px-3 py-2 text-left">Current</th>
                        </tr>
                      </thead>
                      <tbody>
                        {agreementsData.agreements
                          .slice(
                            (agreementsPage - 1) * agreementsPageSize,
                            agreementsPage * agreementsPageSize,
                          )
                          .map((agreement) => (
                            <tr key={agreement.id} className="border-t hover:bg-gray-50">
                              <td className="px-3 py-2">{agreement.id}</td>
                              <td className="px-3 py-2">{agreement.userFullName}</td>
                              <td className="px-3 py-2">{agreement.agreementId}</td>
                              <td className="px-3 py-2">
                                {agreement.acceptedAt
                                  ? new Date(agreement.acceptedAt).toLocaleString()
                                  : 'N/A'}
                              </td>
                              <td className="px-3 py-2">{agreement.acceptanceMethod || 'N/A'}</td>
                              <td className="px-3 py-2">{agreement.ipAddress || 'N/A'}</td>
                              <td className="px-3 py-2">
                                {agreement.isCurrent ? (
                                  <span className="text-green-600">✓</span>
                                ) : (
                                  <span className="text-gray-400">-</span>
                                )}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4 flex items-center justify-between">
                    <button
                      onClick={() => setAgreementsPage((p) => Math.max(1, p - 1))}
                      disabled={agreementsPage === 1}
                      className="px-3 py-1 text-sm border rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Previous
                    </button>
                    <span className="text-sm text-gray-600">
                      Page {agreementsPage} of{' '}
                      {Math.ceil(agreementsData.agreements.length / agreementsPageSize)}
                    </span>
                    <button
                      onClick={() => setAgreementsPage((p) => p + 1)}
                      disabled={
                        agreementsPage >=
                        Math.ceil(agreementsData.agreements.length / agreementsPageSize)
                      }
                      className="px-3 py-1 text-sm border rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Ghost Users Modal */}
      {ghostUsersData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => {
            setGhostUsersData(null);
            setSelectedTenantForGhostUsers(null);
          }}
        >
          <div
            className="bg-white rounded-lg shadow-xl max-w-5xl w-full max-h-[80vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b flex justify-between items-center bg-amber-50">
              <h2 className="text-xl font-bold text-amber-900">
                👻 Ghost Users - {ghostUsersData.tenantName}
                {ghostUsersData.error && (
                  <span className="ml-2 text-sm text-red-600">({ghostUsersData.error})</span>
                )}
              </h2>
              <button
                onClick={() => {
                  setGhostUsersData(null);
                  setSelectedTenantForGhostUsers(null);
                }}
                className="text-gray-500 hover:text-gray-700 text-2xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="p-4 overflow-y-auto max-h-[calc(80vh-80px)]">
              <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-md">
                <p className="text-sm text-amber-800">
                  <strong>⚠️ Ghost Users:</strong> These users have login credentials (password_changed=1) but are NOT registered in the providers table. They can access the system but are invisible in normal user management.
                </p>
              </div>

              {ghostUsersData.ghostUsers.length === 0 ? (
                <p className="text-center text-gray-500 py-8">✅ No ghost users found! All credentialed users are properly registered.</p>
              ) : (
                <>
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-gray-600">Items per page:</span>
                      <select
                        value={ghostUsersPageSize}
                        onChange={(e) => {
                          setGhostUsersPageSize(Number(e.target.value));
                          setGhostUsersPage(1);
                        }}
                        className="border rounded px-2 py-1 text-sm"
                      >
                        <option value={5}>5</option>
                        <option value={10}>10</option>
                        <option value={15}>15</option>
                        <option value={30}>30</option>
                      </select>
                    </div>
                    <div className="text-sm text-gray-600">
                      Total: {ghostUsersData.ghostUsers.length} ghost users
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="bg-amber-50">
                        <tr>
                          <th className="px-3 py-2 text-left">ID</th>
                          <th className="px-3 py-2 text-left">Name</th>
                          <th className="px-3 py-2 text-left">Last Name</th>
                          <th className="px-3 py-2 text-left">Email</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ghostUsersData.ghostUsers
                          .slice(
                            (ghostUsersPage - 1) * ghostUsersPageSize,
                            ghostUsersPage * ghostUsersPageSize,
                          )
                          .map((u) => (
                            <tr key={u.id} className="border-t hover:bg-amber-50/50">
                              <td className="px-3 py-2 font-mono text-xs">{u.id}</td>
                              <td className="px-3 py-2 font-medium">{u.name}</td>
                              <td className="px-3 py-2">{u.lastname}</td>
                              <td className="px-3 py-2 text-gray-600">{u.email}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4 flex items-center justify-between">
                    <button
                      onClick={() => setGhostUsersPage((p) => Math.max(1, p - 1))}
                      disabled={ghostUsersPage === 1}
                      className="px-3 py-1 text-sm border rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Previous
                    </button>
                    <span className="text-sm text-gray-600">
                      Page {ghostUsersPage} of{' '}
                      {Math.ceil(ghostUsersData.ghostUsers.length / ghostUsersPageSize)}
                    </span>
                    <button
                      onClick={() => setGhostUsersPage((p) => p + 1)}
                      disabled={
                        ghostUsersPage >=
                        Math.ceil(ghostUsersData.ghostUsers.length / ghostUsersPageSize)
                      }
                      className="px-3 py-1 text-sm border rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </ProtectedComponent>
  );
}
