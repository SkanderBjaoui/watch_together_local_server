import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginAs, makeApp, PASSWORD } from './helpers/auth';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeEach(async () => {
  t = await makeApp();
});

const login = (username: string, password: string) =>
  request(t.app).post('/api/auth/login').send({ username, password });

describe('login', () => {
  it('sets an HttpOnly, Secure, SameSite=Lax cookie', async () => {
    const res = await login('owner', PASSWORD);
    expect(res.status).toBe(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/^wt_session=/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(cookie).toContain(flag);
  });

  it('gives identical answers for a wrong password and an unknown user', async () => {
    const wrong = await login('owner', 'nope-nope');
    const unknown = await login('nobody', 'nope-nope');
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('blocks the 11th failed attempt', async () => {
    for (let i = 0; i < 10; i++) expect((await login('owner', 'bad-password')).status).toBe(401);
    expect((await login('owner', 'bad-password')).status).toBe(429);
  });

  it('stores only a hash of the session token', async () => {
    const cookie = await loginAs(t.app, 'owner');
    const token = cookie.split('=')[1];
    const session = (await t.db.session.findMany())[0];
    expect(session.tokenHash).not.toBe(token);
    expect((await t.db.user.findUnique({ where: { id: t.owner.id } }))!.passwordHash).toMatch(/^\$argon2id\$/);
  });
});

describe('sessions', () => {
  const me = (cookie?: string) => {
    const req = request(t.app).get('/api/auth/me');
    return cookie ? req.set('Cookie', cookie) : req;
  };

  it('rejects requests without a session, after logout, and after expiry', async () => {
    expect((await me()).status).toBe(401);
    const cookie = await loginAs(t.app, 'owner');
    expect((await me(cookie)).body.user.username).toBe('owner');
    await request(t.app).post('/api/auth/logout').set('Cookie', cookie).expect(204);
    expect((await me(cookie)).status).toBe(401);

    const second = await loginAs(t.app, 'owner');
    await t.db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await me(second)).status).toBe(401);
  });

  it('ends other sessions when the password changes', async () => {
    const first = await loginAs(t.app, 'friend');
    const second = await loginAs(t.app, 'friend');
    await request(t.app)
      .post('/api/auth/password')
      .set('Cookie', first)
      .send({ currentPassword: PASSWORD, newPassword: 'brand-new-password' })
      .expect(204);
    expect((await me(first)).status).toBe(200);
    expect((await me(second)).status).toBe(401);
  });
});

describe('protection', () => {
  it('has no public registration', async () => {
    await request(t.app).post('/api/auth/register').send({ username: 'x', password: 'password123' }).expect(404);
  });

  it('refuses state changes from a foreign origin', async () => {
    const res = await request(t.app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ username: 'owner', password: PASSWORD });
    expect(res.status).toBe(403);
  });
});

describe('user management', () => {
  const newUser = { username: 'third', displayName: 'Third', password: 'password123' };

  it('is only for the admin', async () => {
    const friend = await loginAs(t.app, 'friend');
    await request(t.app).post('/api/users').set('Cookie', friend).send(newUser).expect(403);
    const owner = await loginAs(t.app, 'owner');
    await request(t.app).post('/api/users').set('Cookie', owner).send(newUser).expect(201);
    const list = await request(t.app).get('/api/users').set('Cookie', owner).expect(200);
    expect(list.body.map((u: { username: string }) => u.username).sort()).toEqual(['friend', 'owner', 'third']);
    expect(JSON.stringify(list.body)).not.toContain('passwordHash');
  });

  it('rejects short passwords and duplicate usernames', async () => {
    const owner = await loginAs(t.app, 'owner');
    await request(t.app).post('/api/users').set('Cookie', owner).send({ ...newUser, password: 'short' }).expect(400);
    await request(t.app).post('/api/users').set('Cookie', owner).send({ ...newUser, username: 'friend' }).expect(409);
  });

  it('keeps at least one admin', async () => {
    const owner = await loginAs(t.app, 'owner');
    await request(t.app).delete(`/api/users/${t.owner.id}`).set('Cookie', owner).expect(400);
    await request(t.app).patch(`/api/users/${t.owner.id}`).set('Cookie', owner).send({ role: 'member' }).expect(400);
  });

  it('lets anyone change their own display name', async () => {
    const friend = await loginAs(t.app, 'friend');
    const res = await request(t.app).patch('/api/users/me').set('Cookie', friend).send({ displayName: 'Sami' }).expect(200);
    expect(res.body.displayName).toBe('Sami');
  });
});
