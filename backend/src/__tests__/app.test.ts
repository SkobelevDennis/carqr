import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

const app = createApp();

describe('Обработка ошибок и неизвестных маршрутов', () => {
  it('возвращает 404 в едином JSON-формате для неизвестного маршрута', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('возвращает 400 при некорректном JSON в теле запроса', async () => {
    const res = await request(app)
      .post('/api/echo')
      .set('content-type', 'application/json')
      .send('{"broken": ');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('BAD_REQUEST');
  });
});
