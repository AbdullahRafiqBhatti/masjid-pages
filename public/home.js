{
const el = document.getElementById('worldmap');
const map = L.map(el, { scrollWheelZoom: false }).setView([25, 20], 2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
fetch('/api/all').then(r => r.json()).then(rows => {
  const pts = rows.map(([slug, name, city, lat, lng]) => {
    L.marker([lat, lng]).addTo(map).bindPopup(`<a href="/${encodeURIComponent(slug)}"><b>${esc(name)}</b></a><br>${esc(city)}`);
    return [lat, lng];
  });
  if (pts.length) map.fitBounds(pts, { maxZoom: 12, padding: [30, 30] });
});
document.getElementById('near').onclick = () => {
  navigator.geolocation?.getCurrentPosition(p => map.setView([p.coords.latitude, p.coords.longitude], 13), () => alert('Location is turned off for this site.'));
};
}
