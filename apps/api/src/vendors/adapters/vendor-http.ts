import { Injectable } from '@nestjs/common';

export interface VendorHttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface VendorHttpResponse {
  status: number;
  body: string;
}

/** Outbound HTTP to vendors. A seam so tests (and later, request logging) can replace it. */
export abstract class VendorHttp {
  abstract request(req: VendorHttpRequest): Promise<VendorHttpResponse>;
}

@Injectable()
export class FetchVendorHttp extends VendorHttp {
  async request({ method, url, headers, body, timeoutMs = 10_000 }: VendorHttpRequest): Promise<VendorHttpResponse> {
    const res = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    return { status: res.status, body: await res.text() };
  }
}
