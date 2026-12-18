# YelpCamp

Campground listing and review app: Express 5, MongoDB (Mongoose 9), EJS, Passport, Bootstrap 5.

Features: sign up / log in / password reset by email, add and edit campgrounds with photo upload, map (Leaflet + OpenStreetMap), 1-5 star reviews with averages, search and pagination.

## Run

```sh
npm ci
cp .env.example .env     # then export the variables (the app reads process.env)
npm start                # http://localhost:3000, needs MongoDB at DATABASEURL
npm run seed             # optional demo data (prints a demo login)
```

## Develop

```sh
npm test       # integration tests; starts an in-memory MongoDB, no setup needed
npm run lint
npm audit
```

## Configuration

See `.env.example`. In production `SESSION_SECRET` is required, and cookies are `Secure`, so serve over HTTPS and set `TRUST_PROXY` behind a proxy.

## Security notes

- Passwords hashed by passport-local-mongoose; login/register/reset are rate limited.
- CSRF tokens on every state-changing request; sessions stored in MongoDB; httpOnly + SameSite cookies.
- Helmet headers with a strict CSP (no third-party scripts; Bootstrap and Leaflet are served from `node_modules`).
- Query operator injection blocked (`sanitizeFilter`); forms are whitelisted field by field.
- Uploads are checked by file signature (JPEG/PNG/GIF/WebP only, 5MB max) and stored under random names.
- Reset tokens are random, stored hashed, single use and expire after 1 hour; a reset signs out all existing sessions, and the response timing does not reveal whether an email is registered.

## Known limits

- Uploads are stored on local disk (`UPLOAD_DIR`); on hosts with ephemeral disks move `lib/storage.js` to S3/Cloudinary.
- Address lookup uses the public Nominatim service (about 1 request/second); use your own geocoder for heavy traffic.
