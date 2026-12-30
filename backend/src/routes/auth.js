import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { q, tx } from '../db.js';
import { sign, auth } from '../auth.js';
import { HttpError, wrap } from '../util.js';

const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, message: { error: 'Too many attempts. Try again later' } });

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email(),
    phone: z.string().trim().max(20).optional(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(100),
    role: z.enum(['customer', 'provider']), // admin accounts cannot be created here
    businessName: z.string().trim().min(2).max(100).optional(),
    serviceArea: z.string().trim().min(2).max(100).optional(),
  })
  .refine((d) => d.role !== 'provider' || (d.businessName && d.serviceArea), {
    message: 'Providers must give businessName and serviceArea',
  });

r.post('/register', limiter, wrap(async (req, res) => {
  const d = registerSchema.parse(req.body);
  const hash = await bcrypt.hash(d.password, 10);
  await tx(async (c) => {
    const u = (await c.query(
      'INSERT INTO users(name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [d.name, d.email, d.phone || null, hash, d.role]
    )).rows[0];
    if (d.role === 'provider') {
      await c.query('INSERT INTO provider_profiles(user_id,business_name,service_area) VALUES ($1,$2,$3)', [u.id, d.businessName, d.serviceArea]);
    }
  });
  res.status(201).json({
    message: d.role === 'provider' ? 'Registered. You can log in, but customers will see you only after admin approval.' : 'Registered. You can log in now.',
  });
}));

const userQuery = `SELECT u.id, u.name, u.role, u.is_active, u.password_hash, p.id AS pid, p.approval_status
  FROM users u LEFT JOIN provider_profiles p ON p.user_id = u.id`;
const shape = (u) => ({ id: u.id, name: u.name, role: u.role, providerId: u.pid, approval: u.approval_status });

r.post('/login', limiter, wrap(async (req, res) => {
  const d = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) }).parse(req.body);
  const u = (await q(`${userQuery} WHERE u.email=$1`, [d.email])).rows[0];
  if (!u || !(await bcrypt.compare(d.password, u.password_hash))) throw new HttpError(401, 'Wrong email or password');
  if (!u.is_active) throw new HttpError(403, 'This account is disabled');
  res.json({ token: sign(u), user: shape(u) });
}));

r.get('/me', auth(), wrap(async (req, res) => {
  const u = (await q(`${userQuery} WHERE u.id=$1`, [req.user.id])).rows[0];
  res.json(shape(u));
}));

export default r;
