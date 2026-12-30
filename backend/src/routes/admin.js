import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { auth } from '../auth.js';
import { HttpError, wrap, idOf } from '../util.js';

const r = Router();
r.use(auth('admin'));

r.get('/providers', wrap(async (req, res) => {
  const status = z.enum(['Pending', 'Approved', 'Rejected']).default('Pending').parse(req.query.status || undefined);
  res.json((await q(
    `SELECT p.id, p.business_name AS name, p.service_area AS area, p.approval_status AS status, u.name AS owner, u.email
     FROM provider_profiles p JOIN users u ON u.id = p.user_id WHERE p.approval_status = $1 ORDER BY p.id`, [status])).rows);
}));

r.patch('/providers/:id', wrap(async (req, res) => {
  const d = z.object({ status: z.enum(['Approved', 'Rejected']) }).parse(req.body);
  const out = await q('UPDATE provider_profiles SET approval_status = $1 WHERE id = $2 RETURNING user_id', [d.status, idOf(req.params.id)]);
  if (!out.rowCount) throw new HttpError(404, 'Provider not found');
  await q('INSERT INTO notifications(user_id, message) VALUES ($1,$2)', [out.rows[0].user_id, `Your provider account was ${d.status.toLowerCase()} by the admin`]);
  res.json({ status: d.status });
}));

r.get('/users', wrap(async (req, res) => {
  res.json((await q('SELECT id, name, email, role, is_active AS "isActive" FROM users ORDER BY id')).rows);
}));

r.patch('/users/:id', wrap(async (req, res) => {
  const d = z.object({ isActive: z.boolean() }).parse(req.body);
  const id = idOf(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'You cannot disable your own account');
  const out = await q('UPDATE users SET is_active = $1 WHERE id = $2', [d.isActive, id]);
  if (!out.rowCount) throw new HttpError(404, 'User not found');
  res.json({ isActive: d.isActive });
}));

r.post('/categories', wrap(async (req, res) => {
  const d = z.object({ name: z.string().trim().min(2).max(60) }).parse(req.body);
  res.status(201).json((await q('INSERT INTO categories(name) VALUES ($1) RETURNING id, name', [d.name])).rows[0]);
}));

r.get('/complaints', wrap(async (req, res) => {
  res.json((await q(
    `SELECT c.id, c.booking_id AS "bookingId", c.description, c.status, c.admin_note AS "adminNote", u.name AS "customerName"
     FROM complaints c JOIN users u ON u.id = c.raised_by ORDER BY c.id DESC`)).rows);
}));

r.patch('/complaints/:id', wrap(async (req, res) => {
  const d = z.object({ status: z.enum(['In Review', 'Resolved']), adminNote: z.string().trim().max(500).optional() }).parse(req.body);
  const out = await q('UPDATE complaints SET status = $1, admin_note = COALESCE($2, admin_note) WHERE id = $3', [d.status, d.adminNote ?? null, idOf(req.params.id)]);
  if (!out.rowCount) throw new HttpError(404, 'Complaint not found');
  res.json({ status: d.status });
}));

export default r;
