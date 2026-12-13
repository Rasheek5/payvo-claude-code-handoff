import type {
  KycDocumentType,
  KycFileView,
  OnboardingView,
  SavedStep,
  WebsiteVerification,
} from '@payvo/schemas';
import { api, type ApiResult } from '@payvo/ui/auth';

/** Browser calls for /merchant/onboarding (through the app's same-origin /api proxy). */
export const onboardingApi = {
  saveStep: (step: SavedStep, data: object) =>
    api<OnboardingView>('PUT', `/merchant/onboarding/steps/${step}`, { data }),
  removeFile: (id: string) =>
    api<void>('DELETE', `/merchant/onboarding/files/${encodeURIComponent(id)}`),
  checkWebsite: (url: string) =>
    api<WebsiteVerification>('POST', '/merchant/onboarding/website-check', { url }),
  view: () => api<OnboardingView>('GET', '/merchant/onboarding'),
  submit: () => api<OnboardingView>('POST', '/merchant/onboarding/submit', { declaration: true }),

  /** Sends the file's bytes as the request body; the API checks type and content. */
  async upload(type: KycDocumentType, file: File): Promise<ApiResult<KycFileView>> {
    let res: Response;
    try {
      res = await fetch(
        `/api/merchant/onboarding/documents/${type}/files?name=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': file.type || 'application/octet-stream' },
          body: file,
        },
      );
    } catch {
      return {
        ok: false,
        status: 0,
        error: { code: 'NETWORK', message: 'Upload failed. Check your connection and try again.' },
      };
    }
    const json = (await res.json().catch(() => undefined)) as
      (KycFileView & { code?: string; message?: string }) | undefined;
    if (res.ok && json) return { ok: true, status: res.status, data: json };
    return {
      ok: false,
      status: res.status,
      error: json?.code
        ? { code: json.code, message: json.message ?? 'Upload failed' }
        : {
            code: 'UNKNOWN',
            message:
              res.status === 413
                ? 'Files must be 10 MB or smaller'
                : 'Upload failed. Please try again.',
          },
    };
  },
};
