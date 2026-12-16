{
// live "next prayer" countdown + highlight
const n = document.getElementById('next');
const times = JSON.parse(n.dataset.times);
const fmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: n.dataset.tz });
function tick() {
  const now = Date.now(), nx = times.find(t => t[1] > now);
  if (!nx) return;
  const mins = Math.ceil((nx[1] - now) / 60000), h = Math.floor(mins / 60), m = mins % 60;
  n.innerHTML = '';
  const b = document.createElement('b'); b.textContent = nx[0]; n.append(b, ` in ${h ? h + 'h ' : ''}${m}m · ${fmt.format(nx[1])}`);
  document.querySelectorAll('.times tr').forEach(r => r.classList.toggle('on', r.dataset.p === nx[0].toLowerCase()));
}
tick(); setInterval(tick, 30000);

// map
const el = document.getElementById('map');
const ll = [+el.dataset.lat, +el.dataset.lng];
const map = L.map(el, { scrollWheelZoom: false }).setView(ll, 16);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
L.marker(ll).addTo(map);

// QR + copy
const q = document.getElementById('qr'), qr = qrcode(0, 'M');
qr.addData(q.dataset.url); qr.make();
q.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
document.getElementById('dlqr').onclick = () => {
  const a = document.createElement('a');
  a.href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.createSvgTag({ cellSize: 12, margin: 4 }));
  a.download = location.pathname.slice(1) + '-qr.svg'; a.click();
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; setTimeout(() => b.textContent = 'Copy', 1500); } catch { }
});
}
