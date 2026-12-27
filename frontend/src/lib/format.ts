export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)} MB`;
}

export function formatBytesMB(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  if (Number.isInteger(mb)) return `${mb} MB`;
  return `${Number(mb.toFixed(2))} MB`;
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const absSec = Math.floor(Math.abs(diffMs) / 1000);
  if (absSec < 45) return 'just now';
  const min = Math.floor(absSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return formatDateTime(iso);
}

export function formatCountdown(expiresIso: string, nowMs: number): string {
  const remainingMs = new Date(expiresIso).getTime() - nowMs;
  if (remainingMs <= 0) return 'Expired';
  const totalSec = Math.floor(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function getFileTypeLabel(extension: string): 'PDF' | 'PNG' | 'JPG' | 'DOCX' | 'FILE' {
  const ext = extension.toLowerCase();
  if (ext === '.pdf') return 'PDF';
  if (ext === '.png') return 'PNG';
  if (ext === '.jpg' || ext === '.jpeg') return 'JPG';
  if (ext === '.docx') return 'DOCX';
  return 'FILE';
}

export function getFileTypeBadgeClasses(extension: string): string {
  switch (getFileTypeLabel(extension)) {
    case 'PDF':
      return 'bg-red-50 text-red-700 ring-red-200/70';
    case 'PNG':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200/70';
    case 'JPG':
      return 'bg-amber-50 text-amber-700 ring-amber-200/70';
    case 'DOCX':
      return 'bg-blue-50 text-blue-700 ring-blue-200/70';
    default:
      return 'bg-slate-100 text-slate-700 ring-slate-200';
  }
}

export function getInitials(name: string): string {
  const parts = (name || 'U').trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}
