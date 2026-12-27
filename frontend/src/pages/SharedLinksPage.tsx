import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  ShieldX,
} from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { Layout } from '../components/Layout';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiFetch } from '../lib/api';
import { formatCountdown, formatDateTime } from '../lib/format';
import { ShareLinkRecord, TenantUsage } from '../types';

export function SharedLinksPage({ usage }: { usage: TenantUsage | null }) {
  const { user, role } = useAuth();
  const toast = useToast();
  const [shares, setShares] = useState<ShareLinkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ shares: ShareLinkRecord[] }>('/api/shares');
      setShares(res.shares);
    } catch (err) {
      toast.error(
        'Failed to load share links',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const copyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 2000);
    } catch {
      toast.info('Copy link manually', url);
    }
  };

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      await apiFetch(`/api/shares/${id}`, { method: 'DELETE' });
      toast.success('Share link revoked');
      load();
    } catch (err) {
      toast.error('Revoke failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Layout
      usage={usage}
      title="Share Links"
      subtitle={`Manage ${SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES}-minute expiring download links across your tenant`}
      headerAction={
        <button type="button" className="btn-secondary" onClick={load}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      }
    >
      <div className="card overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : shares.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Link2 className="h-7 w-7" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900">
              No share links yet
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Open the File Vault and click the Share icon on any file to generate a{' '}
              {SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES}-minute expiring download link.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3">File</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Expiry</th>
                  <th className="px-3 py-3 hidden md:table-cell">Created by</th>
                  <th className="px-3 py-3 text-center">Downloads</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {shares.map((s) => {
                  const expiredNow = new Date(s.expires_at).getTime() <= nowMs;
                  const status = s.revoked_at
                    ? 'revoked'
                    : expiredNow
                    ? 'expired'
                    : 'active';
                  const canRevoke =
                    status === 'active' &&
                    (s.created_by === user?.id || role === 'owner');

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900 truncate max-w-[220px]">
                          {s.file_name}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 truncate max-w-[220px]">
                          /s/{s.token.slice(0, 14)}…
                        </p>
                      </td>
                      <td className="px-3 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : status === 'revoked'
                              ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                          {status === 'active'
                            ? formatCountdown(s.expires_at, nowMs)
                            : formatDateTime(s.expires_at)}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-xs text-slate-600 hidden md:table-cell">
                        {s.created_by_name}
                      </td>
                      <td className="px-3 py-3.5 text-center font-mono text-xs text-slate-700">
                        {s.download_count}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyUrl(s.id, s.share_url)}
                            className="btn-secondary px-2.5 py-1.5 text-xs"
                            title="Copy share URL"
                          >
                            {copiedId === s.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <a
                            href={s.share_url}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-secondary px-2.5 py-1.5 text-xs"
                            title="Test share URL"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                          {canRevoke && (
                            <button
                              type="button"
                              onClick={() => handleRevoke(s.id)}
                              disabled={revokingId === s.id}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                            >
                              <ShieldX className="h-3.5 w-3.5" />
                              Revoke
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
}
