import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { HttpError, wrap, idOf } from '../util.js';

const r = Router();

r.get('/categories', wrap(async (req, res) => {
  res.json((await q('SELECT id, name FROM categories ORDER BY name')).rows);
}));

const listQuery = z.object({
  q: z.string().trim().max(60).optional(),
  category: z.coerce.number().int().optional(),
  area: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(20).default(6),
});

// Search + filter + pagination of approved providers
r.get('/providers', wrap(async (req, res) => {
  const f = listQuery.parse(req.query);
  const rows = (await q(
    `WITH base AS (
       SELECT p.id, p.business_name AS name, p.service_area AS area,
         COALESCE((SELECT ROUND(AVG(rv.rating), 1) FROM reviews rv JOIN bookings b ON b.id = rv.booking_id WHERE b.provider_id = p.id), 0)::float AS rating,
         (SELECT COUNT(*) FROM reviews rv JOIN bookings b ON b.id = rv.booking_id WHERE b.provider_id = p.id)::int AS "reviewCount",
         (SELECT MIN(s.price) FROM services s WHERE s.provider_id = p.id AND s.is_active)::float AS price,
         (SELECT ARRAY_AGG(DISTINCT c.name) FROM services s JOIN categories c ON c.id = s.category_id WHERE s.provider_id = p.id AND s.is_active) AS categories
       FROM provider_profiles p JOIN users u ON u.id = p.user_id
       WHERE p.approval_status = 'Approved' AND u.is_active
         AND ($1 = '' OR p.business_name ILIKE '%' || $1 || '%')
         AND ($2::text IS NULL OR p.service_area = $2)
         AND ($3::int IS NULL OR EXISTS (SELECT 1 FROM services s WHERE s.provider_id = p.id AND s.is_active AND s.category_id = $3))
     )
     SELECT *, COUNT(*) OVER()::int AS total FROM base WHERE price IS NOT NULL
     ORDER BY rating DESC, name LIMIT $4 OFFSET $5`,
    [f.q || '', f.area || null, f.category || null, f.limit, (f.page - 1) * f.limit]
  )).rows;
  const total = rows[0]?.total || 0;
  res.json({ items: rows.map(({ total: _t, ...p }) => p), total, page: f.page, pages: Math.max(1, Math.ceil(total / f.limit)) });
}));

r.get('/providers/:id', wrap(async (req, res) => {
  const id = idOf(req.params.id);
  const p = (await q(
    `SELECT p.id, p.business_name AS name, p.service_area AS area, p.bio
     FROM provider_profiles p JOIN users u ON u.id = p.user_id
     WHERE p.id = $1 AND p.approval_status = 'Approved' AND u.is_active`, [id])).rows[0];
  if (!p) throw new HttpError(404, 'Provider not found');
  const services = (await q(
    `SELECT s.id, s.title, s.price::float AS price, c.name AS category
     FROM services s JOIN categories c ON c.id = s.category_id
     WHERE s.provider_id = $1 AND s.is_active ORDER BY s.id`, [id])).rows;
  const slots = (await q(
    `SELECT a.id, a.start_time AS start,
       EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = a.id AND b.status IN ('Accepted','In Progress','Completed')) AS booked
     FROM availability_slots a
     WHERE a.provider_id = $1 AND a.is_open AND a.start_time > now() ORDER BY a.start_time`, [id])).rows;
  const reviews = (await q(
    `SELECT rv.rating, rv.comment, u.name AS customer
     FROM reviews rv JOIN bookings b ON b.id = rv.booking_id JOIN users u ON u.id = b.customer_id
     WHERE b.provider_id = $1 ORDER BY rv.id DESC LIMIT 5`, [id])).rows;
  res.json({ ...p, services, slots, reviews });
}));

export default r;
