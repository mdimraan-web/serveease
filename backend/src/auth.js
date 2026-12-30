import jwt from 'jsonwebtoken';
import { q } from './db.js';
import { HttpError } from './util.js';

export const sign = (u) =>
  jwt.sign({ id: u.id, role: u.role, pid: u.pid || null, name: u.name }, process.env.JWT_SECRET, { expiresIn: '7d' });

// auth()            -> any logged-in user
// auth('admin')     -> only admins   |  auth('customer','provider') -> either role
export const auth = (...roles) => async (req, res, next) => {
  try {
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ')) throw new HttpError(401, 'Please log in first');
    try {
      req.user = jwt.verify(h.slice(7), process.env.JWT_SECRET);
    } catch {
      throw new HttpError(401, 'Your login has expired. Please log in again');
    }
    const u = (await q('SELECT is_active FROM users WHERE id=$1', [req.user.id])).rows[0];
    if (!u || !u.is_active) throw new HttpError(401, 'This account is not active');
    if (roles.length && !roles.includes(req.user.role)) throw new HttpError(403, 'You do not have permission for this action');
    next();
  } catch (e) {
    next(e);
  }
};
