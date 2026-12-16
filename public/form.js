{
const $ = id => document.getElementById(id);
const data = JSON.parse($('data').textContent);
const editing = !!data;
const f = $('f');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ----- edit key -----
let key = '';
if (editing) {
  const h = new URLSearchParams(location.hash.slice(1));
  key = h.get('key') || '';
  try { if (key) localStorage.setItem('mkey:' + data.slug, key); else key = localStorage.getItem('mkey:' + data.slug) || ''; } catch { }
  if (!key) { f.hidden = true; $('locked').hidden = false; }
  if (h.has('new') && key) {
    const page = location.origin + '/' + data.slug, edit = location.origin + '/' + data.slug + '/edit#key=' + key;
    const kb = $('keybox'); kb.hidden = false;
    kb.innerHTML = `<h2>Your page is live</h2><p><a href="/${esc(data.slug)}" style="color:#fff;font-weight:700">${esc(page.replace(/^https?:\/\//, ''))}</a></p>
<p><b>Save this secret edit link.</b> Anyone with it can change the page, and it is the only way back in.</p><code>${esc(edit)}</code>
<button type="button" class="btn small" id="cpkey">Copy edit link</button>`;
    $('cpkey').onclick = () => navigator.clipboard.writeText(edit).then(() => $('cpkey').textContent = 'Copied');
    history.replaceState(null, '', location.pathname + '#key=' + key);
  }
}

// ----- time zone + method -----
const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [myTz];
if (!zones.includes(myTz)) zones.unshift(myTz);
$('tz').innerHTML = zones.map(z => `<option>${esc(z)}</option>`).join('');
function methodFor(tz) {
  const t = { 'America/': 'NorthAmerica', 'Asia/Karachi': 'Karachi', 'Asia/Kolkata': 'Karachi', 'Asia/Calcutta': 'Karachi', 'Asia/Dhaka': 'Karachi', 'Asia/Kabul': 'Karachi',
    'Asia/Riyadh': 'UmmAlQura', 'Asia/Aden': 'UmmAlQura', 'Africa/Cairo': 'Egyptian', 'Africa/Khartoum': 'Egyptian', 'Europe/Istanbul': 'Turkey', 'Asia/Dubai': 'Dubai', 'Asia/Muscat': 'Dubai',
    'Asia/Qatar': 'Qatar', 'Asia/Bahrain': 'Qatar', 'Asia/Kuwait': 'Kuwait', 'Asia/Singapore': 'Singapore', 'Asia/Kuala_Lumpur': 'Singapore', 'Asia/Jakarta': 'Singapore',
    'Asia/Tehran': 'Tehran', 'Europe/London': 'MoonsightingCommittee' };
  for (const k in t) if (tz.startsWith(k)) return t[k];
  return 'MuslimWorldLeague';
}
const hanafiZones = /Karachi|Kolkata|Calcutta|Dhaka|Kabul|Istanbul|Tashkent|Dushanbe|Bishkek|Almaty/;

// ----- repeating rows -----
const DAYS = ['Daily', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function rep(box, html) {
  const d = document.createElement('div'); d.className = 'rep';
  d.innerHTML = html + '<button type="button" class="btn ghost x" aria-label="Remove">✕</button>';
  d.lastChild.onclick = () => d.remove();
  $(box).append(d); return d;
}
const addJum = (j = {}) => rep('jumuah', `<input type="time" class="jt" value="${esc(j.time)}" aria-label="Jumuah time"><input class="jn" maxlength="80" placeholder="Note, e.g. English khutbah" value="${esc(j.note)}">`);
const addSched = (s = {}) => rep('sched', `<select class="sd" aria-label="Day">${DAYS.map(d => `<option${d === s.day ? ' selected' : ''}>${d}</option>`).join('')}</select><input type="time" class="st" value="${esc(s.time)}" aria-label="Time"><input class="sn" maxlength="100" placeholder="e.g. Tafsir class" value="${esc(s.title)}">`);
const addLink = (l = {}) => rep('links', `<input class="ln" maxlength="30" placeholder="donate" value="${esc(l.name)}" aria-label="Link name"><input class="lu" maxlength="1000" placeholder="https://…" value="${esc(l.url)}" aria-label="Destination URL">${l.clicks ? `<span class="muted small">${l.clicks} taps</span>` : ''}`);
$('addjum').onclick = () => addJum().querySelector('input').focus();
$('addsched').onclick = () => addSched().querySelector('input').focus();
$('addlink').onclick = () => addLink().querySelector('input').focus();

// ----- map -----
const map = L.map('pickmap').setView([24, 20], 2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
let marker = null;
function setPin(lat, lng, zoom, reverse = true) {
  if (marker) marker.setLatLng([lat, lng]);
  else { marker = L.marker([lat, lng], { draggable: true }).addTo(map); marker.on('dragend', () => { const p = marker.getLatLng(); setPin(p.lat, p.lng); }); }
  if (zoom) map.setView([lat, lng], zoom);
  $('pinhint').textContent = 'Pin set. Drag it to adjust.';
  if (reverse) reverseGeocode(lat, lng);
  checkTz(lng);
}
map.on('click', e => setPin(e.latlng.lat, e.latlng.lng, Math.max(map.getZoom(), 16)));
$('locate').onclick = () => navigator.geolocation?.getCurrentPosition(
  p => setPin(p.coords.latitude, p.coords.longitude, 17),
  () => { $('err').textContent = 'Location is blocked. Search the address instead.'; });

// address search (OpenStreetMap Nominatim)
let gt;
$('place').addEventListener('input', () => { clearTimeout(gt); gt = setTimeout(search, 600); });
$('place').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(gt); search(); } });
async function search() {
  const q = $('place').value.trim(), ul = $('placeres');
  if (q.length < 3) { ul.hidden = true; return; }
  try {
    const r = await (await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=' + encodeURIComponent(q))).json();
    ul.innerHTML = r.map((x, i) => `<li><button type="button" data-i="${i}">${esc(x.display_name)}</button></li>`).join('') || '<li class="muted" style="padding:10px 14px">No match. Zoom the map and tap instead.</li>';
    ul.hidden = false;
    ul.onclick = e => { const b = e.target.closest('button'); if (!b) return; const x = r[b.dataset.i]; ul.hidden = true; setPin(+x.lat, +x.lon, 17); };
  } catch { }
}
const touched = new Set();
['address', 'city', 'country'].forEach(id => $(id).addEventListener('input', () => touched.add(id)));
async function reverseGeocode(lat, lng) {
  try {
    const r = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`)).json();
    const a = r.address || {};
    const fill = { address: [a.house_number, a.road].filter(Boolean).join(' '), city: a.city || a.town || a.village || a.suburb || a.county || '', country: a.country || '' };
    for (const k in fill) if (!touched.has(k)) $(k).value = fill[k];
  } catch { }
}
// warn when the pin is far from the chosen time zone
function checkTz(lng) {
  const tz = $('tz').value;
  const off = -new Date(new Date().toLocaleString('en-US', { timeZone: 'UTC' }) - new Date(new Date().toLocaleString('en-US', { timeZone: tz }))) / 36e5;
  if (Math.abs(off - lng / 15) > 2.5) {
    $('tz').closest('details').open = true;
    $('pinhint').textContent = `Pin set. Check the time zone below: ${tz} looks far from this location.`;
  }
}
$('tz').addEventListener('change', () => { if (!editing) $('method').value = methodFor($('tz').value); });

// ----- slug -----
const slugify = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
let slugTouched = false, st;
$('slug').addEventListener('input', () => { slugTouched = true; $('slug').value = $('slug').value.toLowerCase().replace(/[^a-z0-9-]/g, ''); checkSlug(); });
$('name').addEventListener('input', () => { if (!editing && !slugTouched) { $('slug').value = slugify($('name').value); checkSlug(); } });
function checkSlug() {
  clearTimeout(st);
  const s = $('slug').value;
  if (!s) { $('slugmsg').textContent = ''; return; }
  st = setTimeout(async () => {
    const { ok } = await (await fetch('/api/slug?s=' + encodeURIComponent(s))).json();
    $('slugmsg').textContent = ok ? `✓ ${location.host}/${s} is free` : `${location.host}/${s} is taken or not allowed. Try adding the city.`;
    $('slugmsg').style.color = ok ? '' : 'var(--acc)';
  }, 300);
}

// ----- fill -----
if (editing) {
  $('name').value = data.name; $('slug').value = data.slug;
  for (const k of ['address', 'city', 'country', 'phone', 'email', 'website', 'notice', 'method', 'madhab']) $(k).value = data[k] || '';
  $('tz').value = data.tz; $('h12').checked = !!data.h12;
  $('facilities').value = (data.facilities || []).join(', ');
  for (const p in data.iqamah || {}) f.elements['iq_' + p].value = data.iqamah[p];
  (data.jumuah.length ? data.jumuah : [{}]).forEach(addJum);
  data.schedule.forEach(addSched); data.links.forEach(addLink);
  setPin(data.lat, data.lng, 17, false);
  ['address', 'city', 'country'].forEach(k => touched.add(k));
} else {
  $('tz').value = myTz; $('method').value = methodFor(myTz);
  $('madhab').value = hanafiZones.test(myTz) ? 'hanafi' : 'shafi';
  $('h12').checked = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 === true;
  addJum({ time: '13:30' });
}

// ----- save -----
f.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('err'); err.textContent = '';
  if ($('name').value.trim().length < 3) { err.textContent = 'Enter the masjid name.'; $('name').focus(); return; }
  if (!marker) { err.textContent = 'Drop a pin on the map: search the address, use your location, or tap the map.'; return; }
  if (!editing && !$('slug').value) $('slug').value = slugify($('name').value);
  const p = marker.getLatLng(), q = s => [...f.querySelectorAll(s)];
  const body = {
    name: $('name').value, slug: $('slug').value, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6),
    address: $('address').value, city: $('city').value, country: $('country').value,
    tz: $('tz').value, method: $('method').value, madhab: $('madhab').value, h12: $('h12').checked,
    iqamah: Object.fromEntries(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map(k => [k, f.elements['iq_' + k].value.trim()])),
    jumuah: q('#jumuah .rep').map(r => ({ time: r.querySelector('.jt').value, note: r.querySelector('.jn').value })),
    schedule: q('#sched .rep').map(r => ({ day: r.querySelector('.sd').value, time: r.querySelector('.st').value, title: r.querySelector('.sn').value })),
    links: q('#links .rep').map(r => ({ name: r.querySelector('.ln').value, url: r.querySelector('.lu').value })),
    notice: $('notice').value, phone: $('phone').value, email: $('email').value, website: $('website').value,
    facilities: $('facilities').value.split(',').map(s => s.trim()).filter(Boolean)
  };
  const btn = $('save'); btn.disabled = true;
  try {
    const r = await fetch(editing ? '/api/masjids/' + data.slug : '/api/masjids', {
      method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Edit-Key': key }, body: JSON.stringify(body)
    });
    const j = await r.json();
    if (!r.ok) { err.textContent = j.error || 'Could not save.'; return; }
    if (editing) location.href = '/' + data.slug;
    else {
      try { localStorage.setItem('mkey:' + j.slug, j.key); } catch { }
      location.href = `/${j.slug}/edit#new&key=${j.key}`;
    }
  } catch { err.textContent = 'No connection. Try again.'; }
  finally { btn.disabled = false; }
});
}
