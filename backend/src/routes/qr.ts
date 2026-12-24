import { Router } from 'express';
import { QUICK_MESSAGES } from '../config/quick-messages.js';
import { HttpError } from '../lib/http-error.js';
import { logger } from '../lib/logger.js';
import { parseSlugParam } from '../lib/params.js';
import { serializeQr } from '../lib/presenters.js';
import { isSubscriptionActive } from '../lib/subscription.js';
import { authRequired, getAuthUserId } from '../middleware/auth.js';
import { uploadPhoto } from '../middleware/upload.js';
import {
  createMessageLog,
  deleteMessageLog,
  isSenderBlocked,
} from '../repositories/messages.repository.js';
import { activateNewQr, findQrBySlug } from '../repositories/qr.repository.js';
import { messageFieldsSchema } from '../schemas/qr.schema.js';
import { formatValidationIssues } from '../schemas/validation.js';
import { verifyCaptchaToken } from '../services/captcha.service.js';
import { deliverMessage } from '../services/delivery.service.js';
import { checkMessageRateLimits } from '../services/rate-limit.service.js';

export const qrRouter: Router = Router();

/**
 * T2.1–T2.4: статус QR-кода при сканировании.
 * NEW → 200 { status: 'NEW' }, BLOCKED → 403, ACTIVE → метаданные визитки.
 */
qrRouter.get('/qr/:slug', async (req, res) => {
  const slug = parseSlugParam(req.params.slug);
  const qr = await findQrBySlug(slug);

  if (!qr) {
    throw new HttpError(404, 'QR_NOT_FOUND', 'QR-код не найден');
  }

  if (qr.status === 'NEW') {
    res.json({ status: 'NEW' });
    return;
  }

  if (qr.status === 'BLOCKED') {
    throw new HttpError(403, 'QR_BLOCKED', 'QR-код заблокирован владельцем');
  }

  res.json({
    status: 'ACTIVE',
    slug: qr.slug,
    can_attach_photo: isSubscriptionActive(qr.subscriptionUntil) && qr.photoEnabled,
    quick_messages: QUICK_MESSAGES,
  });
});

/**
 * T3.2–T3.3: активация QR-кода владельцем (требует JWT).
 * Атомарный переход NEW → ACTIVE; повторная активация своего QR идемпотентна.
 */
qrRouter.post('/qr/:slug/activate', authRequired, async (req, res) => {
  const userId = getAuthUserId(res);
  const slug = parseSlugParam(req.params.slug);

  const activated = await activateNewQr(slug, userId);
  if (activated) {
    res.json(serializeQr(activated));
    return;
  }

  // QR не в статусе NEW: выясняем причину (или его нет).
  const existing = await findQrBySlug(slug);
  if (!existing) {
    throw new HttpError(404, 'QR_NOT_FOUND', 'QR-код не найден');
  }
  if (existing.status === 'BLOCKED') {
    throw new HttpError(403, 'QR_BLOCKED', 'QR-код заблокирован владельцем');
  }
  if (existing.status === 'ACTIVE') {
    if (existing.userId === userId) {
      res.json(serializeQr(existing));
      return;
    }
    throw new HttpError(409, 'QR_ALREADY_ACTIVATED', 'QR-код уже активирован другим пользователем');
  }

  // Статус NEW после неуспешного UPDATE возможен только при гонке/откате — просим повторить.
  throw new HttpError(
    409,
    'QR_ALREADY_ACTIVATED',
    'Не удалось активировать QR-код, попробуйте ещё раз',
  );
});

/**
 * T2.6–T2.8: отправка сообщения (и опционально фото) владельцу.
 * T6.1–T6.4: SmartCaptcha → rate limit (IP/мин, slug/час) → бан-лист → гейт фото.
 */
qrRouter.post('/qr/:slug/message', uploadPhoto, async (req, res) => {
  const slug = parseSlugParam(req.params.slug);

  const fields = messageFieldsSchema.safeParse({
    text: req.body?.text,
    captcha_token: req.body?.captcha_token,
    fingerprint: req.body?.fingerprint,
  });
  if (!fields.success) {
    const issueFields = fields.error.issues.map((issue) => issue.path[0]);
    // Отсутствующий/пустой captcha_token — это именно провал капчи (T6.1),
    // а не общая ошибка валидации, если остальные поля корректны.
    if (
      issueFields.includes('captcha_token') &&
      issueFields.every((field) => field === 'captcha_token')
    ) {
      throw new HttpError(400, 'CAPTCHA_FAILED', 'Не пройдена проверка капчи');
    }
    throw new HttpError(400, 'VALIDATION_ERROR', formatValidationIssues(fields.error));
  }

  const senderIp = req.ip ?? '0.0.0.0';

  // 1. Yandex SmartCaptcha.
  const captchaOk = await verifyCaptchaToken(fields.data.captcha_token, senderIp);
  if (!captchaOk) {
    throw new HttpError(400, 'CAPTCHA_FAILED', 'Не пройдена проверка капчи');
  }

  // 2. Rate limit: 3/мин с IP и 5/час на slug (Redis).
  await checkMessageRateLimits(senderIp, slug);

  // 3–4. QR-код и проверка заблокированного отправителя.
  const qr = await findQrBySlug(slug);
  if (!qr) {
    throw new HttpError(404, 'QR_NOT_FOUND', 'QR-код не найден');
  }
  if (qr.status === 'BLOCKED') {
    throw new HttpError(403, 'QR_BLOCKED', 'QR-код заблокирован владельцем');
  }
  if (qr.status !== 'ACTIVE') {
    throw new HttpError(409, 'QR_NOT_ACTIVE', 'QR-код ещё не активирован владельцем');
  }

  const fingerprint = fields.data.fingerprint ?? null;

  // T4.7 + T6.4: владелец мог заблокировать отправителя inline-кнопкой в мессенджере.
  if (await isSenderBlocked(qr.id, senderIp, fingerprint)) {
    throw new HttpError(403, 'SENDER_BLOCKED', 'Вы заблокированы владельцем этого QR-кода');
  }

  const photo = req.file;
  if (photo && !isSubscriptionActive(qr.subscriptionUntil)) {
    throw new HttpError(
      403,
      'SUBSCRIPTION_REQUIRED',
      'Прикрепление фото доступно только при активной подписке владельца',
    );
  }
  if (photo && !qr.photoEnabled) {
    throw new HttpError(403, 'PHOTO_DISABLED', 'Владелец отключил приём фото для этой таблички');
  }

  const messageLog = await createMessageLog({
    qrCodeId: qr.id,
    senderIp,
    senderFingerprint: fingerprint,
    hasPhoto: Boolean(photo),
  });

  let result;
  try {
    result = await deliverMessage({
      qrCodeId: qr.id,
      text: fields.data.text,
      fingerprint: fields.data.fingerprint,
      senderIp,
      messageLogId: messageLog.id,
      photo: photo
        ? {
            buffer: photo.buffer,
            mimetype: photo.mimetype,
            size: photo.size,
            originalName: photo.originalname,
          }
        : undefined,
    });
  } catch (err) {
    // Если доставка не удалась, не оставляем фиктивную запись в истории сообщений.
    await deleteMessageLog(messageLog.id).catch((cleanupErr: unknown) => {
      logger.warn(
        { err: cleanupErr, messageLogId: messageLog.id },
        'Не удалось удалить запись messages_log после ошибки доставки',
      );
    });
    throw err;
  }

  res.json({ success: true, delivered_to: result.deliveredTo });
});
