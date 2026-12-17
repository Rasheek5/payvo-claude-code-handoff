import { logoPath, type LogoContentType } from '@payvo/schemas';

/** File signatures: an upload's bytes must match its declared type. */
export const LOGO_MAGIC: Record<LogoContentType, number[]> = {
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

/** The merchant's logo URL for browsers, or null without one. */
export const logoUrlOf = (m: { id: string; logoUpdatedAt: Date | null }) => (m.logoUpdatedAt ? logoPath(m.id, m.logoUpdatedAt.getTime()) : null);
