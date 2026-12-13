'use client';
import { useState } from 'react';
import type { ApiKeyCreated } from '@payvo/schemas';
import { Alert, Button, Modal, ModalBody } from '@payvo/ui';

/**
 * Shows a new secret once. It lives only in this component's props: closing the dialog
 * discards it, and the API never returns it again.
 */
export function SecretModal({ created, rotated, onClose }: { created: ApiKeyCreated; rotated: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(created.secret);
    setCopied(true);
  }

  return (
    <Modal
      title={rotated ? 'Key rotated' : 'API key created'}
      subtitle={created.key.label}
      onClose={onClose}
      dismissible={false}
      footer={<Button onClick={onClose}>{copied ? 'Done' : "I've saved the key"}</Button>}
    >
      <ModalBody>
        <Alert tone="warn">Copy this secret now. For your security it won't be shown again.</Alert>
        <div className="secret-box">
          <code data-testid="api-key-secret">{created.secret}</code>
          <Button size="sm" variant="default" onClick={() => void copy()}>
            {copied ? 'Copied ✓' : 'Copy'}
          </Button>
        </div>
        {rotated && <div className="modal-note">The previous key has been revoked.</div>}
      </ModalBody>
    </Modal>
  );
}
