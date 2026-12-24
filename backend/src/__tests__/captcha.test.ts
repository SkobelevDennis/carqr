import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { env } from '../config/env.js';
import { verifyCaptchaToken } from '../services/captcha.service.js';

let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('verifyCaptchaToken (T6.1)', () => {
  it('отправляет secret/token/ip на /validate и возвращает true при status=ok', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'ok', message: '' }));

    const result = await verifyCaptchaToken('captcha-token-1', '203.0.113.10');

    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://captcha.test/validate');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const body = new URLSearchParams(String(init.body));
    expect(body.get('secret')).toBe('test-smartcaptcha-server-key');
    expect(body.get('token')).toBe('captcha-token-1');
    expect(body.get('ip')).toBe('203.0.113.10');
  });

  it('возвращает false при status=failed', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'failed', message: 'bad token' }));

    await expect(verifyCaptchaToken('bad-token', '203.0.113.10')).resolves.toBe(false);
  });

  it('ошибка HTTP от SmartCaptcha → 502 CAPTCHA_PROVIDER_ERROR', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ status: 'error' }, 500));

    await expect(verifyCaptchaToken('token', '203.0.113.10')).rejects.toMatchObject({
      statusCode: 502,
      code: 'CAPTCHA_PROVIDER_ERROR',
    });
  });

  it('сетевая ошибка → 502 CAPTCHA_PROVIDER_ERROR', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(verifyCaptchaToken('token', '203.0.113.10')).rejects.toMatchObject({
      statusCode: 502,
      code: 'CAPTCHA_PROVIDER_ERROR',
    });
  });

  it('некорректный JSON или отсутствие status → 502 CAPTCHA_PROVIDER_ERROR', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }));
    await expect(verifyCaptchaToken('token', '203.0.113.10')).rejects.toMatchObject({
      statusCode: 502,
      code: 'CAPTCHA_PROVIDER_ERROR',
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'no status' }));
    await expect(verifyCaptchaToken('token', '203.0.113.10')).rejects.toMatchObject({
      statusCode: 502,
      code: 'CAPTCHA_PROVIDER_ERROR',
    });
  });

  it('пустой SMARTCAPTCHA_SERVER_KEY → 503 CAPTCHA_NOT_CONFIGURED без запроса', async () => {
    const original = env.SMARTCAPTCHA_SERVER_KEY;
    env.SMARTCAPTCHA_SERVER_KEY = '';
    try {
      await expect(verifyCaptchaToken('token', '203.0.113.10')).rejects.toMatchObject({
        statusCode: 503,
        code: 'CAPTCHA_NOT_CONFIGURED',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      env.SMARTCAPTCHA_SERVER_KEY = original;
    }
  });
});
