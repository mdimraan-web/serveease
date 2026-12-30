// Run after `npm run db:init`:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../src/app.js';
import { pool } from '../src/db.js';

const api = () => request(app);
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
async function login(email, password) {
  const r = await api().post('/api/auth/login').send({ email, password });
  assert.equal(r.status, 200, `login failed for ${email}`);
  return r.body;
}

test.after(() => pool.end());

test('public provider list works with pagination', async () => {
  const r = await api().get('/api/providers?limit=3');
  assert.equal(r.status, 200);
  assert.ok(r.body.items.length <= 3);
  assert.ok(r.body.total >= 1);
});

test('wrong password is refused', async () => {
  const r = await api().post('/api/auth/login').send({ email: 'priya@example.com', password: 'wrong-password' });
  assert.equal(r.status, 401);
});

test('request without a token gets 401', async () => {
  assert.equal((await api().get('/api/bookings')).status, 401);
});

test('customer cannot use admin APIs (403)', async () => {
  const { token } = await login('priya@example.com', 'Customer@123');
  assert.equal((await api().get('/api/admin/providers').set(bearer(token))).status, 403);
});

test('registering as admin is refused', async () => {
  const r = await api().post('/api/auth/register').send({ name: 'Bad User', email: `bad${Date.now()}@example.com`, password: 'Password@123', role: 'admin' });
  assert.equal(r.status, 400);
});

test('two accepts for one slot: only one succeeds', async () => {
  const priya = await login('priya@example.com', 'Customer@123');
  const arun = await login('arun@example.com', 'Customer@123');
  const ravi = await login('ravi@example.com', 'Provider@123');
  const detail = (await api().get(`/api/providers/${ravi.user.providerId}`)).body;
  const slot = detail.slots.find((s) => !s.booked);
  assert.ok(slot, 'no free slot left, run npm run db:init on a fresh database');
  const book = (u) => api().post('/api/bookings').set(bearer(u.token)).send({ serviceId: detail.services[0].id, slotId: slot.id, address: '12 Test Street' });
  const [b1, b2] = await Promise.all([book(priya), book(arun)]);
  assert.equal(b1.status, 201);
  assert.equal(b2.status, 201);
  const accept = (id) => api().patch(`/api/bookings/${id}/status`).set(bearer(ravi.token)).send({ status: 'Accepted' });
  const results = await Promise.all([accept(b1.body.id), accept(b2.body.id)]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.ok(results.some((r) => r.status === 400 || r.status === 409));
});

test('invalid status change is refused', async () => {
  const ravi = await login('ravi@example.com', 'Provider@123');
  const list = (await api().get('/api/bookings').set(bearer(ravi.token))).body;
  const rejected = list.find((b) => b.status === 'Rejected');
  assert.ok(rejected);
  const r = await api().patch(`/api/bookings/${rejected.id}/status`).set(bearer(ravi.token)).send({ status: 'Accepted' });
  assert.equal(r.status, 400);
});
