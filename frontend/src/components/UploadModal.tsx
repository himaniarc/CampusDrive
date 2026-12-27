import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  History,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { ApiError, uploadFileWithProgress } from '../lib/api';
import { formatBytes } from '../lib/format';
import { FileRecord, TenantUsage } from '../types';
import { Modal } from './Modal';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  existingFilenames: string[];
  onUploaded: (result: {
    usage: TenantUsage;
    message: string;
    isDeduplicated: boolean;
    isNewVersion: boolean;
  }) => void;
}

export function UploadModal({
  open,
  onClose,
  existingFilenames,
  onUploaded,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const existingMatch =
    selectedFile &&
    existingFilenames.some(
      (n) => n.toLowerCase() === selectedFile.name.trim().toLowerCase()
    );

  const reset = () => {
    setSelectedFile(null);
    setProgress(0);
    setErrorMsg(null);
    setUploading(false);
    setDragging(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleClose = () => {
    if (uploading) return;
    reset();
    onClose();
  };

  const pickFile = (file: File | null | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setProgress(0);
    setSelectedFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (uploading) return;
    const dropped = e.dataTransfer.files?.[0];
    pickFile(dropped);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setErrorMsg(null);
    setProgress(5);

    try {
      const res = await uploadFileWithProgress<{
        message: string;
        file: FileRecord;
        usage: TenantUsage;
        is_deduplicated: boolean;
        is_new_version: boolean;
        pruned_versions: number;
      }>(selectedFile, (pct) => setProgress(pct));

      onUploaded({
        usage: res.usage,
        message: res.message,
        isDeduplicated: res.is_deduplicated,
        isNewVersion: res.is_new_version,
      });
      reset();
      onClose();
    } catch (err) {
      setUploading(false);
      setProgress(0);
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Upload failed. Please try again.');
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Upload File to Vault"
      description={`Allowed types: ${SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.join(', ')} · Tenant quota: ${SYSTEM_CONFIG.TENANT_QUOTA_MB} MB · Retains latest ${SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} versions`}
      maxWidth="lg"
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => !uploading && inputRef.current?.click()}
        className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
          dragging
            ? 'border-brand-500 bg-brand-50/60'
            : selectedFile
            ? 'border-brand-300 bg-brand-50/20'
            : 'border-slate-200 bg-slate-50/50 hover:border-brand-300 hover:bg-slate-50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept={SYSTEM_CONFIG.ALLOWED_EXTENSIONS.join(',')}
          onChange={(e) => pickFile(e.target.files?.[0])}
          id="vault-file-input"
        />

        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-brand-600 shadow-sm ring-1 ring-slate-200/80 transition group-hover:scale-105">
          {selectedFile ? (
            <FileUp className="h-6 w-6" />
          ) : (
            <UploadCloud className="h-6 w-6" />
          )}
        </div>

        {selectedFile ? (
          <div className="mt-4">
            <p className="text-sm font-semibold text-slate-900 break-all">
              {selectedFile.name}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {formatBytes(selectedFile.size)} · Click to choose a different file
            </p>
          </div>
        ) : (
          <div className="mt-4">
            <p className="text-sm font-medium text-slate-900">
              Drag and drop your file here, or{' '}
              <span className="text-brand-600 underline decoration-brand-200 underline-offset-2">
                browse
              </span>
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              Supports {SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.join(', ')}. Other
              file types and spoofed extensions are rejected by the server.
            </p>
          </div>
        )}
      </div>

      {existingMatch && !errorMsg && (
        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
          <History className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          <p>
            <strong>A file with this name already exists.</strong> Uploading will
            create a new version instead of overwriting. Only the latest{' '}
            {SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE} versions are retained.
          </p>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs leading-relaxed text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <div>
            <p className="font-semibold text-red-900">Upload Rejected</p>
            <p className="mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {uploading && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              {progress === 100 ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <Sparkles className="h-4 w-4 animate-pulse text-brand-600" />
              )}
              {progress === 100
                ? 'Finalizing in cloud object storage...'
                : 'Uploading directly to Supabase Storage...'}
            </span>
            <span className="font-mono">{progress}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-brand-600 transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      <div className="mt-6 flex items-center justify-end gap-2.5">
        <button
          type="button"
          className="btn-secondary"
          onClick={handleClose}
          disabled={uploading}
        >
          Cancel
        </button>
        <button
          type="button"
          id="confirm-upload-btn"
          className="btn-primary"
          onClick={handleUpload}
          disabled={!selectedFile || uploading}
        >
          <UploadCloud className="h-4 w-4" />
          {uploading ? 'Uploading...' : existingMatch ? 'Upload New Version' : 'Upload File'}
        </button>
      </div>
    </Modal>
  );
}
