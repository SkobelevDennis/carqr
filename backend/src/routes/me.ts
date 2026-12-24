import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { parseSlugParam } from '../lib/params.js';
import { serializeBinding, serializeMessage, serializeQr } from '../lib/presenters.js';
import { authRequired, getAuthUserId } from '../middleware/auth.js';
import { listBindingsByUser } from '../repositories/messenger-binding.repository.js';
import { blockMessageSender, listMessagesByQrId } from '../repositories/messages.repository.js';
import {
  findOwnedQrBySlug,
  listQrByUser,
  updateOwnedQr,
  type UpdateQrPatch,
} from '../repositories/qr.repository.js';
import { listMessagesQuerySchema, messageIdSchema, patchQrSchema } from '../schemas/me.schema.js';
import { formatValidationIssues } from '../schemas/validation.js';

export const meRouter: Router = Router();

/** T3.4: QR-коды текущего пользователя. */
meRouter.get('/me/qr', authRequired, async (_req, res) => {
  const userId = getAuthUserId(res);
  const items = await listQrByUser(userId);
  res.json({ items: items.map(serializeQr) });
});

/** T8.4: привязанные мессенджеры текущего пользователя (статус в ЛК). */
meRouter.get('/me/bindings', authRequired, async (_req, res) => {
  const userId = getAuthUserId(res);
  const items = await listBindingsByUser(userId);
  res.json({ items: items.map(serializeBinding) });
});

/** T8.5: блокировка отправителя из истории уведомлений в ЛК. */
meRouter.post('/me/qr/:slug/messages/:id/block', authRequired, async (req, res) => {
  const userId = getAuthUserId(res);
  const slug = parseSlugParam(req.params.slug);

  const parsedId = messageIdSchema.safeParse(req.params.id);
  if (!parsedId.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(parsedId.error, 'id'));
  }

  const qr = await findOwnedQrBySlug(slug, userId);
  if (!qr) {
    throw new HttpError(404, 'QR_NOT_FOUND', 'QR-код не найден');
  }

  const updated = await blockMessageSender(parsedId.data, qr.id, userId);
  if (!updated) {
    throw new HttpError(404, 'MESSAGE_NOT_FOUND', 'Сообщение не найдено');
  }

  res.json(serializeMessage(updated));
});

/** T3.5: история уведомлений по своему QR-коду с пагинацией. */
meRouter.get('/me/qr/:slug/messages', authRequired, async (req, res) => {
  const userId = getAuthUserId(res);
  const slug = parseSlugParam(req.params.slug);

  const query = listMessagesQuerySchema.safeParse(req.query);
  if (!query.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(query.error, 'query'));
  }

  const qr = await findOwnedQrBySlug(slug, userId);
  if (!qr) {
    throw new HttpError(404, 'QR_NOT_FOUND', 'QR-код не найден');
  }

  const { limit, offset } = query.data;
  const { items, total } = await listMessagesByQrId(qr.id, limit, offset);
  res.json({
    items: items.map(serializeMessage),
    limit,
    offset,
    total,
  });
});

/** T3.6: переключение приёма фото и блокировки QR владельцем. */
meRouter.patch('/me/qr/:slug', authRequired, async (req, res) => {
  const userId = getAuthUserId(res);
  const slug = parseSlugParam(req.params.slug);

  const parsed = patchQrSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(parsed.error));
  }

  const patch: UpdateQrPatch = {};
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.photo_enabled !== undefined) patch.photoEnabled = parsed.data.photo_enabled;

  const updated = await updateOwnedQr(slug, userId, patch);
  if (!updated) {
    throw new HttpError(404, 'QR_NOT_FOUND', 'QR-код не найден');
  }

  res.json(serializeQr(updated));
});
