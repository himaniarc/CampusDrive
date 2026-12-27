import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowUpDown,
  Download,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Link2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { DeleteConfirmDialog } from '../components/DeleteConfirmDialog';
import { FilePreviewModal } from '../components/FilePreviewModal';
import { Layout } from '../components/Layout';
import { QuotaMeter } from '../components/QuotaMeter';
import { ShareModal } from '../components/ShareModal';
import { UploadModal } from '../components/UploadModal';
import { VersionHistoryModal } from '../components/VersionHistoryModal';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiFetch, downloadAuthenticatedFile } from '../lib/api';
import {
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  getFileTypeBadgeClasses,
  getFileTypeLabel,
} from '../lib/format';
import { ActivityLogRecord, FileRecord, TenantUsage } from '../types';

function FileIcon({ extension }: { extension: string }) {
  const label = getFileTypeLabel(extension);
  if (label === 'PNG' || label === 'JPG') {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
        <FileImage className="h-4.5 w-4.5" />
      </div>
    );
  }
  if (label === 'DOCX') {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
        <FileSpreadsheet className="h-4.5 w-4.5" />
      </div>
    );
  }
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
      <FileText className="h-4.5 w-4.5" />
    </div>
  );
}

function ActivityMiniIcon({ action }: { action: string }) {
  switch (action) {
    case 'upload':
      return <UploadCloud className="h-3.5 w-3.5 text-brand-600" />;
    case 'download':
      return <Download className="h-3.5 w-3.5 text-emerald-600" />;
    case 'share':
      return <Link2 className="h-3.5 w-3.5 text-sky-600" />;
    case 'restore':
      return <RotateCcw className="h-3.5 w-3.5 text-amber-600" />;
    case 'delete':
      return <Trash2 className="h-3.5 w-3.5 text-red-600" />;
    default:
      return <Activity className="h-3.5 w-3.5 text-slate-500" />;
  }
}

export function VaultPage({
  usage,
  onUsageChange,
}: {
  usage: TenantUsage | null;
  onUsageChange: (u: TenantUsage) => void;
}) {
  const { tenant } = useAuth();
  const toast = useToast();

  const [files, setFiles] = useState<FileRecord[]>([]);
  const [recentActivity, setRecentActivity] = useState<ActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [versionFile, setVersionFile] = useState<FileRecord | null>(null);
  const [shareFile, setShareFile] = useState<FileRecord | null>(null);
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null);
  const [deleteFile, setDeleteFile] = useState<FileRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const fetchVault = useCallback(async () => {
    if (!tenant?.id) return;
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (typeFilter !== 'all') params.set('type', typeFilter);
      params.set('sort', sortBy);
      params.set('order', sortOrder);

      const [filesRes, activityRes] = await Promise.all([
        apiFetch<{ files: FileRecord[]; usage: TenantUsage }>(
          `/api/files?${params.toString()}`
        ),
        apiFetch<{ activities: ActivityLogRecord[] }>(
          `/api/tenants/${tenant.id}/activity?limit=6`
        ),
      ]);

      setFiles(filesRes.files);
      onUsageChange(filesRes.usage);
      setRecentActivity(activityRes.activities);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load vault.');
    } finally {
      setLoading(false);
    }
  }, [tenant?.id, search, typeFilter, sortBy, sortOrder, onUsageChange]);

  useEffect(() => {
    const timer = setTimeout(fetchVault, search ? 220 : 0);
    return () => clearTimeout(timer);
  }, [fetchVault, search]);

  const handleSort = (column: 'date' | 'name' | 'size') => {
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortOrder(column === 'name' ? 'asc' : 'desc');
    }
  };

  const handleDownload = async (file: FileRecord) => {
    setDownloadingId(file.id);
    try {
      await downloadAuthenticatedFile(`/api/files/${file.id}/download`, file.name);
      toast.success('Download started', file.name);
      fetchVault();
    } catch (err) {
      toast.error(
        'Download failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteFile) return;
    setDeleting(true);
    try {
      const res = await apiFetch<{ message: string; usage: TenantUsage }>(
        `/api/files/${deleteFile.id}`,
        { method: 'DELETE' }
      );
      toast.success('File deleted', res.message);
      onUsageChange(res.usage);
      setDeleteFile(null);
      fetchVault();
    } catch (err) {
      toast.error(
        'Delete failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Layout
      usage={usage}
      title="File Vault"
      subtitle={`${tenant?.name || 'Workspace'} · Private cloud object storage`}
      headerAction={
        <button
          type="button"
          id="open-upload-modal-btn"
          className="btn-primary"
          onClick={() => setUploadOpen(true)}
        >
          <UploadCloud className="h-4 w-4" />
          <span>Upload File</span>
        </button>
      }
    >
      <div className="space-y-6">
        {/* Storage Quota Banner */}
        <QuotaMeter usage={usage} />

        {/* Main Vault Grid */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* File Browser */}
          <div className="xl:col-span-8 space-y-4">
            {/* Search & Filters */}
            <div className="card p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search files by name..."
                    className="input-field pl-9"
                    id="vault-search-input"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="input-field w-auto min-w-[110px]"
                    aria-label="Filter by file type"
                  >
                    <option value="all">All types</option>
                    {SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.map((t) => (
                      <option key={t} value={t.toLowerCase()}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={`${sortBy}:${sortOrder}`}
                    onChange={(e) => {
                      const [col, ord] = e.target.value.split(':') as [
                        'date' | 'name' | 'size',
                        'asc' | 'desc'
                      ];
                      setSortBy(col);
                      setSortOrder(ord);
                    }}
                    className="input-field w-auto min-w-[140px]"
                    aria-label="Sort files"
                  >
                    <option value="date:desc">Newest first</option>
                    <option value="date:asc">Oldest first</option>
                    <option value="name:asc">Name (A–Z)</option>
                    <option value="name:desc">Name (Z–A)</option>
                    <option value="size:desc">Largest first</option>
                    <option value="size:asc">Smallest first</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Files Table */}
            <div className="card overflow-hidden">
              {loading ? (
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />
                  ))}
                </div>
              ) : error ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-medium text-red-700">{error}</p>
                  <button
                    type="button"
                    className="btn-secondary mt-3 text-xs"
                    onClick={fetchVault}
                  >
                    Retry
                  </button>
                </div>
              ) : files.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                    <FolderOpen className="h-7 w-7" />
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-slate-900">
                    {search || typeFilter !== 'all'
                      ? 'No matching files found'
                      : 'Your tenant vault is empty'}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {search || typeFilter !== 'all'
                      ? 'Try clearing your search or type filter.'
                      : `Upload ${SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.join(', ')} files up to ${SYSTEM_CONFIG.TENANT_QUOTA_MB} MB total. Files are stored securely in Supabase Storage.`}
                  </p>
                  {!search && typeFilter === 'all' && (
                    <button
                      type="button"
                      className="btn-primary mt-5"
                      onClick={() => setUploadOpen(true)}
                    >
                      <UploadCloud className="h-4 w-4" />
                      Upload First File
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => handleSort('name')}
                            className="inline-flex items-center gap-1 hover:text-slate-800"
                          >
                            Name
                            <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                        <th className="px-3 py-3 hidden sm:table-cell">Type</th>
                        <th className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => handleSort('size')}
                            className="inline-flex items-center gap-1 hover:text-slate-800"
                          >
                            Size
                            <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                        <th className="px-3 py-3 hidden md:table-cell">Owner</th>
                        <th className="px-3 py-3 hidden lg:table-cell">
                          <button
                            type="button"
                            onClick={() => handleSort('date')}
                            className="inline-flex items-center gap-1 hover:text-slate-800"
                          >
                            Updated
                            <ArrowUpDown className="h-3 w-3" />
                          </button>
                        </th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {files.map((file) => (
                        <tr
                          key={file.id}
                          className="group transition hover:bg-slate-50/80"
                        >
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <FileIcon extension={file.extension} />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    file.is_previewable
                                      ? setPreviewFile(file)
                                      : handleDownload(file)
                                  }
                                  className="block max-w-[210px] truncate text-left text-sm font-medium text-slate-900 hover:text-brand-600 sm:max-w-[260px]"
                                  title={file.name}
                                >
                                  {file.name}
                                </button>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                  <span className="font-mono text-slate-600">
                                    v{file.current_version_number}
                                  </span>
                                  <span>
                                    ({file.version_count}/{SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE}{' '}
                                    kept)
                                  </span>
                                  {file.is_deduplicated && (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.2 text-[10px] font-medium text-emerald-700"
                                      title="Identical content hash stored once"
                                    >
                                      <Sparkles className="h-2.5 w-2.5" />
                                      dedup
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3.5 hidden sm:table-cell">
                            <span
                              className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ${getFileTypeBadgeClasses(
                                file.extension
                              )}`}
                            >
                              {getFileTypeLabel(file.extension)}
                            </span>
                          </td>
                          <td className="px-3 py-3.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                            {formatBytes(file.size_bytes)}
                          </td>
                          <td className="px-3 py-3.5 text-xs text-slate-600 hidden md:table-cell max-w-[140px] truncate">
                            {file.owner_name}
                          </td>
                          <td
                            className="px-3 py-3.5 text-xs text-slate-500 whitespace-nowrap hidden lg:table-cell"
                            title={formatDateTime(file.updated_at)}
                          >
                            {formatRelativeTime(file.updated_at)}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center justify-end gap-1">
                              {file.is_previewable && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewFile(file)}
                                  title="Preview in browser"
                                  aria-label={`Preview ${file.name}`}
                                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/60 hover:text-slate-900"
                                >
                                  <Eye className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownload(file)}
                                disabled={downloadingId === file.id}
                                title="Download file"
                                aria-label={`Download ${file.name}`}
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-brand-50 hover:text-brand-600"
                              >
                                <Download className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setVersionFile(file)}
                                title="Version history"
                                aria-label={`Version history for ${file.name}`}
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-amber-50 hover:text-amber-600"
                              >
                                <History className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setShareFile(file)}
                                title="Share (10-min expiring link)"
                                aria-label={`Share ${file.name}`}
                                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-sky-50 hover:text-sky-600"
                              >
                                <Link2 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteFile(file)}
                                title="Delete file"
                                aria-label={`Delete ${file.name}`}
                                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Recent Activity */}
          <div className="xl:col-span-4 space-y-4">
            <div className="card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Recent Activity
                </h2>
                <Link
                  to="/activity"
                  className="text-xs font-medium text-brand-600 hover:text-brand-700"
                >
                  View all
                </Link>
              </div>

              {recentActivity.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  Uploads, downloads, shares, restores, and deletes appear here.
                </p>
              ) : (
                <div className="mt-4 space-y-3.5">
                  {recentActivity.map((item) => (
                    <div key={item.id} className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                        <ActivityMiniIcon action={item.action} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs leading-snug text-slate-700">
                          <span className="font-semibold text-slate-900">
                            {item.user_name}
                          </span>{' '}
                          <span className="capitalize">
                            {item.action.replace('_', ' ')}
                          </span>
                          {item.file_name && (
                            <>
                              {' '}
                              <span className="font-medium text-slate-900 break-all">
                                {item.file_name}
                              </span>
                            </>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {formatRelativeTime(item.created_at)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick System Parameters Reference Card */}
            <div className="card p-5 bg-slate-50/50">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Workspace Rules
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Storage Quota</dt>
                  <dd className="font-mono font-semibold text-slate-800">
                    {SYSTEM_CONFIG.TENANT_QUOTA_MB} MB
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Share Link Expiry</dt>
                  <dd className="font-mono font-semibold text-slate-800">
                    {SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES} min
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Versions Kept</dt>
                  <dd className="font-mono font-semibold text-slate-800">
                    {SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} max
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Allowed Types</dt>
                  <dd className="font-semibold text-slate-800">
                    {SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.join(', ')}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        existingFilenames={files.map((f) => f.name)}
        onUploaded={(res) => {
          toast.success(
            res.isNewVersion ? 'New version uploaded' : 'File uploaded',
            res.isDeduplicated
              ? `${res.message} Identical content deduplicated (0 extra bytes used).`
              : res.message
          );
          onUsageChange(res.usage);
          fetchVault();
        }}
      />

      <VersionHistoryModal
        file={versionFile}
        onClose={() => setVersionFile(null)}
        onRestored={(u) => {
          onUsageChange(u);
          fetchVault();
        }}
      />

      <ShareModal
        file={shareFile}
        onClose={() => setShareFile(null)}
        onShared={fetchVault}
      />

      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={handleDownload}
      />

      <DeleteConfirmDialog
        file={deleteFile}
        deleting={deleting}
        onCancel={() => setDeleteFile(null)}
        onConfirm={handleConfirmDelete}
      />
    </Layout>
  );
}
