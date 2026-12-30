# ServeEase – Local Service Booking Platform

Full-stack project for the DevNest.code Full Stack Internship. Customers find and book electricians, plumbers, cleaners and appliance technicians. Providers manage services, slots and requests. The admin approves providers and handles complaints.

**Tech stack:** React and Tailwind CSS (frontend), Node.js and Express (REST API), PostgreSQL (database), JWT and bcrypt (login), Zod (input checks).

## Folder structure

```
index.html        Frontend (React + Tailwind, opens on GitHub Pages)
backend/
  src/schema.sql  Database tables and constraints
  src/initdb.js   Creates tables and demo data
  src/routes/     auth, catalog, provider, bookings, extras, admin
  tests/          API tests
```

## Run on your computer

1. Install Node.js 20 or newer. Create a free PostgreSQL database (Neon, or a local one).
2. In the `backend` folder: copy `.env.example` to `.env` and fill in `DATABASE_URL` and `JWT_SECRET`.
3. Run these commands inside `backend`:

```
npm install
npm run db:init     # creates tables and demo data
npm start           # API at http://localhost:5000
npm test            # optional: runs the API tests
```

4. Open `index.html` in a browser. It talks to `http://localhost:5000`.

## Demo logins

| Role | Email | Password |
| --- | --- | --- |
| Admin | admin@serveease.com | Admin@123 |
| Customer | priya@example.com | Customer@123 |
| Provider | ravi@example.com | Provider@123 |

## Deploy

1. **Database:** create a project on neon.tech and copy the connection string. On your computer put it in `.env` as `DATABASE_URL` and run `npm run db:init` once.
2. **Backend on Render:** New Web Service, connect this GitHub repository, Root Directory `backend`, Build Command `npm install`, Start Command `npm start`. Add the environment variables `DATABASE_URL` and `JWT_SECRET`.
3. **Frontend:** in `index.html` change the `API` line near the top to your Render link, commit, and keep GitHub Pages on.

## Main rules

- Passwords are stored as bcrypt hashes. Login gives a JWT that is sent in the `Authorization: Bearer` header.
- Roles are checked on the server for every protected route, and ownership is checked for bookings.
- Booking status flow: Requested → Accepted / Rejected / Cancelled; Accepted → In Progress / Cancelled; In Progress → Completed. Other changes are refused.
- Double booking is blocked by the database: a unique index allows only one Accepted, In Progress or Completed booking per slot, and accepting runs in a locked transaction. A provider's slots cannot overlap.
- A customer can cancel an Accepted booking up to 2 hours before the slot. A provider must give a reason to cancel.
- One review per completed booking, only by its customer.

## API documentation

`Auth` means a logged-in user. Errors return `{ "error": "message" }`.

| Method and path | Who | Purpose |
| --- | --- | --- |
| POST /api/auth/register | Public | Register as customer or provider |
| POST /api/auth/login | Public | Login, returns token and user |
| GET /api/auth/me | Auth | Current user |
| GET /api/categories | Public | List categories |
| GET /api/providers?q=&category=&area=&page=&limit= | Public | Search, filter and paginate approved providers |
| GET /api/providers/:id | Public | Provider details, services, slots, reviews |
| GET, POST /api/provider/services | Provider | List or add own services |
| PATCH, DELETE /api/provider/services/:id | Provider | Edit or remove own service |
| GET, POST /api/provider/slots | Provider | List or add own one-hour slots |
| DELETE /api/provider/slots/:id | Provider | Close a slot with no active booking |
| GET /api/bookings | Auth | Own bookings (admin sees all) |
| POST /api/bookings | Customer | Request a booking (serviceId, slotId, address) |
| PATCH /api/bookings/:id/status | Customer, Provider | Change status (valid changes only) |
| POST /api/bookings/:id/review | Customer | Review a completed booking |
| POST /api/complaints | Customer | Raise a complaint |
| GET, PATCH /api/notifications, /read | Auth | In-app notifications |
| GET, PATCH /api/admin/providers | Admin | List and approve or reject providers |
| GET, PATCH /api/admin/users | Admin | List users, enable or disable |
| POST /api/admin/categories | Admin | Add a category |
| GET, PATCH /api/admin/complaints | Admin | View and resolve complaints |

## Database

Tables: users, provider_profiles, categories, services, availability_slots, bookings, booking_status_history, reviews, notifications, complaints. See `backend/src/schema.sql`.
