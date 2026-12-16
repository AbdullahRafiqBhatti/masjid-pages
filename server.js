// Masjid pages: a free website, short link, map pin and prayer times for any masjid.
// Run: node server.js   (env: PORT, DB_PATH, SITE_URL)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const adhan = require('adhan');

const PORT = +process.env.PORT || 3000;
const SITE = (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const HOST = SITE.replace(/^https?:\/\//, '');
const db = new DatabaseSync(process.env.DB_PATH || path.join(__dirname, 'masjids.db'));
db.exec(`CREATE TABLE IF NOT EXISTS masjids(
  slug TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT, country TEXT,
  lat REAL, lng REAL, data TEXT NOT NULL, key_hash TEXT NOT NULL,
  views INTEGER DEFAULT 0, created INTEGER, updated INTEGER)`);

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const RESERVED = new Set(['new', 'api', 'about', 'admin', 'edit', 'search', 'static', 'vendor', 'login', 'help', 'masjid', 'masjids', 'www', 'robots.txt', 'favicon.ico', 'sitemap.xml']);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const LABEL = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Daily'];
const METHODS = {
  MuslimWorldLeague: 'Muslim World League', NorthAmerica: 'ISNA (North America)', MoonsightingCommittee: 'Moonsighting Committee',
  Karachi: 'Karachi (Univ. of Islamic Sciences)', UmmAlQura: 'Umm al-Qura (Makkah)', Egyptian: 'Egyptian Authority',
  Dubai: 'Dubai', Kuwait: 'Kuwait', Qatar: 'Qatar', Singapore: 'Singapore / Malaysia / Indonesia', Tehran: 'Tehran', Turkey: 'Diyanet (Turkey)'
};

function cleanStr(v, max = 200) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function cleanTime(v) { v = cleanStr(v, 5); return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : ''; }
function cleanUrl(v) {
  v = cleanStr(v, 1000); if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  try { const u = new URL(v); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : ''; } catch { return ''; }
}
function validTz(tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }

// Validate everything a client sends. Returns {error} or {m}.
function sanitize(b, prev) {
  const m = {};
  m.name = cleanStr(b.name, 100);
  if (m.name.length < 3) return { error: 'Please enter the masjid name.' };
  m.lat = +b.lat; m.lng = +b.lng;
  if (!isFinite(m.lat) || !isFinite(m.lng) || Math.abs(m.lat) > 90 || Math.abs(m.lng) > 180 || (m.lat === 0 && m.lng === 0)) return { error: 'Drop a pin on the map.' };
  m.address = cleanStr(b.address, 200); m.city = cleanStr(b.city, 80); m.country = cleanStr(b.country, 80);
  m.tz = validTz(b.tz) ? b.tz : 'UTC';
  m.method = METHODS[b.method] ? b.method : 'MuslimWorldLeague';
  m.madhab = b.madhab === 'hanafi' ? 'hanafi' : 'shafi';
  m.h12 = !!b.h12;
  m.iqamah = {};
  for (const p of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
    const v = cleanStr(b.iqamah?.[p], 5);
    m.iqamah[p] = /^\+\d{1,3}$/.test(v) ? v : cleanTime(v);
  }
  m.jumuah = (Array.isArray(b.jumuah) ? b.jumuah : []).slice(0, 6)
    .map(j => ({ time: cleanTime(j?.time), note: cleanStr(j?.note, 80) })).filter(j => j.time);
  m.schedule = (Array.isArray(b.schedule) ? b.schedule : []).slice(0, 30)
    .map(s => ({ day: DAYS.includes(s?.day) ? s.day : 'Daily', time: cleanTime(s?.time), title: cleanStr(s?.title, 100) })).filter(s => s.title);
  const prevLinks = Object.fromEntries((prev?.links || []).map(l => [l.name, l.clicks || 0]));
  const seen = new Set();
  m.links = (Array.isArray(b.links) ? b.links : []).slice(0, 20).map(l => {
    const name = cleanStr(l?.name, 30).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    return { name, url: cleanUrl(l?.url), clicks: prevLinks[name] || 0 };
  }).filter(l => l.name && l.url && l.name !== 'edit' && !seen.has(l.name) && seen.add(l.name));
  m.notice = cleanStr(b.notice, 600);
  m.phone = cleanStr(b.phone, 40); m.email = cleanStr(b.email, 100); m.website = cleanUrl(b.website);
  m.facilities = (Array.isArray(b.facilities) ? b.facilities : []).map(f => cleanStr(f, 40)).filter(Boolean).slice(0, 15);
  return { m };
}

// ---------- prayer times ----------
function ymdIn(tz, date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(date).map(x => [x.type, x.value]));
  return [+p.year, +p.month, +p.day];
}
function params(m) {
  const p = adhan.CalculationMethod[m.method]();
  p.madhab = m.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  if (Math.abs(m.lat) > 48) p.highLatitudeRule = adhan.HighLatitudeRule.recommended(new adhan.Coordinates(m.lat, m.lng));
  return p;
}
function timesFor(m, offsetDays = 0) {
  const [y, mo, d] = ymdIn(m.tz);
  const date = new Date(y, mo - 1, d + offsetDays);
  const t = new adhan.PrayerTimes(new adhan.Coordinates(m.lat, m.lng), date, params(m));
  return { date, t };
}
const fmtTime = (m, date) => new Intl.DateTimeFormat(m.h12 ? 'en-US' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: m.h12, timeZone: m.tz }).format(date);
function fmtHHMM(m, hhmm) {
  if (!hhmm) return '';
  if (!m.h12) return hhmm;
  let [h, mi] = hhmm.split(':').map(Number);
  return `${String(h % 12 || 12).padStart(2, '0')}:${String(mi).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function iqamahText(m, p, adhanDate) {
  const v = m.iqamah?.[p];
  if (!v) return '';
  if (v[0] === '+') return fmtTime(m, new Date(adhanDate.getTime() + +v.slice(1) * 60000));
  return fmtHHMM(m, v);
}

// ---------- page shell ----------
function page({ title, desc = '', body, head = '', scripts = '', url = '' }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
${url ? `<meta property="og:url" content="${esc(url)}"><link rel="canonical" href="${esc(url)}">` : ''}
<meta name="theme-color" content="#0b4f55">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0b4f55"/><path d="M6 26v-7c0-6 5-9 10-10 5 1 10 4 10 10v7z" fill="#fff"/><path d="M16 4l1 4h-2z" fill="#fff"/></svg>')}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Reem+Kufi:wght@500;700&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/style.css">${head}</head><body>
<div class="topbar"><div class="wrap"><a class="brand" href="/">${esc(HOST)}</a><a class="btn small" href="/new">Add a masjid</a></div></div>
${body}
<footer><div class="wrap">Free pages for every masjid. <a href="/new">Add yours in 10 seconds</a> · Prayer times are calculated; masjids set their own iqamah.</div></footer>
${scripts}</body></html>`;
}

// ---------- pages ----------
function homePage() {
  const recent = db.prepare('SELECT slug,name,city,country FROM masjids ORDER BY created DESC LIMIT 12').all();
  const total = db.prepare('SELECT COUNT(*) n FROM masjids').get().n;
  return page({
    title: 'Free website for your masjid',
    desc: 'Give any masjid a website, short link, map pin and prayer times in 10 seconds. Free.',
    url: SITE + '/',
    head: '<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">',
    body: `<header class="hero"><div class="wrap">
<h1>Your masjid online in 10 seconds</h1>
<p>Name, map pin, done. You get a page with prayer times, Jumu‘ah, a weekly schedule and a short link like <b>${esc(HOST)}/your-masjid</b>.</p>
<div class="row"><a class="btn big" href="/new">Create a masjid page</a></div>
<form class="search" action="/search"><input name="q" type="search" placeholder="Find a masjid by name or city" aria-label="Find a masjid"><button class="btn">Search</button></form>
</div></header>
<main class="wrap">
<section><div class="sechead"><h2>Masjids on the map</h2><button class="btn ghost" id="near">Near me</button></div><div id="worldmap" class="map tall"></div>
<p class="muted">${total.toLocaleString('en')} masjid${total === 1 ? '' : 's'} listed</p></section>
${recent.length ? `<section><h2>Recently added</h2><ul class="list">${recent.map(r => `<li><a href="/${r.slug}"><b>${esc(r.name)}</b><span>${esc([r.city, r.country].filter(Boolean).join(', '))}</span></a></li>`).join('')}</ul></section>` : ''}
</main>`,
    scripts: '<script src="/vendor/leaflet/leaflet.js"></script><script src="/static/home.js"></script>'
  });
}

function searchPage(q) {
  const like = '%' + q.replace(/[%_]/g, '') + '%';
  const rows = q ? db.prepare('SELECT slug,name,city,country FROM masjids WHERE name LIKE ? OR city LIKE ? OR country LIKE ? OR slug LIKE ? ORDER BY views DESC LIMIT 50').all(like, like, like, like) : [];
  return page({
    title: q ? `“${q}” – masjid search` : 'Search masjids',
    body: `<main class="wrap pad"><form class="search" action="/search"><input name="q" type="search" value="${esc(q)}" placeholder="Name or city" aria-label="Search"><button class="btn">Search</button></form>
<p class="muted">${rows.length} result${rows.length === 1 ? '' : 's'}</p>
<ul class="list">${rows.map(r => `<li><a href="/${r.slug}"><b>${esc(r.name)}</b><span>${esc([r.city, r.country].filter(Boolean).join(', '))}</span></a></li>`).join('')}</ul>
${q && !rows.length ? `<p>Not listed yet? <a href="/new">Add it in 10 seconds</a>.</p>` : ''}</main>`
  });
}

function masjidPage(row) {
  const m = JSON.parse(row.data);
  const { date, t } = timesFor(m, 0);
  const tomorrow = timesFor(m, 1).t;
  const isFriday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: m.tz }).format(new Date()) === 'Friday';
  const dateLong = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: m.tz }).format(new Date());
  let hijri = '';
  try { hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: m.tz }).format(new Date()); } catch { }
  const short = `${SITE}/${row.slug}`;
  const loc = [m.address, m.city, m.country].filter(Boolean).join(', ');
  const rows = PRAYERS.map(p => {
    return `<tr data-p="${p}"><th>${LABEL[p]}</th><td>${fmtTime(m, t[p])}</td><td>${p === 'sunrise' ? '' : iqamahText(m, p, t[p])}</td></tr>`;
  }).join('');
  const week = [...Array(7)].map((_, i) => {
    const d = timesFor(m, i);
    return `<tr><th>${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(d.date)}</th>${PRAYERS.map(p => `<td>${fmtTime(m, d.t[p])}</td>`).join('')}</tr>`;
  }).join('');
  const byDay = {};
  for (const s of m.schedule) (byDay[s.day] ||= []).push(s);
  const schedHtml = DAYS.filter(d => byDay[d]).map(d => `<div class="day"><h3>${d}</h3>${byDay[d].sort((a, b) => a.time.localeCompare(b.time)).map(s => `<div class="ev"><span>${esc(fmtHHMM(m, s.time))}</span>${esc(s.title)}</div>`).join('')}</div>`).join('');
  const nextData = JSON.stringify(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].flatMap(p => [[LABEL[p], t[p].getTime()], [LABEL[p], tomorrow[p].getTime()]]).sort((a, b) => a[1] - b[1]));
  const desc = `${m.name}${loc ? ', ' + loc : ''}. Prayer times, Jumu‘ah${m.jumuah.length ? ' ' + m.jumuah.map(j => fmtHHMM(m, j.time)).join(' & ') : ''}, schedule and directions.`;
  const ld = { '@context': 'https://schema.org', '@type': 'Mosque', name: m.name, url: short, address: loc || undefined, telephone: m.phone || undefined, geo: { '@type': 'GeoCoordinates', latitude: m.lat, longitude: m.lng } };
  return page({
    title: `${m.name}${m.city ? ' – ' + m.city : ''}`, desc, url: short,
    head: `<link rel="stylesheet" href="/vendor/leaflet/leaflet.css"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
    body: `<header class="hero mh"><div class="wrap">
<h1>${esc(m.name)}</h1>
${loc ? `<p class="loc">${esc(loc)}</p>` : ''}
<p class="next" id="next" data-times='${esc(nextData)}' data-tz="${esc(m.tz)}"></p>
</div></header>
<main class="wrap grid2">
<div>
${m.notice ? `<section class="notice"><h2>Notice</h2><p>${esc(m.notice).replace(/\n/g, '<br>')}</p></section>` : ''}
<section class="card"><div class="sechead"><h2>Prayer times</h2><span class="muted">${esc(dateLong)}${hijri ? ' · ' + esc(hijri) : ''}</span></div>
<table class="times"><thead><tr><th></th><th>Adhan</th><th>Iqamah</th></tr></thead><tbody>${rows}</tbody></table>
${m.jumuah.length ? `<div class="jumuah${isFriday ? ' today' : ''}"><h3>Jumu‘ah${isFriday ? ' today' : ''}</h3>${m.jumuah.map((j, i) => `<div><b>${esc(fmtHHMM(m, j.time))}</b>${j.note ? ' · ' + esc(j.note) : m.jumuah.length > 1 ? ` · ${['1st', '2nd', '3rd', '4th', '5th', '6th'][i]} khutbah` : ''}</div>`).join('')}</div>` : ''}
<details><summary>This week</summary><div class="scroll"><table class="week"><thead><tr><th></th>${PRAYERS.map(p => `<th>${LABEL[p]}</th>`).join('')}</tr></thead><tbody>${week}</tbody></table></div></details>
<p class="muted small">Calculated: ${esc(METHODS[m.method])}, Asr ${m.madhab === 'hanafi' ? 'Hanafi' : 'standard'}. Times in ${esc(m.tz)}.</p>
</section>
${schedHtml ? `<section class="card"><h2>Weekly schedule</h2><div class="sched">${schedHtml}</div></section>` : ''}
</div>
<aside>
<section class="card"><h2>Location</h2><div id="map" class="map" data-lat="${m.lat}" data-lng="${m.lng}" data-name="${esc(m.name)}"></div>
<div class="row"><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}" rel="noopener">Directions</a><a class="btn ghost" href="https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lng}#map=17/${m.lat}/${m.lng}" rel="noopener">OpenStreetMap</a></div></section>
<section class="card share"><h2>Share</h2>
<div class="sl"><code id="sl">${esc(short.replace(/^https?:\/\//, ''))}</code><button class="btn small" data-copy="${esc(short)}">Copy</button></div>
<div id="qr" data-url="${esc(short)}"></div>
<div class="row"><a class="btn ghost" href="https://wa.me/?text=${encodeURIComponent(m.name + ' – prayer times: ' + short)}" rel="noopener">WhatsApp</a><button class="btn ghost" id="dlqr">Download QR</button></div>
${m.links.length ? `<div class="links">${m.links.map(l => `<a href="/${row.slug}/${l.name}"><code>${esc(HOST)}/${row.slug}/${esc(l.name)}</code></a>`).join('')}</div>` : ''}
</section>
${m.phone || m.email || m.website || m.facilities.length ? `<section class="card"><h2>Contact</h2>
${m.phone ? `<p>Phone: <a href="tel:${esc(m.phone.replace(/[^\d+]/g, ''))}">${esc(m.phone)}</a></p>` : ''}
${m.email ? `<p>Email: <a href="mailto:${esc(m.email)}">${esc(m.email)}</a></p>` : ''}
${m.website ? `<p>Website: <a href="${esc(m.website)}" rel="noopener nofollow">${esc(m.website.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></p>` : ''}
${m.facilities.length ? `<div class="tags">${m.facilities.map(f => `<span>${esc(f)}</span>`).join('')}</div>` : ''}</section>` : ''}
<p class="small"><a href="/${row.slug}/edit">Manage this page</a></p>
</aside></main>`,
    scripts: '<script src="/vendor/leaflet/leaflet.js"></script><script src="/vendor/qrcode.js"></script><script src="/static/masjid.js"></script>'
  });
}

function formPage(row) {
  const editing = !!row;
  const data = editing ? { slug: row.slug, ...JSON.parse(row.data) } : null;
  return page({
    title: editing ? `Edit ${data.name}` : 'Add a masjid',
    head: '<link rel="stylesheet" href="/vendor/leaflet/leaflet.css"><meta name="robots" content="noindex">',
    body: `<main class="wrap pad narrow">
<div id="keybox" class="keybox" hidden></div>
<h1>${editing ? 'Edit ' + esc(data.name) : 'Add a masjid'}</h1>
${editing ? '<p class="muted">Changes go live as soon as you save.</p>' : '<p class="muted">Only the name and pin are needed. Everything else is optional and can be added later.</p>'}
<form id="f" novalidate>
<label for="name">Masjid name</label><input id="name" name="name" required maxlength="100" placeholder="e.g. Masjid Al-Noor" autocomplete="off">
<label for="place">Find the location</label>
<div class="row nowrap"><input id="place" placeholder="Search an address or area" autocomplete="off"><button type="button" class="btn ghost" id="locate">Use my location</button></div>
<ul id="placeres" class="placeres" hidden></ul>
<div id="pickmap" class="map tall"></div>
<p class="muted small" id="pinhint">Tap the map to drop the pin on the masjid. Drag it to adjust.</p>
<label for="slug">Short link</label>
<div class="prefix"><span>${esc(HOST)}/</span><input id="slug" ${editing ? 'disabled' : ''} maxlength="40" autocomplete="off" placeholder="al-noor-london"></div>
<p class="muted small" id="slugmsg"></p>
<label for="jum0">Jumu‘ah time</label>
<div id="jumuah"></div><button type="button" class="btn ghost small" id="addjum">+ Another Jumu‘ah</button>

<details ${editing ? 'open' : ''}><summary>Iqamah times</summary>
<p class="muted small">Type a fixed time like 13:30, or minutes after adhan like +10. Leave blank to hide.</p>
<div class="iq">${['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map(p => `<label>${LABEL[p]}<input name="iq_${p}" placeholder="+10 or 13:30" maxlength="5"></label>`).join('')}</div>
</details>
<details><summary>Calculation settings</summary>
<label for="method">Method</label><select id="method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
<label for="madhab">Asr</label><select id="madhab"><option value="shafi">Standard (Shafi‘i, Maliki, Hanbali)</option><option value="hanafi">Hanafi</option></select>
<label for="tz">Time zone</label><select id="tz"></select>
<label class="check"><input type="checkbox" id="h12"> Show 12-hour times (1:30 PM)</label>
</details>
<details ${editing ? 'open' : ''}><summary>Weekly schedule</summary><div id="sched"></div><button type="button" class="btn ghost small" id="addsched">+ Add class or event</button></details>
<details ${editing ? 'open' : ''}><summary>Notice board</summary><textarea id="notice" maxlength="600" rows="3" placeholder="e.g. Eid salah at 8:00 AM in the main hall"></textarea></details>
<details><summary>Extra short links</summary><p class="muted small">Donation pages, livestreams, forms. Example: <b>${esc(HOST)}/${editing ? esc(data.slug) : 'your-masjid'}/donate</b></p><div id="links"></div><button type="button" class="btn ghost small" id="addlink">+ Add link</button></details>
<details><summary>Contact and facilities</summary>
<label for="phone">Phone</label><input id="phone" type="tel" maxlength="40">
<label for="email">Email</label><input id="email" type="email" maxlength="100">
<label for="website">Website</label><input id="website" maxlength="200" placeholder="https://">
<label for="facilities">Facilities</label><input id="facilities" maxlength="400" placeholder="Sisters area, Parking, Wudu, Wheelchair access">
<label for="address">Street address</label><input id="address" maxlength="200">
<div class="row"><div class="grow"><label for="city">City</label><input id="city" maxlength="80"></div><div class="grow"><label for="country">Country</label><input id="country" maxlength="80"></div></div>
</details>
<p class="err" id="err" role="alert"></p>
<button class="btn big full" id="save">${editing ? 'Save changes' : 'Create page'}</button>
</form>
${editing ? '<div id="locked" class="card" hidden><h2>Edit link needed</h2><p>Open the secret edit link you got when this page was created. Lost it? Contact the site admin.</p></div>' : ''}
</main>
<script id="data" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
    scripts: '<script src="/vendor/leaflet/leaflet.js"></script><script src="/static/form.js"></script>'
  });
}

// ---------- http ----------
const STATIC = {
  '/static/style.css': [path.join(__dirname, 'public/style.css'), 'text/css'],
  '/static/home.js': [path.join(__dirname, 'public/home.js'), 'text/javascript'],
  '/static/masjid.js': [path.join(__dirname, 'public/masjid.js'), 'text/javascript'],
  '/static/form.js': [path.join(__dirname, 'public/form.js'), 'text/javascript'],
  '/vendor/qrcode.js': [require.resolve('qrcode-generator'), 'text/javascript'],
  '/vendor/leaflet/leaflet.js': [require.resolve('leaflet/dist/leaflet.js'), 'text/javascript'],
  '/vendor/leaflet/leaflet.css': [require.resolve('leaflet/dist/leaflet.css'), 'text/css'],
};
const LEAFLET_IMG = path.dirname(require.resolve('leaflet/dist/leaflet.css')) + '/images/';

function send(res, code, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', ...extra });
  res.end(body);
}
const json = (res, code, obj) => send(res, code, JSON.stringify(obj), 'application/json');
function readBody(req) {
  return new Promise((ok, fail) => {
    let s = ''; req.on('data', c => { s += c; if (s.length > 100000) { fail(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { fail(e); } });
  });
}
const notFound = res => send(res, 404, page({ title: 'Not found', body: '<main class="wrap pad"><h1>Not found</h1><p>This masjid page doesn’t exist yet. <a href="/new">Create it</a>.</p></main>' }));

// simple per-IP limit on page creation
const hits = new Map();
function limited(ip) {
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 3600e3);
  arr.push(now); hits.set(ip, arr); return arr.length > 10;
}
function getRow(slug) { return db.prepare('SELECT * FROM masjids WHERE slug=?').get(slug); }
function authed(req, row) {
  const k = req.headers['x-edit-key'];
  return typeof k === 'string' && k.length > 10 && crypto.timingSafeEqual(Buffer.from(sha(k)), Buffer.from(row.key_hash));
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const p = decodeURIComponent(u.pathname).replace(/\/+$/, '') || '/';
    const parts = p.split('/').filter(Boolean);

    if (STATIC[p]) {
      const [file, type] = STATIC[p];
      return send(res, 200, fs.readFileSync(file), type, { 'Cache-Control': 'public, max-age=3600' });
    }
    if (p.startsWith('/vendor/leaflet/images/')) {
      const f = path.basename(p);
      if (/^[\w-]+\.png$/.test(f) && fs.existsSync(LEAFLET_IMG + f)) return send(res, 200, fs.readFileSync(LEAFLET_IMG + f), 'image/png', { 'Cache-Control': 'public, max-age=86400' });
      return notFound(res);
    }
    if (p === '/robots.txt') return send(res, 200, `User-agent: *\nDisallow: /api/\nSitemap: ${SITE}/sitemap.xml\n`, 'text/plain');
    if (p === '/sitemap.xml') {
      const rows = db.prepare('SELECT slug,updated FROM masjids').all();
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows.map(r => `<url><loc>${SITE}/${r.slug}</loc><lastmod>${new Date(r.updated).toISOString().slice(0, 10)}</lastmod></url>`).join('')}</urlset>`, 'application/xml');
    }

    // API
    if (p === '/api/all' && req.method === 'GET') {
      return json(res, 200, db.prepare('SELECT slug,name,city,lat,lng FROM masjids LIMIT 20000').all().map(r => [r.slug, r.name, r.city, r.lat, r.lng]));
    }
    if (p === '/api/slug' && req.method === 'GET') {
      const s = (u.searchParams.get('s') || '').toLowerCase();
      const ok = SLUG_RE.test(s) && !RESERVED.has(s) && !getRow(s);
      return json(res, 200, { ok });
    }
    if (p === '/api/masjids' && req.method === 'POST') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return json(res, 429, { error: 'Too many new pages from your connection. Try again in an hour.' });
      const b = await readBody(req);
      const { error, m } = sanitize(b);
      if (error) return json(res, 400, { error });
      const slug = cleanStr(b.slug, 40).toLowerCase();
      if (!SLUG_RE.test(slug) || RESERVED.has(slug)) return json(res, 400, { error: 'Short link: 3–40 lowercase letters, numbers or hyphens.' });
      if (getRow(slug)) return json(res, 409, { error: `${HOST}/${slug} is taken. Try another.` });
      const key = crypto.randomBytes(18).toString('base64url');
      const now = Date.now();
      db.prepare('INSERT INTO masjids(slug,name,city,country,lat,lng,data,key_hash,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(slug, m.name, m.city, m.country, m.lat, m.lng, JSON.stringify(m), sha(key), now, now);
      return json(res, 201, { slug, key });
    }
    if (parts[0] === 'api' && parts[1] === 'masjids' && parts[2] && (req.method === 'PUT' || req.method === 'DELETE')) {
      const row = getRow(parts[2]);
      if (!row) return json(res, 404, { error: 'Not found' });
      if (!authed(req, row)) return json(res, 403, { error: 'This edit link is not valid.' });
      if (req.method === 'DELETE') { db.prepare('DELETE FROM masjids WHERE slug=?').run(row.slug); return json(res, 200, { ok: true }); }
      const b = await readBody(req);
      const { error, m } = sanitize(b, JSON.parse(row.data));
      if (error) return json(res, 400, { error });
      db.prepare('UPDATE masjids SET name=?,city=?,country=?,lat=?,lng=?,data=?,updated=? WHERE slug=?')
        .run(m.name, m.city, m.country, m.lat, m.lng, JSON.stringify(m), Date.now(), row.slug);
      return json(res, 200, { ok: true });
    }
    if (parts[0] === 'api') return json(res, 404, { error: 'Not found' });

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
    if (p === '/') return send(res, 200, homePage());
    if (p === '/new') return send(res, 200, formPage(null));
    if (p === '/search') return send(res, 200, searchPage(cleanStr(u.searchParams.get('q') || '', 80)));

    const row = parts[0] && getRow(parts[0].toLowerCase());
    if (!row) return notFound(res);
    if (parts.length === 1) {
      if (parts[0] !== row.slug || u.pathname !== '/' + row.slug) return send(res, 301, '', 'text/plain', { Location: '/' + row.slug });
      db.prepare('UPDATE masjids SET views=views+1 WHERE slug=?').run(row.slug);
      return send(res, 200, masjidPage(row), undefined, { 'Cache-Control': 'no-cache' });
    }
    if (parts.length === 2 && parts[1] === 'edit') return send(res, 200, formPage(row));
    if (parts.length === 2) {
      const m = JSON.parse(row.data), l = m.links.find(x => x.name === parts[1].toLowerCase());
      if (!l) return notFound(res);
      l.clicks = (l.clicks || 0) + 1;
      db.prepare('UPDATE masjids SET data=? WHERE slug=?').run(JSON.stringify(m), row.slug);
      return send(res, 302, '', 'text/plain', { Location: l.url, 'Cache-Control': 'no-store' });
    }
    return notFound(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong. Please try again.' });
  }
});
server.listen(PORT, () => console.log(`Masjid pages running at ${SITE}`));
// close the database cleanly when the host restarts or redeploys
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
