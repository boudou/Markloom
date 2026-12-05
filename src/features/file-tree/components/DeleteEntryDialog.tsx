import { useState } from 'react';
import { Modal, ModalFooter, Button } from '@/components/ui';
import { dirname } from '@/lib/documentPath';
import { documentName, type EntryKind } from '../api/fileSystem';

/** An entry of the open folder the user asked to delete */
export interface DeleteRequest {
  path: string;
  kind: EntryKind;
}

interface DeleteEntryDialogProps {
  request: DeleteRequest;
  onClose: () => void;
  /** Deletes the entry and tells the user how it went; never rejects */
  onConfirm: (request: DeleteRequest) => Promise<void>;
}

/** "Delete “notes.md”?": deleting from the open folder is for good, so it asks first. Cancel has the focus. */
export function DeleteEntryDialog({ request, onClose, onConfirm }: DeleteEntryDialogProps) {
  const [busy, setBusy] = useState(false);
  const name = documentName(request.path);
  const parent = documentName(dirname(request.path));
  const isFolder = request.kind === 'folder';

  const confirm = async () => {
    setBusy(true);
    await onConfirm(request);
    onClose();
  };

  return (
    <Modal
      open
      // While deleting, the dialog stays until the result is known
      onOpenChange={(open) => !open && !busy && onClose()}
      title={isFolder ? `Delete the folder “${name}”?` : `Delete “${name}”?`}
      description={
        isFolder
          ? `It is removed from ${parent} for good, with everything in it, including files the file tree doesn't show. This can't be undone.`
          : `It is removed from ${parent} for good. This can't be undone.`
      }
      size="sm"
    >
      <ModalFooter>
        <Button variant="secondary" data-autofocus onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onClick={() => void confirm()} disabled={busy}>
          {busy ? 'Deleting…' : 'Delete'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
