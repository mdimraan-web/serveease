// Creates all tables and adds demo data:  npm run db:init
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';
import { pool, q } from './db.js';

await q(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
console.log('Tables are ready.');

const { count } = (await q('SELECT COUNT(*)::int AS count FROM users')).rows[0];
if (count > 0) {
  console.log('Demo data already exists, nothing added.');
  await pool.end();
  process.exit(0);
}

const hash = (p) => bcrypt.hashSync(p, 10);
const addUser = async (name, email, password, role) =>
  (await q('INSERT INTO users(name,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id', [name, email, hash(password), role])).rows[0].id;

await addUser('Admin', 'admin@serveease.com', 'Admin@123', 'admin');
await addUser('Priya', 'priya@example.com', 'Customer@123', 'customer');
await addUser('Arun', 'arun@example.com', 'Customer@123', 'customer');

const cat = {};
for (const n of ['Electrician', 'Plumber', 'Cleaner', 'Appliance Technician']) {
  cat[n] = (await q('INSERT INTO categories(name) VALUES ($1) RETURNING id', [n])).rows[0].id;
}

// Slots at 10:00 AM and 2:00 PM Indian time for the next 6 days
const times = [];
for (let d = 1; d <= 6; d++) {
  for (const [h, m] of [[4, 30], [8, 30]]) {
    const t = new Date();
    t.setUTCHours(h, m, 0, 0);
    t.setUTCDate(t.getUTCDate() + d);
    times.push(t.toISOString());
  }
}

const providers = [
  ['Ravi Electricals', 'ravi', 'Palayamkottai', 'Electrician', 'Wiring and switch repair', 350, true],
  ['Spark Home Care', 'spark', 'Tirunelveli Town', 'Electrician', 'Fan and light fitting', 300, true],
  ['AquaFix Plumbing', 'aquafix', 'Melapalayam', 'Plumber', 'Leak and tap repair', 400, true],
  ['Murugan Plumbers', 'murugan', 'Palayamkottai', 'Plumber', 'Pipe fitting', 350, true],
  ['Sparkle Cleaners', 'sparkle', 'Vannarpettai', 'Cleaner', 'Full home cleaning', 600, true],
  ['Fresh Nest Cleaning', 'freshnest', 'Tirunelveli Town', 'Cleaner', 'Kitchen deep cleaning', 550, true],
  ['CoolTech Appliances', 'cooltech', 'Palayamkottai', 'Appliance Technician', 'AC and fridge service', 450, true],
  ['Quick Repair Hub', 'quickrepair', 'Melapalayam', 'Appliance Technician', 'Washing machine repair', 400, false],
];
for (const [name, slug, area, category, title, price, approved] of providers) {
  const uid = await addUser(name, `${slug}@example.com`, 'Provider@123', 'provider');
  const pid = (await q('INSERT INTO provider_profiles(user_id,business_name,service_area,approval_status) VALUES ($1,$2,$3,$4) RETURNING id',
    [uid, name, area, approved ? 'Approved' : 'Pending'])).rows[0].id;
  await q('INSERT INTO services(provider_id,category_id,title,price) VALUES ($1,$2,$3,$4)', [pid, cat[category], title, price]);
  for (const t of times) {
    await q(`INSERT INTO availability_slots(provider_id,start_time,end_time) VALUES ($1,$2::timestamptz,$2::timestamptz + interval '1 hour')`, [pid, t]);
  }
}

console.log('Demo data added. Demo logins:');
console.log('  Admin     admin@serveease.com  / Admin@123');
console.log('  Customer  priya@example.com    / Customer@123');
console.log('  Provider  ravi@example.com     / Provider@123');
await pool.end();
