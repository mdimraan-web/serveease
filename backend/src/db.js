import pg from 'pg';
import 'dotenv/config';

const local = /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || '');
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: local ? false : { rejectUnauthorized: false },
});

export const q = (text, params) => pool.query(text, params);

// Runs fn inside a database transaction (all steps succeed or none do)
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
