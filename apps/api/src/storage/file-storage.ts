/**
 * Object storage seam for KYC files. Callers encrypt before `put` (SecretBox), so a provider
 * only ever holds ciphertext. Keys are opaque ids chosen by Payvo, never user file names.
 */
export abstract class FileStorage {
  abstract put(key: string, body: Buffer): Promise<void>;
  /** Null when the object does not exist. */
  abstract get(key: string): Promise<Buffer | null>;
  abstract delete(key: string): Promise<void>;
}
