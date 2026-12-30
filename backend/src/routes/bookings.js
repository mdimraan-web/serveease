import { Router } from 'express';
import { z } from 'zod';
import { q, tx } from '../db.js';
import { auth } from '../auth.js';
import { HttpError, wrap, idOf, notify } from '../util.js';

const r = Router();

// Allowed status changes and who may make them (booking lifecycle)
const RULES = {
  Requested: { Accepted: 'provider', Rejected: 'provider', Cancelled: 'customer' },
  Accepted: { 'In Progress': 'provider', Cancelled: 'both' },
  'In Progress': { Completed: 'provider' },
};

// Customers see their bookings, providers see bookings for them, admins see all
r.get('/', auth(), wrap(async (req, res) => {
  const rows = (await q(
    `SELECT b.id, b.status, b.address, b.price_at_booking::float AS price, b.created_at AS "createdAt",
       a.start_time AS "slotStart", cu.name AS "customerName", pp.business_name AS "providerName", sv.title AS "serviceTitle",
       (SELECT row_to_json(x) FROM (SELECT rv.rating, rv.comment FROM reviews rv WHERE rv.booking_id = b.id) x) AS review,
       COALESCE((SELECT json_agg(json_build_object('status', h.new_status, 'at', h.changed_at, 'by', COALESCE(hu.name, 'System')) ORDER BY h.id)
                 FROM booking_status_history h LEFT JOIN users hu ON hu.id = h.changed_by WHERE h.booking_id = b.id), '[]'::json) AS history
     FROM bookings b
       JOIN availability_slots a ON a.id = b.slot_id
       JOIN users cu ON cu.id = b.customer_id
       JOIN provider_profiles pp ON pp.id = b.provider_id
       JOIN services sv ON sv.id = b.service_id
     WHERE ($1 = 'admin' OR ($1 = 'customer' AND b.customer_id = $2) OR ($1 = 'provider' AND b.provider_id = $3))
     ORDER BY b.id DESC`,
    [req.user.role, req.user.id, req.user.pid || 0])).rows;
  res.json(rows);
}));

// Customer requests a booking: one service, one fixed slot
r.post('/', auth('customer'), wrap(async (req, res) => {
  const d = z.object({
    serviceId: z.number().int(),
    slotId: z.number().int(),
    address: z.string().trim().min(5).max(200),
  }).parse(req.body);

  const booking = await tx(async (c) => {
    const s = (await c.query(
      `SELECT s.id, s.price, s.provider_id, pp.user_id AS provider_user
       FROM services s JOIN provider_profiles pp ON pp.id = s.provider_id JOIN users u ON u.id = pp.user_id
       WHERE s.id = $1 AND s.is_active AND pp.approval_status = 'Approved' AND u.is_active`, [d.serviceId])).rows[0];
    if (!s) throw new HttpError(404, 'Service not found');
    const slot = (await c.query(
      'SELECT id FROM availability_slots WHERE id = $1 AND provider_id = $2 AND is_open AND start_time > now()',
      [d.slotId, s.provider_id])).rows[0];
    if (!slot) throw new HttpError(400, 'This slot is not available');
    const taken = await c.query(`SELECT 1 FROM bookings WHERE slot_id = $1 AND status IN ('Accepted','In Progress','Completed')`, [d.slotId]);
    if (taken.rowCount) throw new HttpError(409, 'This slot is already booked');
    const b = (await c.query(
      `INSERT INTO bookings(customer_id, provider_id, service_id, slot_id, address, price_at_booking)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.user.id, s.provider_id, s.id, slot.id, d.address, s.price])).rows[0];
    await c.query('INSERT INTO booking_status_history(booking_id, old_status, new_status, changed_by) VALUES ($1, NULL, $2, $3)', [b.id, 'Requested', req.user.id]);
    await notify(c, s.provider_user, b.id, `New booking request from ${req.user.name}`);
    return b;
  });
  res.status(201).json({ id: booking.id });
}));

// Change booking status (provider or customer, only valid changes)
r.patch('/:id/status', auth('customer', 'provider'), wrap(async (req, res) => {
  const id = idOf(req.params.id);
  const d = z.object({
    status: z.enum(['Accepted', 'Rejected', 'In Progress', 'Completed', 'Cancelled']),
    reason: z.string().trim().max(200).optional(),
  }).parse(req.body);

  await tx(async (c) => {
    const pre = (await c.query('SELECT slot_id FROM bookings WHERE id = $1', [id])).rows[0];
    if (!pre) throw new HttpError(404, 'Booking not found');
    // Lock every booking of this slot (always in id order) so two accepts cannot run together
    await c.query('SELECT id FROM bookings WHERE slot_id = $1 ORDER BY id FOR UPDATE', [pre.slot_id]);
    const b = (await c.query(
      `SELECT b.*, a.start_time, pp.user_id AS provider_user, pp.business_name
       FROM bookings b JOIN availability_slots a ON a.id = b.slot_id JOIN provider_profiles pp ON pp.id = b.provider_id
       WHERE b.id = $1`, [id])).rows[0];

    const isCustomer = req.user.role === 'customer' && b.customer_id === req.user.id;
    const isProvider = req.user.role === 'provider' && b.provider_id === req.user.pid;
    if (!isCustomer && !isProvider) throw new HttpError(403, 'This is not your booking');

    const who = RULES[b.status]?.[d.status];
    if (!who) throw new HttpError(400, `A booking that is ${b.status} cannot be changed to ${d.status}`);
    if (!(who === 'both' || (who === 'provider' && isProvider) || (who === 'customer' && isCustomer))) {
      throw new HttpError(403, 'You cannot make this change');
    }
    if (d.status === 'Cancelled' && isProvider && !d.reason) throw new HttpError(400, 'Please give a reason for cancelling');
    if (d.status === 'Cancelled' && isCustomer && b.status === 'Accepted' && new Date(b.start_time) - Date.now() < 2 * 60 * 60 * 1000) {
      throw new HttpError(400, 'An accepted booking can be cancelled only up to 2 hours before the slot');
    }

    await c.query('UPDATE bookings SET status = $1 WHERE id = $2', [d.status, id]); // unique index stops double acceptance
    await c.query('INSERT INTO booking_status_history(booking_id, old_status, new_status, changed_by, reason) VALUES ($1,$2,$3,$4,$5)',
      [id, b.status, d.status, req.user.id, d.reason || null]);

    if (isProvider) await notify(c, b.customer_id, id, `${b.business_name} changed your booking to ${d.status}`);
    else await notify(c, b.provider_user, id, `${req.user.name} cancelled the booking`);

    if (d.status === 'Accepted') {
      const others = (await c.query(
        `UPDATE bookings SET status = 'Rejected' WHERE slot_id = $1 AND status = 'Requested' AND id <> $2 RETURNING id, customer_id`,
        [b.slot_id, id])).rows;
      for (const o of others) {
        await c.query(`INSERT INTO booking_status_history(booking_id, old_status, new_status) VALUES ($1, 'Requested', 'Rejected')`, [o.id]);
        await notify(c, o.customer_id, o.id, 'Your request was rejected because the slot was given to another customer');
      }
    }
  });
  res.json({ status: d.status });
}));

// One review per completed booking, only by its customer
r.post('/:id/review', auth('customer'), wrap(async (req, res) => {
  const id = idOf(req.params.id);
  const d = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(500).optional() }).parse(req.body);
  const b = (await q('SELECT customer_id, status FROM bookings WHERE id = $1', [id])).rows[0];
  if (!b || b.customer_id !== req.user.id) throw new HttpError(404, 'Booking not found');
  if (b.status !== 'Completed') throw new HttpError(400, 'You can review only a completed booking');
  if ((await q('SELECT 1 FROM reviews WHERE booking_id = $1', [id])).rowCount) throw new HttpError(409, 'You already reviewed this booking');
  await q('INSERT INTO reviews(booking_id, rating, comment) VALUES ($1,$2,$3)', [id, d.rating, d.comment || null]);
  res.status(201).json({ message: 'Thank you for your review' });
}));

export default r;
