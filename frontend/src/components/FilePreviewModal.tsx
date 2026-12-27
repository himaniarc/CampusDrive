import { useEffect, useState } from 'react';
import { AlertCircle, Download, ExternalLink } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { FileRecord } from '../types';
import { Modal } from './Modal';

interface FilePreviewModalProps {
  file: FileRecord | null;
  onClose: () => void;
  onDownload: (file: FileRecord) => void;
}

export function FilePreviewModal({
  file,
  onClose,
  onDownload,
}: FilePreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreviewUrl(null);

    apiFetch<{ preview_url: string }>(`/api/files/${file.id}/preview`)
      .then((res) => {
        if (!cancelled) setPreviewUrl(res.preview_url);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : 'Preview unavailable.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file]);

  const isPdf = file?.mime_type === 'application/pdf';

  return (
    <Modal
      open={Boolean(file)}
      onClose={onClose}
      title={file ? `Preview — ${file.name}` : 'Preview'}
      description="Served through a short-lived signed URL (60-second expiry). Private storage stays locked."
      maxWidth="4xl"
    >
      {loading && (
        <div className="flex h-[55vh] items-center justify-center rounded-xl bg-slate-50">
          <div className="text-center">
            <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
            <p className="mt-3 text-xs text-slate-500">Loading secure preview...</p>
          </div>
        </div>
      )}

      {error && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50/70 py-14 text-center">
          <AlertCircle className="h-8 w-8 text-red-500" />
          <p className="mt-2 text-sm font-medium text-red-900">{error}</p>
        </div>
      )}

      {previewUrl && !loading && (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            {isPdf ? (
              <iframe
                src={previewUrl}
                title={file?.name || 'PDF Preview'}
                className="h-[62vh] w-full bg-white"
              />
            ) : (
              <div className="flex max-h-[62vh] items-center justify-center overflow-auto bg-slate-900/5 p-4">
                <img
                  src={previewUrl}
                  alt={file?.name || 'Image preview'}
                  className="max-h-[58vh] w-auto rounded-lg object-contain shadow-sm"
                />
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in New Tab
            </a>
            {file && (
              <button
                type="button"
                className="btn-primary text-xs"
                onClick={() => onDownload(file)}
              >
                <Download className="h-3.5 w-3.5" />
                Download File
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
