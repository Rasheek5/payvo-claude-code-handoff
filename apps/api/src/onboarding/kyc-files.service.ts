import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { KycFile } from '@payvo/db';
import { KYC_CONTENT_TYPES, KYC_MAX_FILE_BYTES, KYC_MAX_FILES_PER_DOCUMENT, type KycContentType, type KycDocumentType } from '@payvo/schemas';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { FileStorage } from '../storage/file-storage.js';

/** File signatures: the declared type must match the bytes (no HTML or scripts posing as a PDF). */
const MAGIC: Record<KycContentType, number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

export const kycFileContext = (id: string) => `KycFile:${id}`;

export const isKycContentType = (t: string): t is KycContentType => (KYC_CONTENT_TYPES as readonly string[]).includes(t);

/**
 * KYC file bytes: validated, encrypted with SecretBox (bound to the file id), then stored. The
 * storage provider only ever holds ciphertext; reads decrypt and verify the authentication tag.
 */
@Injectable()
export class KycFilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorage,
    private readonly box: SecretBox,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  active(merchantId: string): Promise<KycFile[]> {
    return this.prisma.kycFile.findMany({ where: { merchantId, deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }

  async store(input: { merchantId: string; documentType: KycDocumentType; fileName: string; contentType: string; bytes: Buffer; uploadedBy: string }): Promise<KycFile> {
    const { merchantId, documentType, bytes } = input;
    if (!isKycContentType(input.contentType)) throw apiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a PDF, JPG or PNG file');
    if (bytes.length === 0) throw apiError(400, 'VALIDATION_FAILED', 'The file is empty');
    if (bytes.length > KYC_MAX_FILE_BYTES) throw apiError(413, 'FILE_TOO_LARGE', 'Files must be 10 MB or smaller');
    const magic = MAGIC[input.contentType];
    if (!magic.every((b, i) => bytes[i] === b)) throw apiError(400, 'VALIDATION_FAILED', "The file's contents don't match its type. Upload a real PDF, JPG or PNG.");
    const count = await this.prisma.kycFile.count({ where: { merchantId, documentType, deletedAt: null } });
    if (count >= KYC_MAX_FILES_PER_DOCUMENT) throw apiError(422, 'VALIDATION_FAILED', `At most ${KYC_MAX_FILES_PER_DOCUMENT} files per document`);

    const id = `kyc_${randomBytes(15).toString('base64url')}`;
    const storageKey = `kyc/${merchantId}/${id}`;
    await this.storage.put(storageKey, this.box.sealBytes(bytes, kycFileContext(id)));
    try {
      return await this.prisma.kycFile.create({
        data: {
          id,
          merchantId,
          documentType,
          fileName: input.fileName,
          contentType: input.contentType,
          size: bytes.length,
          sha256: this.crypto.sha256Bytes(bytes),
          storageKey,
          uploadedBy: input.uploadedBy,
          createdAt: this.clock.now(),
        },
      });
    } catch (e) {
      await this.storage.delete(storageKey).catch(() => undefined);
      throw e;
    }
  }

  /** Marks the file removed and deletes its bytes. */
  async remove(merchantId: string, id: string): Promise<KycFile> {
    const file = await this.prisma.kycFile.findFirst({ where: { id, merchantId, deletedAt: null } });
    if (!file) throw notFound('File');
    await this.prisma.kycFile.update({ where: { id }, data: { deletedAt: this.clock.now() } });
    await this.storage.delete(file.storageKey);
    return file;
  }

  async read(merchantId: string, id: string): Promise<{ file: KycFile; bytes: Buffer }> {
    const file = await this.prisma.kycFile.findFirst({ where: { id, merchantId, deletedAt: null } });
    if (!file) throw notFound('File');
    const sealed = await this.storage.get(file.storageKey);
    if (!sealed) throw notFound('File');
    return { file, bytes: this.box.openBytes(sealed, kycFileContext(id)) };
  }
}
