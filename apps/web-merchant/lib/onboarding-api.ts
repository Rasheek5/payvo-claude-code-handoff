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
    const res = await api<KycFileView>('POST', `/merchant/onboarding/documents/${type}/files?name=${encodeURIComponent(file.name)}`, file, {
      // Up to 10 MB on a slow connection.
      timeoutMs: 120_000,
    });
    if (!res.ok && res.status === 413) return { ...res, error: { code: 'TOO_LARGE', message: 'Files must be 10 MB or smaller' } };
    return res;
  },
};
