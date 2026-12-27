import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  ShieldX,
} from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiFetch } from '../lib/api';
import { formatCountdown, formatDateTime } from '../lib/format';
import { FileRecord, ShareLinkRecord } from '../types';
import { Modal } from './Modal';

interface ShareModalProps {
  file: FileRecord | null;
  onClose: () => void;
  onShared?: () => void;
}

export function ShareModal({ file, onClose, onShared }: ShareModalProps) {
  const { user, role } = useAuth();
  const toast = useToast();
  const [shares, setShares] = useState<ShareLinkRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    if (!file) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [file]);

  const loadShares = async (fileId: string) => {
    setLoading(true);
    try {
      const data = await apiFetch<{ shares: ShareLinkRecord[] }>(
        `/api/files/${fileId}/shares`
      );
      setShares(data.shares);
    } catch (err) {
      toast.error(
        'Failed to load share links',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (file) {
      loadShares(file.id);
    } else {
      setShares([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  const handleCreateShare = async () => {
    if (!file) return;
    setCreating(true);
    try {
      const res = await apiFetch<{ share: ShareLinkRecord }>(
        `/api/files/${file.id}/share`,
        { method: 'POST' }
      );
      toast.success(
        'Share link created',
        `Expires automatically in ${SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES} minutes.`
      );
      await loadShares(file.id);
      await copyLink(res.share.id, res.share.share_url);
      onShared?.();
    } catch (err) {
      toast.error(
        'Could not create share link',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setCreating(false);
    }
  };

  const copyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      toast.info('Copy link manually', url);
    }
  };

  const handleRevoke = async (shareId: string) => {
    if (!file) return;
    setRevokingId(shareId);
    try {
      await apiFetch(`/api/shares/${shareId}`, { method: 'DELETE' });
      toast.success('Share link revoked');
      await loadShares(file.id);
    } catch (err) {
      toast.error(
        'Revoke failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Modal
      open={Boolean(file)}
      onClose={onClose}
      title={file ? `Share — ${file.name}` : 'Share File'}
      description={`Anyone with the link can download this file for exactly ${SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES} minutes. After expiry, the link returns HTTP 410.`}
      maxWidth="xl"
    >
      <div className="flex flex-col gap-3 rounded-xl border border-brand-100 bg-brand-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Generate expiring download link
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            Uses a 256-bit random token and validates expiry on the backend.
          </p>
        </div>
        <button
          type="button"
          id="create-share-link-btn"
          className="btn-primary shrink-0"
          onClick={handleCreateShare}
          disabled={creating}
        >
          <Link2 className="h-4 w-4" />
          {creating ? 'Generating...' : 'Create 10-min Link'}
        </button>
      </div>

      <div className="mt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Links for this file
        </h3>

        {loading ? (
          <div className="mt-3 space-y-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : shares.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
            No share links generated yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {shares.map((s) => {
              const expiredNow = new Date(s.expires_at).getTime() <= nowMs;
              const effectiveStatus = s.revoked_at
                ? 'revoked'
                : expiredNow
                ? 'expired'
                : 'active';
              const canRevoke =
                effectiveStatus === 'active' &&
                (s.created_by === user?.id || role === 'owner');

              return (
                <div
                  key={s.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          effectiveStatus === 'active'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : effectiveStatus === 'revoked'
                            ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {effectiveStatus === 'active'
                          ? 'Active'
                          : effectiveStatus === 'revoked'
                          ? 'Revoked'
                          : 'Expired'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        {effectiveStatus === 'active'
                          ? `Expires in ${formatCountdown(s.expires_at, nowMs)}`
                          : `Expired ${formatDateTime(s.expires_at)}`}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {s.download_count} downloads
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={s.share_url}
                      className="input-field font-mono text-xs py-1.5 bg-slate-50"
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1.5 text-xs shrink-0"
                      onClick={() => copyLink(s.id, s.share_url)}
                      title="Copy link"
                    >
                      {copiedId === s.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {effectiveStatus === 'active' && (
                      <a
                        href={s.share_url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary px-2.5 py-1.5 text-xs shrink-0"
                        title="Open share link"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {canRevoke && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 shrink-0"
                        onClick={() => handleRevoke(s.id)}
                        disabled={revokingId === s.id}
                        title="Revoke share link"
                      >
                        <ShieldX className="h-3.5 w-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
