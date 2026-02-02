'use client';

import { useState, useEffect } from 'react';
import { PageHeader } from '@/components/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

type MonthlyActivityTenant = {
  tenantId: string;
  companyName: string;
  year: number;
  month: number;
  summary: {
    totalDays: number;
    totalActiveUserDays: number;
    avgActiveUsersPerDay: number;
    uniqueUsersInMonth: number;
    totalMinutes: number;
    totalSessions: number;
  };
  error?: string;
};

type MonthlyActivityResponse = {
  tenants: MonthlyActivityTenant[];
  totalTenants: number;
  period: {
    year: number;
    month: number;
    monthName: string;
  };
  grandTotals: {
    totalActiveUserDays: number;
    uniqueUsersAcrossAllTenants: number;
    totalMinutes: number;
    totalSessions: number;
  };
};

export default function ActivityPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<MonthlyActivityResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Date selection
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);

  const years = [2024, 2025, 2026];
  const months = [
    { value: 1, label: 'January' },
    { value: 2, label: 'February' },
    { value: 3, label: 'March' },
    { value: 4, label: 'April' },
    { value: 5, label: 'May' },
    { value: 6, label: 'June' },
    { value: 7, label: 'July' },
    { value: 8, label: 'August' },
    { value: 9, label: 'September' },
    { value: 10, label: 'October' },
    { value: 11, label: 'November' },
    { value: 12, label: 'December' },
  ];

  useEffect(() => {
    fetchActivity();
  }, [selectedYear, selectedMonth]);

  const fetchActivity = async () => {
    setLoading(true);
    setError(null);

    try {
      const url = `/api/activity/monthly?year=${selectedYear}&month=${selectedMonth}`;
      const res = await fetch(url, { cache: 'no-store' });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const json = await res.json();
      setData(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to load activity data');
    } finally {
      setLoading(false);
    }
  };

  const formatMinutes = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hours > 0) {
      return `${hours}h ${mins}m`;
    }
    return `${mins}m`;
  };

  const formatNumber = (num: number) => {
    return new Intl.NumberFormat('en-US').format(num);
  };

  return (
    <>
      <PageHeader
        title="User Activity Tracking"
        description="Monthly active user metrics for billing"
      >
        <div className="flex gap-2">
          <Select
            value={selectedYear.toString()}
            onValueChange={(v) => setSelectedYear(parseInt(v))}
          >
            <SelectTrigger className="w-[120px]">
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {years.map((y) => (
                <SelectItem key={y} value={y.toString()}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={selectedMonth.toString()}
            onValueChange={(v) => setSelectedMonth(parseInt(v))}
          >
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="Month" />
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m.value} value={m.value.toString()}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button onClick={fetchActivity} variant="outline" size="sm">
            Refresh
          </Button>
        </div>
      </PageHeader>

      {error && (
        <div className="rounded-lg bg-red-50 p-4 text-red-800 mb-4">
          Error: {error}
        </div>
      )}

      {/* Grand Totals */}
      {!loading && data && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 mb-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Active User-Days
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatNumber(data.grandTotals.totalActiveUserDays)}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                For billing calculation
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Unique Users
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatNumber(data.grandTotals.uniqueUsersAcrossAllTenants)}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Across all tenants
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Active Time
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatMinutes(data.grandTotals.totalMinutes)}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                All tenants combined
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Sessions
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatNumber(data.grandTotals.totalSessions)}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Login sessions tracked
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tenant Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {loading &&
          [1, 2, 3, 4, 5, 6].map((i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-4 w-3/4" />
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </CardContent>
            </Card>
          ))}

        {!loading &&
          data &&
          data.tenants.map((tenant) => (
            <Card
              key={tenant.tenantId}
              className={tenant.error ? 'border-red-200' : ''}
            >
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {tenant.companyName}
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {tenant.tenantId}
                </p>
              </CardHeader>
              <CardContent className="space-y-2">
                {tenant.error ? (
                  <div className="rounded-md bg-red-50 p-3 text-sm text-red-600">
                    <p className="font-semibold">Unable to load metrics</p>
                    <p className="mt-1">{tenant.error}</p>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        Active User-Days:
                      </span>
                      <span className="font-semibold">
                        {formatNumber(tenant.summary.totalActiveUserDays)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        Unique Users:
                      </span>
                      <span>{tenant.summary.uniqueUsersInMonth}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        Avg Users/Day:
                      </span>
                      <span>{tenant.summary.avgActiveUsersPerDay}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        Active Days:
                      </span>
                      <span>{tenant.summary.totalDays} days</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        Total Time:
                      </span>
                      <span>{formatMinutes(tenant.summary.totalMinutes)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Sessions:</span>
                      <span>{formatNumber(tenant.summary.totalSessions)}</span>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          ))}
      </div>
    </>
  );
}
