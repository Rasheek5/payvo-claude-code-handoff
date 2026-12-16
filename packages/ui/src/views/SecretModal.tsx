'use client';
import { useState, type ReactNode } from 'react';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { Modal, ModalBody } from '../components/Modal';

/**
 * Shows a new secret once. It lives only in this component's props: closing the dialog
 * discards it, and the API never returns it again.
 */
export function SecretModal({
  title,
  subtitle,
  secret,
  note,
  onClose,
}: {
  title: string;
  subtitle: string;
  secret: string;
  note?: ReactNode;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(secret);
    setCopied(true);
  }

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      dismissible={false}
      footer={<Button onClick={onClose}>{copied ? 'Done' : "I've saved the secret"}</Button>}
    >
      <ModalBody>
        <Alert tone="warn">Copy this secret now. For your security it won't be shown again.</Alert>
        <div className="secret-box">
          <code data-testid="revealed-secret">{secret}</code>
          <Button size="sm" variant="default" onClick={() => void copy()}>
            {copied ? 'Copied ✓' : 'Copy'}
          </Button>
        </div>
        {note && <div className="modal-note">{note}</div>}
      </ModalBody>
    </Modal>
  );
}
