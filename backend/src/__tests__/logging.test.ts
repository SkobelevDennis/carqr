import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { LOG_REDACT_PATHS } from '../lib/logger.js';

describe('Редактирование логов без утечки персональных данных (T6.6)', () => {
  it('маскирует пароли, токены, секреты, captcha, текст, fingerprint, IP и chatId', () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const testLogger = pino(
      {
        level: 'info',
        redact: { paths: LOG_REDACT_PATHS, censor: '[REDACTED]' },
      },
      stream,
    );

    testLogger.info(
      {
        password: 'raw-password',
        secret: 'raw-secret',
        token: 'raw-token',
        captcha_token: 'raw-captcha',
        text: 'секретный текст',
        fingerprint: 'raw-fingerprint',
        senderIp: '203.0.113.77',
        chatId: '555000111',
        req: {
          headers: { authorization: 'Bearer raw-jwt', cookie: 'sid=raw-cookie' },
          body: {
            password: 'raw-password',
            secret: 'raw-secret',
            captcha_token: 'raw-captcha',
            text: 'секретный текст',
            fingerprint: 'raw-fingerprint',
          },
        },
      },
      'Событие',
    );

    const output = lines.join('');
    expect(output).toContain('[REDACTED]');
    for (const sensitive of [
      'raw-password',
      'raw-secret',
      'raw-token',
      'raw-captcha',
      'секретный текст',
      'raw-fingerprint',
      '203.0.113.77',
      '555000111',
      'raw-jwt',
      'raw-cookie',
    ]) {
      expect(output).not.toContain(sensitive);
    }
  });
});
