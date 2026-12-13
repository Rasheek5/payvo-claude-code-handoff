import { Injectable } from '@nestjs/common';
import { fetchHttp, type HttpRequest, type HttpResponse } from '../../common/http-client.js';

export type VendorHttpRequest = HttpRequest;
export type VendorHttpResponse = HttpResponse;

/** Outbound HTTP to vendors. A seam so tests never call real vendors. */
export abstract class VendorHttp {
  abstract request(req: VendorHttpRequest): Promise<VendorHttpResponse>;
}

@Injectable()
export class FetchVendorHttp extends VendorHttp {
  request(req: VendorHttpRequest) {
    return fetchHttp(req);
  }
}
