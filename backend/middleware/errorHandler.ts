/**
 * backend/middleware/errorHandler.ts
 *
 * Last-resort Express error handler.
 *
 *   • Body-parser rejections keep their own status:
 *       413 entity.too.large   — body over the express.json limit
 *       400 entity.parse.failed — malformed JSON
 *       other 4xx               — e.g. 415 unsupported charset
 *     These are client errors, not server faults; they used to surface as 500.
 *     Their messages can quote the request body, so only the type is logged.
 *   • Everything else is a genuine bug → 500 with a generic body.  The message
 *     is logged (redacted, truncated) for debugging; nothing internal reaches
 *     the client.
 */

import type { Request, Response, NextFunction } from 'express';
import { log, safeErrorSummary }                from '../logger';
import { getRequestId }                         from './requestId';

const CLIENT_ERROR_BODIES: Record<number, { error: string; message: string }> = {
  400: { error: 'Invalid request',   message: 'Request body must be valid JSON.' },
  413: { error: 'Payload too large', message: 'Request body is too large.' },
};

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const reqId  = getRequestId(res);
  const status = (err as { status?: unknown })?.status;

  if (typeof status === 'number' && status >= 400 && status < 500) {
    log.warn('request_rejected', reqId, {
      status,
      type: String((err as { type?: unknown }).type ?? 'unknown').slice(0, 40),
    });
    if (!res.headersSent) {
      res.status(status).json(CLIENT_ERROR_BODIES[status] ?? { error: 'Invalid request' });
    }
    return;
  }

  log.error('unhandled_server_error', reqId, {
    message: safeErrorSummary(err).message.slice(0, 200),
  });
  // Never expose internal error detail to the client.
  if (!res.headersSent) {
    res.status(500).json({ error: 'Internal server error' });
  }
}
