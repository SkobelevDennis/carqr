import pino from 'pino';
import { env } from '../config/env.js';

/**
 * T6.6: поля, которые нельзя писать в логи в открытом виде
 * (секреты, токены, текст сообщений, отпечатки и идентификаторы чатов).
 */
export const LOG_REDACT_PATHS = [
  'password',
  'password_hash',
  'secret',
  'token',
  'captcha_token',
  'text',
  'fingerprint',
  'senderIp',
  'senderFingerprint',
  'chatId',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-payment-webhook-secret"]',
  'req.headers["x-telegram-bot-api-secret-token"]',
  'req.headers["x-max-bot-api-secret-token"]',
  'req.body.password',
  'req.body.secret',
  'req.body.captcha_token',
  'req.body.text',
  'req.body.fingerprint',
  '*.password',
  '*.password_hash',
  '*.secret',
  '*.token',
  '*.captcha_token',
  '*.text',
  '*.fingerprint',
  '*.senderIp',
  '*.senderFingerprint',
  '*.chatId',
];

/**
 * Единый логгер бэкенда.
 * В development — человекочитаемый вывод через pino-pretty,
 * в production/test — структурированный JSON.
 * Чувствительные поля маскируются через redact (T6.6).
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'carqr-backend' },
  redact: {
    paths: LOG_REDACT_PATHS,
    censor: '[REDACTED]',
  },
  transport:
    env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'HH:MM:ss.l',
            ignore: 'pid,hostname,service',
          },
        }
      : undefined,
});
