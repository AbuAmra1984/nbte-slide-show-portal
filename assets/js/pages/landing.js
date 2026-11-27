import { icon } from '../lib/icons.js';
import { lagosParts } from '../../../shared/schedule.js';

const time = document.getElementById('l-time');
const date = document.getElementById('l-date');
document.getElementById('year').textContent = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Lagos', year: 'numeric' }).format(new Date());
function tick() {
  const p = lagosParts();
  time.textContent = p.time.toUpperCase();
  date.textContent = `${p.weekday}, ${p.date} · WAT`;
}
tick();
setInterval(tick, 1000);

document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
