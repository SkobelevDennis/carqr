import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeRedis, redis } from '../../db/redis.js';
import { closeDatabase, pool } from '../../db/pool.js';

export interface RecordedRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  bodyText: string;
}

export interface MockProviders {
  baseUrl: string;
  requests: RecordedRequest[];
  close(): Promise<void>;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/**
 * Локальный HTTP-мок внешних провайдеров для интеграционных/E2E тестов:
 * SmartCaptcha, Telegram Bot API, VK API, MAX API и ЮKassa.
 * Позволяет проверять реальные адаптеры через реальные исходящие HTTP-запросы.
 */
export async function startMockProviders(): Promise<MockProviders> {
  const requests: RecordedRequest[] = [];
  let paymentSequence = 0;
  let baseUrl = '';

  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const recorded: RecordedRequest = {
      method: req.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      headers: req.headers,
      body,
      bodyText: body.toString('utf8'),
    };
    requests.push(recorded);

    const path = url.pathname;
    const text = recorded.bodyText;

    // SmartCaptcha
    if (req.method === 'POST' && path === '/captcha/validate') {
      const params = new URLSearchParams(text);
      const token = params.get('token');
      sendJson(res, 200, token === 'valid-captcha' ? { status: 'ok' } : { status: 'failed' });
      return;
    }

    // Telegram Bot API
    if (req.method === 'POST' && path.startsWith('/telegram/bot')) {
      const method = path.slice(path.lastIndexOf('/') + 1);
      if (method === 'sendMessage' || method === 'sendPhoto' || method === 'answerCallbackQuery') {
        sendJson(res, 200, { ok: true, result: { message_id: 1 } });
        return;
      }
      sendJson(res, 404, { ok: false, description: `Unknown Telegram method: ${method}` });
      return;
    }

    // VK API
    if (req.method === 'POST' && path.startsWith('/vk/method/')) {
      const method = path.slice('/vk/method/'.length);
      if (method === 'photos.getMessagesUploadServer') {
        sendJson(res, 200, {
          response: { upload_url: `${baseUrl}/vk-upload` },
        });
        return;
      }
      if (method === 'photos.saveMessagesPhoto') {
        sendJson(res, 200, { response: [{ id: 10, owner_id: -1 }] });
        return;
      }
      if (method === 'messages.send' || method === 'messages.sendMessageEventAnswer') {
        sendJson(res, 200, { response: 1 });
        return;
      }
      sendJson(res, 200, { error: { error_msg: `Unknown VK method: ${method}` } });
      return;
    }
    if (req.method === 'POST' && path === '/vk-upload') {
      sendJson(res, 200, { server: 1, photo: 'photo-payload', hash: 'hash' });
      return;
    }

    // MAX Bot API
    if (req.method === 'POST' && path === '/max/uploads') {
      sendJson(res, 200, { url: `${baseUrl}/max-upload` });
      return;
    }
    if (req.method === 'POST' && path === '/max-upload') {
      sendJson(res, 200, { token: 'max-upload-token' });
      return;
    }
    if (req.method === 'POST' && path === '/max/messages') {
      sendJson(res, 200, { message: { id: 'max-message-1' } });
      return;
    }
    if (req.method === 'POST' && path === '/max/answers') {
      sendJson(res, 200, { success: true });
      return;
    }

    // ЮKassa
    if (req.method === 'POST' && path === '/payments/v3/payments') {
      paymentSequence += 1;
      const parsed = JSON.parse(text) as {
        amount?: { value?: string; currency?: string };
      };
      const id = `pay_integration_${paymentSequence}`;
      sendJson(res, 200, {
        id,
        status: 'pending',
        confirmation: { type: 'redirect', confirmation_url: `https://pay.test/${id}` },
        amount: {
          value: parsed.amount?.value ?? '990.00',
          currency: parsed.amount?.currency ?? 'RUB',
        },
      });
      return;
    }

    sendJson(res, 404, { error: `Mock provider: unknown route ${req.method} ${path}` });
  });

  await new Promise<void>((resolve) => {
    server.listen(Number(process.env.INTEGRATION_MOCK_PORT ?? '3901'), '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  };
}

export async function resetIntegrationState(): Promise<void> {
  await pool.query(
    `TRUNCATE TABLE payments, messages_log, bot_link_tokens, messenger_bindings, qr_codes, users
     RESTART IDENTITY CASCADE`,
  );
  if (redis.status === 'wait') {
    await redis.connect();
  }
  await redis.flushdb();
}

export async function closeIntegrationResources(): Promise<void> {
  await closeDatabase();
  await closeRedis();
}

/** Пример валидного JPEG-файла (сигнатура + минимальные байты). */
export const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);

export const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

export const WEBP_BYTES = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
