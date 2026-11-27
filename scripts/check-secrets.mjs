// Fails if anything secret-looking is present in browser-facing sources or the build output.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['index.html', 'login.html', 'admin.html', 'screen.html', 'assets', 'shared', 'public', 'dist'].filter(existsSync);
const patterns = [/SUPABASE_SERVICE_ROLE_KEY/, /service_role/i, /sb_secret_[A-Za-z0-9]/, /eyJhbGciOi[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, /CLOUDCONVERT_API_KEY/, /GOTENBERG_PASSWORD/, /SMTP_PASS/i];
const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p]);
const hits = [];
for (const file of roots.flatMap(walk)) {
  if (/\.(png|jpe?g|webp|ico|woff2?)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const re of patterns) if (re.test(text)) hits.push(`${file}: ${re}`);
}
if (hits.length) {
  console.error('Possible secrets found in browser-facing files:\n' + hits.join('\n'));
  process.exit(1);
}
console.log(`No secrets found in ${roots.join(', ')}.`);
