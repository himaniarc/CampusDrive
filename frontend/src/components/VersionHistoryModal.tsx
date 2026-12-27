import { useEffect, useState } from 'react';
import { Download, History, RotateCcw, Sparkles } from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { useToast } from '../contexts/ToastContext';
import { apiFetch, downloadAuthenticatedFile } from '../lib/api';
import { formatBytes, formatDateTime } from '../lib/format';
import { FileRecord, FileVersionRecord, TenantUsage } from '../types';
import { Modal } from './Modal';

interface VersionHistoryModalProps {
  file: FileRecord | null;
  onClose: () => void;
  onRestored: (usage: TenantUsage) => void;
}

export function VersionHistoryModal({
  file,
  onClose,
  onRestored,
}: VersionHistoryModalProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [versions, setVersions] = useState<FileVersionRecord[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadVersions = async (fileId: string) => {
    setLoading(true);
    try {
      const data = await apiFetch<{ versions: FileVersionRecord[] }>(
        `/api/files/${fileId}/versions`
      );
      setVersions(data.versions);
    } catch (err) {
      toast.error(
        'Failed to load version history',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (file) {
      loadVersions(file.id);
    } else {
      setVersions([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id]);

  const handleDownloadVersion = async (v: FileVersionRecord) => {
    if (!file) return;
    setDownloadingId(v.id);
    try {
      await downloadAuthenticatedFile(
        `/api/files/${file.id}/versions/${v.id}/download`,
        `v${v.version_number}-${file.name}`
      );
      toast.success(`Downloaded v${v.version_number}`, file.name);
    } catch (err) {
      toast.error(
        'Download failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleRestoreVersion = async (v: FileVersionRecord) => {
    if (!file) return;
    setRestoringId(v.id);
    try {
      const res = await apiFetch<{ message: string; usage: TenantUsage }>(
        `/api/files/${file.id}/versions/${v.id}/restore`,
        { method: 'POST' }
      );
      toast.success('Version restored', res.message);
      onRestored(res.usage);
      await loadVersions(file.id);
    } catch (err) {
      toast.error(
        'Restore failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <Modal
      open={Boolean(file)}
      onClose={onClose}
      title={file ? `Version History — ${file.name}` : 'Version History'}
      description={`Retains up to the latest ${SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} versions. Older versions are automatically deleted.`}
      maxWidth="2xl"
    >
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : versions.length === 0 ? (
        <div className="py-10 text-center">
          <History className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm text-slate-500">No versions found for this file.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {versions.map((v) => (
            <div
              key={v.id}
              className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                v.is_current
                  ? 'border-brand-200 bg-brand-50/40'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-medium text-white">
                    v{v.version_number}
                  </span>
                  {v.is_current && (
                    <span className="inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                      Current
                    </span>
                  )}
                  {v.is_deduplicated && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/60">
                      <Sparkles className="h-3 w-3" />
                      Deduplicated
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  Uploaded by <span className="font-medium text-slate-800">{v.uploader_name}</span>{' '}
                  · {formatDateTime(v.created_at)} ·{' '}
                  <span className="font-mono">{formatBytes(v.size_bytes)}</span>
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                  SHA-256: {v.content_hash.slice(0, 16)}…
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5 text-xs"
                  onClick={() => handleDownloadVersion(v)}
                  disabled={downloadingId === v.id}
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingId === v.id ? 'Loading...' : 'Download'}
                </button>
                {!v.is_current && (
                  <button
                    type="button"
                    className="btn-primary px-3 py-1.5 text-xs"
                    onClick={() => handleRestoreVersion(v)}
                    disabled={restoringId === v.id}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {restoringId === v.id ? 'Restoring...' : 'Restore'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
