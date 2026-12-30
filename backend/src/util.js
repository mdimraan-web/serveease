import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Sends errors from async routes to the error handler
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const idOf = (v) => z.coerce.number().int().positive().parse(v);

export const notify = (c, userId, bookingId, message) =>
  c.query('INSERT INTO notifications(user_id, booking_id, message) VALUES ($1,$2,$3)', [userId, bookingId, message]);
