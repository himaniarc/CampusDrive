import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Download,
  Link2,
  RefreshCw,
  RotateCcw,
  ShieldX,
  Trash2,
  UploadCloud,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiFetch } from '../lib/api';
import { formatDateTime, formatRelativeTime } from '../lib/format';
import { ActivityLogRecord, TenantUsage } from '../types';

const ACTION_FILTERS = [
  { key: 'all', label: 'All Events' },
  { key: 'upload', label: 'Uploads' },
  { key: 'download', label: 'Downloads' },
  { key: 'share', label: 'Shares' },
  { key: 'restore', label: 'Restores' },
  { key: 'delete', label: 'Deletes' },
];

function getActionMeta(action: string) {
  switch (action) {
    case 'upload':
      return {
        label: 'Uploaded',
        icon: UploadCloud,
        classes: 'bg-brand-50 text-brand-700 ring-brand-200/70',
      };
    case 'download':
      return {
        label: 'Downloaded',
        icon: Download,
        classes: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70',
      };
    case 'share':
      return {
        label: 'Shared',
        icon: Link2,
        classes: 'bg-sky-50 text-sky-700 ring-sky-200/70',
      };
    case 'restore':
      return {
        label: 'Restored',
        icon: RotateCcw,
        classes: 'bg-amber-50 text-amber-700 ring-amber-200/70',
      };
    case 'delete':
      return {
        label: 'Deleted',
        icon: Trash2,
        classes: 'bg-red-50 text-red-700 ring-red-200/70',
      };
    case 'revoke_share':
      return {
        label: 'Revoked Link',
        icon: ShieldX,
        classes: 'bg-slate-100 text-slate-700 ring-slate-200',
      };
    case 'member_joined':
      return {
        label: 'Member Joined',
        icon: UserPlus,
        classes: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70',
      };
    case 'member_removed':
      return {
        label: 'Member Removed',
        icon: UserMinus,
        classes: 'bg-red-50 text-red-700 ring-red-200/70',
      };
    default:
      return {
        label: action,
        icon: Activity,
        classes: 'bg-slate-100 text-slate-700 ring-slate-200',
      };
  }
}

export function ActivityPage({ usage }: { usage: TenantUsage | null }) {
  const { tenant } = useAuth();
  const toast = useToast();
  const [filter, setFilter] = useState('all');
  const [activities, setActivities] = useState<ActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!tenant?.id) return;
    setLoading(true);
    try {
      const qs = filter !== 'all' ? `?action=${filter}&limit=100` : '?limit=100';
      const res = await apiFetch<{ activities: ActivityLogRecord[] }>(
        `/api/tenants/${tenant.id}/activity${qs}`
      );
      setActivities(res.activities);
    } catch (err) {
      toast.error(
        'Failed to load activity log',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [tenant?.id, filter, toast]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Layout
      usage={usage}
      title="Activity Log"
      subtitle="Immutable audit trail of every upload, download, share, restore, and delete"
      headerAction={
        <button type="button" className="btn-secondary" onClick={load}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      }
    >
      <div className="space-y-5">
        {/* Filter chips */}
        <div className="flex flex-wrap gap-2">
          {ACTION_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                filter === f.key
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Timeline */}
        <div className="card p-5 sm:p-6">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : activities.length === 0 ? (
            <div className="py-14 text-center">
              <Activity className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                No activity entries yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Events for your tenant will appear chronologically here.
              </p>
            </div>
          ) : (
            <ol className="relative space-y-5 border-l border-slate-200 ml-3 pl-6">
              {activities.map((entry) => {
                const meta = getActionMeta(entry.action);
                const Icon = meta.icon;
                const d = entry.details || {};
                return (
                  <li key={entry.id} className="relative">
                    <span
                      className={`absolute -left-[37px] flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white ${meta.classes}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>

                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-sm text-slate-700">
                        <span className="font-semibold text-slate-900">
                          {entry.user_name}
                        </span>{' '}
                        <span className="text-slate-600">
                          {meta.label.toLowerCase()}
                        </span>
                        {entry.file_name && (
                          <>
                            {' '}
                            <span className="font-medium text-slate-900 break-all">
                              {entry.file_name}
                            </span>
                          </>
                        )}
                      </div>
                      <span
                        className="text-[11px] text-slate-400 whitespace-nowrap"
                        title={formatDateTime(entry.created_at)}
                      >
                        {formatRelativeTime(entry.created_at)} ·{' '}
                        {formatDateTime(entry.created_at)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      {Boolean(d.version_number) && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">
                          v{String(d.version_number)}
                        </span>
                      )}
                      {Boolean(d.restored_from_version) && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
                          from v{String(d.restored_from_version)} → v
                          {String(d.new_version_number)}
                        </span>
                      )}
                      {Boolean(d.is_deduplicated) && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                          deduplicated (0 extra bytes)
                        </span>
                      )}
                      {Boolean(d.pruned_versions) &&
                        Number(d.pruned_versions) > 0 && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                            pruned {String(d.pruned_versions)} older version(s)
                          </span>
                        )}
                      {Boolean(d.via_share_link) && (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">
                          via public share link
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </Layout>
  );
}
