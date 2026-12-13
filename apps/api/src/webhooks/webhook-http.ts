import { Injectable } from '@nestjs/common';
import { fetchHttp, type HttpRequest, type HttpResponse } from '../common/http-client.js';

/** Outbound HTTP to merchant webhook endpoints. A seam so tests never make network calls. */
export abstract class WebhookHttp {
  abstract request(req: HttpRequest): Promise<HttpResponse>;
}

@Injectable()
export class FetchWebhookHttp extends WebhookHttp {
  request(req: HttpRequest) {
    return fetchHttp(req);
  }
}
