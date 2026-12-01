# Running the portal on an NBTE server: step by step

This guide moves the portal from Render/Netlify onto a server that NBTE controls. Follow the steps in order. Each step says **what to type** and **what you should see**. Commands go in the server's terminal (SSH). Text like `slides.nbte.gov.ng` is an example: replace it with your real values.

---

## 0. Decide two things first

**A. Where will the database and logins live (Supabase)?**

| Option | Choose it when | Internet needed? |
|---|---|---|
| **Supabase Cloud** (recommended to start) | The server has internet access. Free tier to start, about US$25/month for Pro (daily backups). | Yes, the server and screens must reach `*.supabase.co`. |
| **Self-hosted Supabase** on an NBTE server | The portal must run only on the NBTE network (intranet), or data must stay on NBTE hardware. | No, but ICT maintains more software (Docker, updates, backups). |

**B. What address will people use?** For example `https://slides.nbte.gov.ng`. You need:
- a DNS record pointing that name to the server's IP address (ask whoever manages `nbte.gov.ng`), and
- for HTTPS certificates through Let's Encrypt, port 80 and 443 reachable from the internet. For an intranet-only site, use an internal certificate from NBTE ICT instead; see §6.

## 1. Server requirements
- **Operating system:** Ubuntu Server 22.04 or 24.04 LTS (recommended). Other Linux distributions work with equivalent commands.
- **Portal only:** 2 vCPU, 2 GB RAM, 20 GB disk.
- **With the document converter:** 4 GB RAM.
- **With self-hosted Supabase as well:** 4 vCPU, 8 GB RAM, 80 GB+ disk. Media files are stored here, so size the disk to your photos and videos.
- An account with `sudo` rights.

## 2. Install the software (one time)
```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install git nginx curl ufw
# Node.js 22 (LTS)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
node -v        # should print v22.x
```
Firewall: allow SSH and web traffic only:
```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

## 3. Get the portal code
```bash
sudo adduser --system --group --home /opt/nbte-portal nbte
sudo git clone https://github.com/AbuAmra1984/nbte-slide-show-portal /opt/nbte-portal
sudo chown -R nbte:nbte /opt/nbte-portal
cd /opt/nbte-portal
sudo -u nbte npm ci --no-audit --no-fund
sudo -u nbte npm run build
```
✅ You should see `✓ built in …`. A new `dist/` folder now holds the website.

> **Private repository?** If you make the GitHub repository private, create a read-only deploy key or token and clone with it, or copy the project zip to the server and unzip it into `/opt/nbte-portal`.

## 4. Set up Supabase (database, logins, file storage)

### Option A: Supabase Cloud
1. Go to **supabase.com** → **New project**. Choose a strong database password and the region closest to Nigeria, e.g. *West EU (London)*.
2. **SQL Editor → New query:** paste and run each file, in this order:
   1. `supabase/migrations/20261127000100_core_schema.sql`
   2. `supabase/migrations/20261127000200_security.sql`
   3. `supabase/migrations/20261127000300_private_media_storage.sql`

   ✅ Each shows “Success. No rows returned”.
3. **Authentication → Sign In / Providers →** turn **off** “Allow new users to sign up”.
4. **Authentication → URL Configuration:**
   - Site URL: `https://slides.nbte.gov.ng`
   - Redirect URLs: add `https://slides.nbte.gov.ng/login`, `https://slides.nbte.gov.ng/login?mode=setup` and `https://slides.nbte.gov.ng/login?mode=reset`
5. **Authentication → Emails → SMTP Settings:** enter NBTE's mail server, so invitations come from an NBTE address.
6. **Project Settings → API:** keep this page open for step 5. You'll need the **Project URL**, the **publishable (anon) key** and the **service_role (secret) key**.

### Option B: Self-hosted Supabase (intranet)
1. Install Docker: `curl -fsSL https://get.docker.com | sudo sh`
2. Follow the official guide at **supabase.com/docs/guides/self-hosting/docker**:
   ```bash
   git clone --depth 1 https://github.com/supabase/supabase
   cd supabase/docker && cp .env.example .env
   ```
   In that `.env`, **change every secret**: `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `DASHBOARD_PASSWORD`. Set `SITE_URL` and `API_EXTERNAL_URL`, and the `SMTP_*` values for NBTE mail. Then:
   ```bash
   sudo docker compose up -d
   ```
3. Give Supabase its own HTTPS address, e.g. `https://db-slides.nbte.gov.ng`, with an Nginx site pointing to port 8000 (same pattern as §6).
4. Open the Supabase Studio dashboard and do steps A2–A5 above there.
5. Your **Project URL** is `https://db-slides.nbte.gov.ng`. The keys are the `ANON_KEY` and `SERVICE_ROLE_KEY` you set.
6. Back up the Docker volumes (database and storage) every night.

## 5. Configure the portal
```bash
cd /opt/nbte-portal
sudo -u nbte cp .env.example .env
sudo -u nbte nano .env
```
Fill in:
```ini
SUPABASE_URL=https://your-project.supabase.co        # or https://db-slides.nbte.gov.ng
SUPABASE_PUBLISHABLE_KEY=<publishable / anon key>
SUPABASE_SERVICE_ROLE_KEY=<service_role key>          # SECRET – never share or commit
SITE_URL=https://slides.nbte.gov.ng                   # no trailing slash
ALLOWED_UPLOAD_MB=50
MAX_VIDEO_SECONDS=180
PORT=3000
```
Save (Ctrl+O, Enter, Ctrl+X), then lock the file:
```bash
sudo chmod 600 /opt/nbte-portal/.env && sudo chown nbte:nbte /opt/nbte-portal/.env
```

**Test run:**
```bash
cd /opt/nbte-portal && sudo -u nbte npm start
```
✅ You should see `NBTE Slide Show Portal listening on http://127.0.0.1:3000`. In a second terminal, run `curl http://127.0.0.1:3000/healthz`; it should print `ok`. Press **Ctrl+C** to stop the test.

## 6. Run it permanently and publish it on HTTPS
**Keep it running (systemd):**
```bash
sudo cp /opt/nbte-portal/deploy/nbte-portal.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now nbte-portal
sudo systemctl status nbte-portal     # should say "active (running)"
```
**Nginx (the public entry point):**
```bash
sudo cp /opt/nbte-portal/deploy/nginx-nbte-portal.conf /etc/nginx/sites-available/nbte-portal
sudo nano /etc/nginx/sites-available/nbte-portal          # replace slides.nbte.gov.ng with your host name
sudo ln -s /etc/nginx/sites-available/nbte-portal /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx              # must say "syntax is ok"
```
**HTTPS certificate:**
- *Internet-facing:*
  ```bash
  sudo apt -y install certbot python3-certbot-nginx
  sudo certbot --nginx -d slides.nbte.gov.ng
  ```
  Certbot renews the certificate automatically.
- *Intranet only:* ask NBTE ICT for a certificate and key for the host name. Add a `listen 443 ssl;` block with `ssl_certificate` and `ssl_certificate_key` lines to the Nginx file.

✅ Open `https://slides.nbte.gov.ng` in a browser. You should see the NBTE landing page.

## 7. Create the first Super Administrator
1. Supabase → **Authentication → Users → Invite user**. Enter the Super Administrator's email.
2. **SQL Editor:** open `scripts/bootstrap-super-admin.sql`, change the email in **both** places, and run it.
3. The Super Administrator opens the invitation email, sets a password at `https://slides.nbte.gov.ng/login`, then invites the rest of the staff from **Admin → Users**.

## 8. Word/PowerPoint conversion (optional but recommended)
On the same server (needs Docker, see 4B.1):
```bash
cd /opt/nbte-portal
sudo docker compose -f deploy/docker-compose.gotenberg.yml up -d
```
Add to `.env`:
```ini
CONVERTER_PROVIDER=gotenberg
GOTENBERG_URL=http://127.0.0.1:3001
```
Then run `sudo systemctl restart nbte-portal`. The converter is only reachable from the server itself, and no documents leave NBTE.

## 9. Set up the smart screens
- On each screen's browser (Chrome or Edge), open `https://slides.nbte.gov.ng/screen` and press **F** for full screen.
- For a TV stick or mini-PC, start the browser in **kiosk mode** at boot, for example:
  ```bash
  chromium --kiosk --autoplay-policy=no-user-gesture-required https://slides.nbte.gov.ng/screen
  ```
- Turn off the device's sleep and screensaver.

## 10. Day-to-day operation
| Task | Command |
|---|---|
| Is it running? | `sudo systemctl status nbte-portal` |
| See the log | `sudo journalctl -u nbte-portal -f` |
| Restart | `sudo systemctl restart nbte-portal` |
| Update to the latest code | `sudo -u nbte bash /opt/nbte-portal/deploy/update.sh` then `sudo systemctl restart nbte-portal` |
| Roll back an update | `update.sh` prints the exact rollback command each time it runs |
| Change settings | edit `/opt/nbte-portal/.env` then `sudo systemctl restart nbte-portal` |

**Backups:**
- *Supabase Cloud Pro:* daily backups are automatic.
- *Self-hosted:* back up the Supabase Docker volumes and `/opt/nbte-portal/.env` every night to another machine.

## 11. Demo-only mode on the server (no Supabase)
To host the sample-data demo on an NBTE server instead of Render:
```bash
cd /opt/nbte-portal
sudo -u nbte npm run demo:site
sudo -u nbte env STATIC_DIR=dist-demo PORT=3000 node server/index.mjs
```

## 12. Troubleshooting
| Problem | Check |
|---|---|
| `502 Bad Gateway` | The portal isn't running: `sudo systemctl status nbte-portal`, then read the log. |
| Page loads but sign-in says “not connected to its database” | `SUPABASE_URL` or `SUPABASE_PUBLISHABLE_KEY` in `.env` is missing or wrong. Restart after fixing. |
| “The portal is not fully configured yet” | `SUPABASE_SERVICE_ROLE_KEY` is missing. |
| Invitation link goes to the wrong site or “can't be used” | Supabase **Site URL** and **Redirect URLs** must use your real address (§4.A4). `SITE_URL` in `.env` must match. |
| Images and videos don't load on screens | The screens can't reach the Supabase address. Check the firewall/proxy allows it. A self-hosted Supabase URL must be HTTPS and reachable from the screens. |
| Office files stay “Processing” | `sudo docker ps` should show gotenberg running. Check `CONVERTER_PROVIDER` and `GOTENBERG_URL`, then restart. |
| Uploads fail at a certain size | The Supabase storage limit must match `ALLOWED_UPLOAD_MB` (README §5). |

The full security model, database migrations and the rollback procedure are described in `README.md` and `docs/MIGRATION_AND_ROLLBACK.md`.
