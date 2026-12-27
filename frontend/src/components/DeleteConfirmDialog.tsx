import { Trash2 } from 'lucide-react';
import { formatBytes } from '../lib/format';
import { FileRecord } from '../types';
import { Modal } from './Modal';

interface DeleteConfirmDialogProps {
  file: FileRecord | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmDialog({
  file,
  deleting,
  onCancel,
  onConfirm,
}: DeleteConfirmDialogProps) {
  return (
    <Modal
      open={Boolean(file)}
      onClose={deleting ? () => {} : onCancel}
      title="Delete file permanently?"
      maxWidth="md"
    >
      <div className="flex items-start gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
          <Trash2 className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm text-slate-700 leading-relaxed">
            You are about to delete{' '}
            <strong className="font-semibold text-slate-900 break-all">
              {file?.name}
            </strong>{' '}
            ({formatBytes(file?.size_bytes || 0)}, {file?.version_count || 1}{' '}
            version{(file?.version_count || 1) === 1 ? '' : 's'}).
          </p>
          <p className="mt-2 text-xs text-slate-500">
            All retained versions and active share links for this file will be
            deleted immediately, freeing its storage quota right away. This
            action is recorded in the tenant activity log.
          </p>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-end gap-2.5">
        <button
          type="button"
          className="btn-secondary"
          onClick={onCancel}
          disabled={deleting}
        >
          Cancel
        </button>
        <button
          type="button"
          id="confirm-delete-btn"
          className="btn-danger"
          onClick={onConfirm}
          disabled={deleting}
        >
          <Trash2 className="h-4 w-4" />
          {deleting ? 'Deleting...' : 'Delete File'}
        </button>
      </div>
    </Modal>
  );
}
