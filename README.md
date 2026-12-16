# Masjid pages

Any masjid gets a free page in about 10 seconds: name + map pin → `yourdomain.com/masjid-name`.

Each page has:
- Today's adhan times, calculated from the pin (12 methods, Hanafi/standard Asr), plus iqamah (fixed time or "+10 min")
- Live "next prayer in 1h 12m" countdown, and a 7-day timetable
- Jumu'ah times (several khutbahs, with notes like "English")
- Weekly schedule (classes, halaqas), and a notice board
- Map pin with Directions, contact and facilities
- Short link, QR code (downloadable for posters), WhatsApp share
- Extra short links with tap counts: `yourdomain.com/masjid-name/donate` → any URL

No accounts. Creating a page gives a secret edit link; whoever has it can edit the page.
The home page has a world map of all masjids and search. SEO: server-rendered pages,
schema.org `Mosque` data, sitemap.xml.

## Run

Requires Node 22.5+ (uses built-in SQLite). One dependency-light process, one database file.

```bash
npm install
SITE_URL=https://yourdomain.com PORT=3000 npm start
```

Env vars: `PORT` (3000), `SITE_URL` (used in short links and the sitemap), `DB_PATH` (./masjids.db).

## Deploy

Any small VPS works: run `npm start` behind Caddy or nginx for HTTPS, and back up `masjids.db`.
On Render, Railway or Fly.io, attach a persistent disk and point `DB_PATH` at it.

## Notes

- Maps use OpenStreetMap tiles and Nominatim address search. They're free for light use; at high
  traffic switch to a paid tile/geocoding provider (their usage policies apply).
- Page creation is limited to 10 per hour per IP. Admins can fix or delete a page directly in the database.
