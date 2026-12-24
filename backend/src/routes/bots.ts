import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { authRequired, getAuthUserId } from '../middleware/auth.js';
import { linkTokenSchema } from '../schemas/bot.schema.js';
import { formatValidationIssues } from '../schemas/validation.js';
import { issueLinkToken } from '../services/bot-link.service.js';

export const botsRouter: Router = Router();

/** T4.1: генерация одноразового токена привязки мессенджера (deep link). */
botsRouter.post('/bots/link-token', authRequired, async (req, res) => {
  const parsed = linkTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(parsed.error));
  }

  const result = await issueLinkToken(getAuthUserId(res), parsed.data.platform);
  res.json(result);
});
