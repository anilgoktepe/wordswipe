/**
 * backend/sentenceAwardsRoute.ts
 *
 * POST /api/sentence-analysis/awards  { attemptIds: string[] }  →  { awards }
 *
 * Recovery for a lost response (Sprint 8.5, A3).  The award of a verified
 * Sentence Builder evaluation is recorded before the response is sent; if the
 * connection drops after that, the app still holds the attempt id and asks
 * here on its next launch.  It applies each award id once, so asking again —
 * or receiving an award it already applied — pays nothing twice.
 *
 * Same session check as the analysis (steps 1–6 of the paid gate), no quota,
 * no paid call.  Only the caller's own awards are returned: the subscription
 * from the session token and the device it was issued to.
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { accountSubject, authorizePaidSession, subjectRef } from './paidAi/paidAiGate';
import { log } from './logger';
import { getRequestId } from './middleware/requestId';
import { sentenceAwardsLimiter } from './middleware/rateLimiter';
import type { PaidAiRuntime } from './paidAi/runtime';

const MAX_ATTEMPT_IDS = 20;

const BodySchema = z.object({
  attemptIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)).min(1).max(MAX_ATTEMPT_IDS),
});

export function createSentenceAwardsRouter(paidAi: PaidAiRuntime): Router {
  const router = Router();
  router.post('/', sentenceAwardsLimiter, (req: Request, res: Response) => _recover(req, res, paidAi));
  return router;
}

function _recover(req: Request, res: Response, paidAi: PaidAiRuntime): void {
  const reqId = getRequestId(res);
  const parsed = BodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request' });
    return;
  }

  const session = authorizePaidSession(paidAi.gate, { authorization: req.headers.authorization });
  if (session.kind === 'denied') {
    log.info('award_recovery_refused', reqId, { code: String(session.body.code), status: session.status });
    for (const [h, v] of Object.entries(session.headers)) res.setHeader(h, v);
    res.status(session.status).json(session.body);
    return;
  }

  try {
    const awards = paidAi.gate.store!.findSentenceAwards(
      accountSubject(session.claims.sub, session.environment), session.claims.dev, [...new Set(parsed.data.attemptIds)]);
    log.info('award_recovery', reqId, { subject: subjectRef(session.claims.sub), asked: parsed.data.attemptIds.length, found: awards.length });
    res.json({ awards });
  } catch {
    log.error('paid_ai_store_unavailable', reqId, { stage: 'award_recovery' });
    res.status(503).json({ error: 'Premium analysis is temporarily unavailable.', code: 'store_unavailable' });
  }
}
