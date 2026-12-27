import { HardDrive, Sparkles } from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { formatBytes, formatBytesMB } from '../lib/format';
import { TenantUsage } from '../types';

interface QuotaMeterProps {
  usage: TenantUsage | null;
  compact?: boolean;
}

export function QuotaMeter({ usage, compact = false }: QuotaMeterProps) {
  const quotaBytes = usage?.quota_bytes ?? SYSTEM_CONFIG.TENANT_QUOTA_BYTES;
  const usedBytes = usage?.used_bytes ?? 0;
  const remainingBytes = usage?.remaining_bytes ?? quotaBytes;
  const dedupSaved = usage?.dedup_saved_bytes ?? 0;
  const pct = usage?.percentage_used ?? 0;

  const barColor =
    pct >= 90
      ? 'bg-red-500'
      : pct >= 75
      ? 'bg-amber-500'
      : 'bg-brand-600';

  if (compact) {
    return (
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
        <div className="flex items-center justify-between text-xs font-medium text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5 text-brand-600" />
            Vault Storage
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {pct.toFixed(0)}%
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
          <div
            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
            style={{ width: `${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            <strong className="font-medium text-slate-700">
              {formatBytesMB(usedBytes)}
            </strong>{' '}
            used
          </span>
          <span>{formatBytesMB(remainingBytes)} free</span>
        </div>
      </div>
    );
  }

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            <HardDrive className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Tenant Storage Quota
            </h3>
            <p className="text-xs text-slate-500">
              Counts all stored versions across your vault (max{' '}
              {SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} versions/file)
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold text-slate-900 font-mono">
            {formatBytesMB(usedBytes)}{' '}
            <span className="font-sans text-xs font-normal text-slate-500">
              / {formatBytesMB(quotaBytes)}
            </span>
          </p>
          <p className="text-xs text-slate-500">
            {formatBytesMB(remainingBytes)} remaining
          </p>
        </div>
      </div>

      <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
          style={{ width: `${Math.max(pct > 0 ? 1.5 : 0, Math.min(100, pct))}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            <strong className="font-medium text-slate-700">
              {usage?.file_count ?? 0}
            </strong>{' '}
            files
          </span>
          <span>
            <strong className="font-medium text-slate-700">
              {usage?.version_count ?? 0}
            </strong>{' '}
            stored versions
          </span>
          <span>
            <strong className="font-medium text-slate-700">
              {pct.toFixed(1)}%
            </strong>{' '}
            used
          </span>
        </div>
        {dedupSaved > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/70">
            <Sparkles className="h-3 w-3" />
            {formatBytes(dedupSaved)} saved by deduplication
          </span>
        )}
      </div>
    </div>
  );
}
