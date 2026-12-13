'use client';
import { useState } from 'react';
import {
  KYC_DOCUMENTS,
  KYC_MAX_FILE_BYTES,
  KYC_MAX_FILES_PER_DOCUMENT,
  type KycDocumentType,
  type KycFileView,
} from '@payvo/schemas';
import type { ApiResult } from '@payvo/ui/auth';
import { InfoBox } from '../labels';
import { formatFileSize, type Errors } from '../model';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
const GROUPS = [...new Set(KYC_DOCUMENTS.map((d) => d.group))];
const REQUIRED = KYC_DOCUMENTS.filter((d) => d.required);

interface Uploading {
  key: string;
  type: KycDocumentType;
  name: string;
  size: number;
}

interface Props {
  files: KycFileView[];
  errors: Errors;
  upload: (type: KycDocumentType, file: File) => Promise<ApiResult<KycFileView>>;
  remove: (file: KycFileView) => Promise<void>;
  toast: (m: string) => void;
}

export function DocumentsStep({ files, errors, upload, remove, toast }: Props) {
  const [uploading, setUploading] = useState<Uploading[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);

  async function add(type: KycDocumentType, picked: File[]) {
    const room = KYC_MAX_FILES_PER_DOCUMENT - files.filter((f) => f.documentType === type).length;
    if (picked.length > room) toast(`At most ${KYC_MAX_FILES_PER_DOCUMENT} files per document`);
    for (const file of picked.slice(0, Math.max(0, room))) {
      if (file.size > KYC_MAX_FILE_BYTES) {
        toast(`${file.name} exceeds 10 MB limit — skipped`);
        continue;
      }
      const row = { key: crypto.randomUUID(), type, name: file.name, size: file.size };
      setUploading((u) => [...u, row]);
      const res = await upload(type, file);
      setUploading((u) => u.filter((x) => x.key !== row.key));
      if (!res.ok) toast(`${file.name}: ${res.error.message}`);
    }
  }

  async function drop(file: KycFileView) {
    setRemoving(file.id);
    await remove(file);
    setRemoving(null);
  }

  const total = files.length;
  const missing = REQUIRED.filter((d) => !files.some((f) => f.documentType === d.type)).length;

  return (
    <>
      <InfoBox tone="amber" icon="⚠">
        Files must be <strong>PDF, JPG or PNG · max 10 MB each</strong>. Documents must be in
        English or officially translated. Blurry or cropped scans will be rejected. Our compliance
        team reviews within 1–2 business days.
      </InfoBox>

      {GROUPS.map((group) => (
        <section className="section" key={group}>
          <h2 className="section-title">{group}</h2>
          <div className="kyc-doc-list">
            {KYC_DOCUMENTS.filter((d) => d.group === group).map((doc) => {
              const mine = files.filter((f) => f.documentType === doc.type);
              const pending = uploading.filter((u) => u.type === doc.type);
              const count = mine.length;
              const cls = [
                'kyc-item',
                !doc.required && 'kyc-optional',
                count > 0 && 'has-files',
                errors[doc.type] && 'missing',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <div className={cls} key={doc.type} data-doc={doc.type}>
                  <div className="kyc-item-head">
                    <div className="kyc-item-icon" aria-hidden>
                      {doc.icon}
                    </div>
                    <div className="kyc-item-info">
                      <div className="kyc-item-name">
                        {doc.name} {doc.required && <span className="req">*</span>}
                      </div>
                      <div className="kyc-item-note">{doc.note}</div>
                    </div>
                    <div className="kyc-item-right">
                      {count > 0 ? (
                        <span className="badge b-green">
                          {count} file{count > 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className={`badge ${doc.required ? 'b-amber' : 'b-green'}`}>
                          {doc.required ? 'Required' : 'Optional'}
                        </span>
                      )}
                    </div>
                  </div>

                  {(count > 0 || pending.length > 0) && (
                    <ul className="kyc-files-list">
                      {mine.map((f) => (
                        <FileRow
                          key={f.id}
                          name={f.fileName}
                          size={f.size}
                          status="Uploaded"
                          onRemove={() => drop(f)}
                          removing={removing === f.id}
                        />
                      ))}
                      {pending.map((u) => (
                        <FileRow key={u.key} name={u.name} size={u.size} status="Uploading…" />
                      ))}
                    </ul>
                  )}

                  <label className="kyc-upload-btn">
                    <span className="kyc-btn-icon" aria-hidden>
                      +
                    </span>
                    <span>Add file</span>
                    <input
                      type="file"
                      multiple
                      accept={ACCEPT}
                      aria-label={`Add file: ${doc.name}`}
                      onChange={(e) => {
                        const picked = Array.from(e.target.files ?? []);
                        e.target.value = '';
                        void add(doc.type, picked);
                      }}
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {total > 0 && (
        <div className={`kyc-summary ${missing === 0 ? 'done' : 'partial'}`} role="status">
          <span aria-hidden>{missing === 0 ? '✓' : '⚠'}</span>
          <span>
            {missing === 0
              ? 'All required documents uploaded'
              : `${missing} required document${missing > 1 ? 's' : ''} still missing`}
          </span>
          <span className="kyc-summary-total">
            {total} file{total !== 1 ? 's' : ''} uploaded
          </span>
        </div>
      )}
    </>
  );
}

function FileRow({
  name,
  size,
  status,
  onRemove,
  removing,
}: {
  name: string;
  size: number;
  status: string;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const pdf = ext === 'pdf';
  return (
    <li className="kyc-file-row">
      <div className={`kyc-file-icon ${pdf ? 'pdf' : 'img'}`} aria-hidden>
        {pdf ? 'PDF' : ext.toUpperCase().slice(0, 4)}
      </div>
      <div className="kyc-file-meta">
        <div className="kyc-file-name" title={name}>
          {name}
        </div>
        <div className="kyc-file-size">{formatFileSize(size)}</div>
      </div>
      <div className={`kyc-file-status${onRemove ? '' : ' uploading'}`}>{status}</div>
      <button
        type="button"
        className="kyc-file-remove"
        title="Remove"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
        disabled={!onRemove || removing}
      >
        ✕
      </button>
    </li>
  );
}
