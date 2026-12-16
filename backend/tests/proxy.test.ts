import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp } from './helpers/auth';

let stub: Server;
let frontendUrl: string;

beforeAll(async () => {
  stub = createServer((req, res) => res.end(`stub page ${req.url} host=${req.headers.host}`));
  await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
  frontendUrl = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
});
afterAll(() => void stub.close());

describe('one address', () => {
  it('forwards page requests to the frontend, keeping the Host header', async () => {
    const { app } = await makeApp({ frontendUrl });
    const res = await request(app).get('/library?q=a').set('Host', 'pc.tail.ts.net').expect(200);
    expect(res.text).toBe('stub page /library?q=a host=pc.tail.ts.net');
  });

  it('keeps unknown API routes as JSON 404s', async () => {
    const { app } = await makeApp({ frontendUrl });
    const res = await request(app).get('/api/nope').expect(404);
    expect(res.body.error).toBe('Not found');
  });

  it('says so when the frontend is not running', async () => {
    const { app } = await makeApp({ frontendUrl: 'http://127.0.0.1:1' });
    const res = await request(app).get('/').expect(502);
    expect(res.text).toContain('starting');
  });
});
