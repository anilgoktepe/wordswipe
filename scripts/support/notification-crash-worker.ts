/**
 * scripts/support/notification-crash-worker.ts
 *
 * The crash half of the L4 scenario in scripts/entitlement-security-test.ts.
 * Serves the real App Store notification route (same env and database as the
 * test server) with one change: the store's upsertEntitlement kills the
 * process (SIGKILL) before it writes — a crash between "notification seen"
 * and "notification applied".  Prints "ready" once listening.
 *
 *   PORT=… PAID_AI_DB_PATH=… tsx scripts/support/notification-crash-worker.ts
 */

import express from 'express';
import { validateEnv } from '../../backend/env';
import { createPaidAiRuntime } from '../../backend/paidAi/runtime';
import { createAppleNotificationsRouter } from '../../backend/apple/notificationsRoute';

const config = validateEnv();
const rt = createPaidAiRuntime(config.paidAi, config.openaiModel);
if (!rt.store) throw new Error(`paid features off: ${rt.unavailableReason}`);
rt.store.upsertEntitlement = () => {
  process.kill(process.pid, 'SIGKILL');
  return false;
};

const app = express();
app.use('/api/apple/notifications', express.json({ limit: '80kb' }));
app.use('/api/apple/notifications', createAppleNotificationsRouter(rt));
app.listen(Number(process.env.PORT), '127.0.0.1', () => process.stdout.write('ready\n'));
