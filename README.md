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

**Windows, easiest:** install Node.js (LTS) from nodejs.org, download this repo as a ZIP
(green **Code** button → **Download ZIP**), unzip it, and double-click `start-windows.bat`.
Your browser opens at http://localhost:3000.

Requires Node 22.13+ (uses built-in SQLite). One dependency-light process, one database file.

```bash
npm install
SITE_URL=https://yourdomain.com PORT=3000 npm start
```

Env vars: `PORT` (3000), `SITE_URL` (used in short links and the sitemap), `DB_PATH` (./masjids.db).

## Deploy

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/AbdullahRafiqBhatti/masjid-pages)

### Render (easiest)

1. Click the button above, sign in to Render with GitHub, and press **Apply**.
   `render.yaml` sets up the web service and a 1 GB disk for the database
   (Starter plan, about $7/month plus $0.25/month for the disk).
2. When asked for `SITE_URL`, enter your domain (`https://example.com`), or leave it empty for now
   to use the free `masjid-pages.onrender.com` address.
3. Custom domain: in the service, open **Settings → Custom Domains**, add your domain, and add the
   DNS records Render shows at your domain registrar. HTTPS is automatic. Then set `SITE_URL`
   in **Environment** to `https://yourdomain.com` so short links and QR codes use it.
4. Every push to `main` redeploys automatically. The database on the disk is kept.

Backups: Render snapshots the disk daily. To download a copy, use the service's **Shell** tab
or **Disks → Snapshots**.

### Any other host

Any small VPS works: run `npm start` behind Caddy or nginx for HTTPS, and back up `masjids.db`.
On Railway or Fly.io, attach a persistent disk and point `DB_PATH` at it.

## Notes

- Maps use OpenStreetMap tiles and Nominatim address search. They're free for light use; at high
  traffic switch to a paid tile/geocoding provider (their usage policies apply).
- Page creation is limited to 10 per hour per IP. Admins can fix or delete a page directly in the database.
