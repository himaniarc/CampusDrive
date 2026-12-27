import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { HardDrive, Layers, Sparkles, Files } from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { Layout } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiFetch } from '../lib/api';
import { formatBytes, formatBytesMB, formatDateTime } from '../lib/format';
import { TenantUsage, TypeBreakdownItem, UsageSnapshot } from '../types';

export function AnalyticsPage({
  usage,
  onUsageChange,
}: {
  usage: TenantUsage | null;
  onUsageChange: (u: TenantUsage) => void;
}) {
  const { tenant } = useAuth();
  const toast = useToast();
  const [history, setHistory] = useState<UsageSnapshot[]>([]);
  const [breakdown, setBreakdown] = useState<TypeBreakdownItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!tenant?.id) return;
    try {
      const res = await apiFetch<{
        current: TenantUsage;
        history: UsageSnapshot[];
        breakdown: TypeBreakdownItem[];
      }>(`/api/tenants/${tenant.id}/usage/history`);
      onUsageChange(res.current);
      setHistory(res.history);
      setBreakdown(res.breakdown);
    } catch (err) {
      toast.error(
        'Failed to load analytics',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [tenant?.id, onUsageChange, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const chartData = history.map((s) => ({
    label: new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(s.recorded_at)),
    fullDate: formatDateTime(s.recorded_at),
    physicalMB: Number((Number(s.used_bytes) / (1024 * 1024)).toFixed(2)),
    logicalMB: Number((Number(s.logical_bytes) / (1024 * 1024)).toFixed(2)),
  }));

  const barData = breakdown.map((b) => ({
    type: b.type,
    mb: Number((b.bytes / (1024 * 1024)).toFixed(2)),
    count: b.count,
  }));

  return (
    <Layout
      usage={usage}
      title="Usage Analytics"
      subtitle="Bonus: storage usage over time, file-type distribution, and deduplication savings"
    >
      <div className="space-y-6">
        {/* Stat cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: 'Physical Storage Used',
              value: formatBytesMB(usage?.used_bytes ?? 0),
              sub: `of ${SYSTEM_CONFIG.TENANT_QUOTA_MB} MB quota`,
              icon: HardDrive,
              tone: 'bg-brand-50 text-brand-600',
            },
            {
              label: 'Saved by Deduplication',
              value: formatBytes(usage?.dedup_saved_bytes ?? 0),
              sub: `${usage?.unique_blob_count ?? 0} unique blobs stored`,
              icon: Sparkles,
              tone: 'bg-emerald-50 text-emerald-600',
            },
            {
              label: 'Logical Files',
              value: String(usage?.file_count ?? 0),
              sub: 'Active filenames in vault',
              icon: Files,
              tone: 'bg-sky-50 text-sky-600',
            },
            {
              label: 'Stored Versions',
              value: String(usage?.version_count ?? 0),
              sub: `Max ${SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} kept per file`,
              icon: Layers,
              tone: 'bg-amber-50 text-amber-600',
            },
          ].map(({ label, value, sub, icon: Icon, tone }) => (
            <div key={label} className="card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{label}</span>
                <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900 font-mono">
                {value}
              </p>
              <p className="mt-1 text-xs text-slate-500">{sub}</p>
            </div>
          ))}
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="card p-5 lg:col-span-8">
            <h2 className="text-sm font-semibold text-slate-900">
              Storage Usage Over Time (MB)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Physical stored usage vs logical size (shows deduplication savings)
            </p>

            {loading ? (
              <div className="mt-4 h-72 animate-pulse rounded-xl bg-slate-100" />
            ) : chartData.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-xs text-slate-500">
                Upload or delete files to populate your usage timeline.
              </div>
            ) : (
              <div className="mt-5 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="physicalGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2563eb" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#2563eb" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id="logicalGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, SYSTEM_CONFIG.TENANT_QUOTA_MB]}
                      unit=" MB"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <ReferenceLine
                      y={SYSTEM_CONFIG.TENANT_QUOTA_MB}
                      stroke="#ef4444"
                      strokeDasharray="4 4"
                      label={{
                        value: `${SYSTEM_CONFIG.TENANT_QUOTA_MB} MB Quota`,
                        position: 'insideTopRight',
                        fill: '#dc2626',
                        fontSize: 11,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="logicalMB"
                      name="Logical Size (MB)"
                      stroke="#10b981"
                      strokeWidth={1.8}
                      fill="url(#logicalGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="physicalMB"
                      name="Stored Quota Used (MB)"
                      stroke="#2563eb"
                      strokeWidth={2.2}
                      fill="url(#physicalGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="card p-5 lg:col-span-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Storage by File Type
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Unique blobs grouped by MIME type
            </p>

            {loading ? (
              <div className="mt-4 h-72 animate-pulse rounded-xl bg-slate-100" />
            ) : barData.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-xs text-slate-500">
                No stored files yet.
              </div>
            ) : (
              <div className="mt-5 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="type"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                    />
                    <YAxis
                      unit=" MB"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="mb" name="Storage (MB)" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}
