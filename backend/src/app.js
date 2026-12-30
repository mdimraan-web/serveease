import express from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import providerRoutes from './routes/provider.js';
import bookingRoutes from './routes/bookings.js';
import adminRoutes from './routes/admin.js';
import { notifications, complaints } from './routes/extras.js';

const app = express();
app.set('trust proxy', 1); // needed on Render for the rate limiter
app.use(cors()); // login uses a Bearer token, not cookies, so any origin may call the API
app.use(express.json());

app.get('/', (req, res) => res.json({ name: 'ServeEase API', status: 'running' }));
app.use('/api/auth', authRoutes);
app.use('/api', catalogRoutes);
app.use('/api/provider', providerRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/notifications', notifications);
app.use('/api/complaints', complaints);
app.use('/api/admin', adminRoutes);

app.use((req, res) => res.status(404).json({ error: 'Route not found' }));

// One place that turns every error into a clear JSON message
app.use((err, req, res, next) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join(', ') });
  }
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.code === '23505') return res.status(409).json({ error: 'Already exists or already booked (for example the email is registered, or the slot is taken)' });
  if (err.code === '23P01') return res.status(409).json({ error: 'This time overlaps another slot of yours' });
  if (err.code === '23503') return res.status(400).json({ error: 'A linked record does not exist' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

export default app;
