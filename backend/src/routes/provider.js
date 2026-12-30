import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { auth } from '../auth.js';
import { HttpError, wrap, idOf } from '../util.js';

const r = Router();
r.use(auth('provider'));

// ---------- Services (create, read, update, delete) ----------
r.get('/services', wrap(async (req, res) => {
  res.json((await q(
    `SELECT s.id, s.title, s.price::float AS price, s.category_id AS "categoryId", c.name AS category
     FROM services s JOIN categories c ON c.id = s.category_id
     WHERE s.provider_id = $1 AND s.is_active ORDER BY s.id`, [req.user.pid])).rows);
}));

const serviceSchema = z.object({
  title: z.string().trim().min(2).max(100),
  price: z.number().positive().max(1000000),
  categoryId: z.number().int(),
});

r.post('/services', wrap(async (req, res) => {
  const d = serviceSchema.parse(req.body);
  const row = (await q(
    'INSERT INTO services(provider_id, category_id, title, price) VALUES ($1,$2,$3,$4) RETURNING id',
    [req.user.pid, d.categoryId, d.title, d.price])).rows[0];
  res.status(201).json(row);
}));

r.patch('/services/:id', wrap(async (req, res) => {
  const d = serviceSchema.partial().parse(req.body);
  const out = await q(
    `UPDATE services SET title = COALESCE($1, title), price = COALESCE($2, price), category_id = COALESCE($3, category_id)
     WHERE id = $4 AND provider_id = $5 AND is_active RETURNING id`,
    [d.title ?? null, d.price ?? null, d.categoryId ?? null, idOf(req.params.id), req.user.pid]);
  if (!out.rowCount) throw new HttpError(404, 'Service not found');
  res.json({ message: 'Service updated' });
}));

r.delete('/services/:id', wrap(async (req, res) => {
  // Soft delete: old bookings keep pointing to the service
  const out = await q('UPDATE services SET is_active = false WHERE id = $1 AND provider_id = $2 AND is_active', [idOf(req.params.id), req.user.pid]);
  if (!out.rowCount) throw new HttpError(404, 'Service not found');
  res.json({ message: 'Service removed' });
}));

// ---------- Availability slots (fixed one-hour slots) ----------
r.get('/slots', wrap(async (req, res) => {
  res.json((await q(
    `SELECT a.id, a.start_time AS start,
       EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = a.id AND b.status IN ('Accepted','In Progress','Completed')) AS booked
     FROM availability_slots a WHERE a.provider_id = $1 AND a.is_open AND a.start_time > now() ORDER BY a.start_time`,
    [req.user.pid])).rows);
}));

r.post('/slots', wrap(async (req, res) => {
  const d = z.object({ start: z.string().datetime({ offset: true }) }).parse(req.body);
  if (new Date(d.start) <= new Date()) throw new HttpError(400, 'Slot must be in the future');
  const row = (await q(
    `INSERT INTO availability_slots(provider_id, start_time, end_time)
     VALUES ($1, $2::timestamptz, $2::timestamptz + interval '1 hour') RETURNING id`,
    [req.user.pid, d.start])).rows[0]; // overlapping slots are refused by the database (409)
  res.status(201).json(row);
}));

r.delete('/slots/:id', wrap(async (req, res) => {
  const out = await q(
    `UPDATE availability_slots SET is_open = false
     WHERE id = $1 AND provider_id = $2 AND is_open
       AND NOT EXISTS (SELECT 1 FROM bookings WHERE slot_id = $1 AND status IN ('Requested','Accepted','In Progress'))`,
    [idOf(req.params.id), req.user.pid]);
  if (!out.rowCount) throw new HttpError(400, 'This slot has an active booking or does not exist');
  res.json({ message: 'Slot closed' });
}));

export default r;
