import { Router } from 'express';
import { z } from 'zod';
import { q } from '../db.js';
import { auth } from '../auth.js';
import { HttpError, wrap } from '../util.js';

export const notifications = Router();
notifications.use(auth());

notifications.get('/', wrap(async (req, res) => {
  res.json((await q(
    `SELECT id, booking_id AS "bookingId", message, is_read AS "isRead", created_at AS "createdAt"
     FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50`, [req.user.id])).rows);
}));

notifications.patch('/read', wrap(async (req, res) => {
  await q('UPDATE notifications SET is_read = true WHERE user_id = $1 AND NOT is_read', [req.user.id]);
  res.json({ message: 'Marked as read' });
}));

export const complaints = Router();

complaints.post('/', auth('customer'), wrap(async (req, res) => {
  const d = z.object({ bookingId: z.number().int(), description: z.string().trim().min(5).max(500) }).parse(req.body);
  const b = (await q('SELECT customer_id FROM bookings WHERE id = $1', [d.bookingId])).rows[0];
  if (!b || b.customer_id !== req.user.id) throw new HttpError(404, 'Booking not found');
  await q('INSERT INTO complaints(booking_id, raised_by, description) VALUES ($1,$2,$3)', [d.bookingId, req.user.id, d.description]);
  await q(`INSERT INTO notifications(user_id, booking_id, message) SELECT id, $1, $2 FROM users WHERE role = 'admin'`,
    [d.bookingId, `New complaint from ${req.user.name}`]);
  res.status(201).json({ message: 'Complaint sent to the admin' });
}));
