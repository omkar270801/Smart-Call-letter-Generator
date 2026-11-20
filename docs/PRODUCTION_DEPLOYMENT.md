# Linux VM production deployment

This guide deploys the application on Ubuntu 24.04 with PostgreSQL, Node.js,
Nginx, TLS, and systemd. The same layout works on a recent Debian release with
equivalent package names. Replace `letters.example.com`, database values, and
repository paths with your own values.

## 1. Prepare the VM and network

Use a supported 64-bit Linux VM with a DNS name pointing to its public IP.
Allow inbound SSH only from administrator IPs, and allow inbound TCP 80/443
for web traffic. Do not expose TCP 5000 or PostgreSQL TCP 5432 to the public
internet. Restrict PostgreSQL to localhost when it runs on this VM, or to the
application VM's private address when it is on a separate host.

Install system packages:

```bash
sudo apt update
sudo apt install -y ca-certificates curl git nginx postgresql \
  libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
  libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
  libgbm1 libasound2t64 fonts-liberation
```

Install Node.js 24 LTS from the official NodeSource packages, then confirm the
versions. The application requires Node.js 22.12 or newer.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node --version
npm --version
```

## 2. Create the PostgreSQL database

For PostgreSQL on this VM, create a dedicated database role and database. Use
a unique password and URL-encode reserved characters in the password when
putting it in `DATABASE_URL`.

```bash
sudo -u postgres createuser --pwprompt callletter
sudo -u postgres createdb --owner=callletter call_letter_generator
```

For a managed or separate PostgreSQL server, create the equivalent database
and least-privilege application role there. Configure its firewall to accept
connections only from this application VM.

## 3. Check out the application and create its environment file

Create a dedicated runtime account, then check out the repository into
`/opt/call-letter-generator` as your normal deployment operator:

```bash
sudo useradd --system --home /var/lib/callletter \
  --create-home --shell /usr/sbin/nologin callletter
sudo install -d -o "$USER" -g callletter -m 0750 /opt/call-letter-generator
git clone <repository-url> /opt/call-letter-generator
cd /opt/call-letter-generator
```

If you cloned into the directory yourself, make sure the application account
can read and traverse the checkout. The deployment operator should own the
source; the runtime account should not be able to modify it.

```bash
sudo chgrp -R callletter /opt/call-letter-generator
sudo chmod -R g+rX /opt/call-letter-generator
sudo chmod 0750 /opt/call-letter-generator
cp server/.env.example server/.env
chmod 0600 server/.env
```

Edit `server/.env` with the production values in the next section before
installing the server dependencies; Prisma requires `DATABASE_URL` to generate
its client.

## 4. Configure production secrets and writable data

Create the persistent directories and give write access only to the service
account:

```bash
sudo install -d -o callletter -g callletter -m 0750 \
  /opt/call-letter-generator/server/uploads \
  /opt/call-letter-generator/data
```

Set the following values in `/opt/call-letter-generator/server/.env`:

```env
NODE_ENV=production
HOST=127.0.0.1
PORT=5000
DATABASE_URL=postgresql://callletter:URL_ENCODED_PASSWORD@localhost:5432/call_letter_generator?schema=public
JWT_SECRET=REPLACE_WITH_A_RANDOM_SECRET
JWT_EXPIRES_IN=7d
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=REPLACE_WITH_A_UNIQUE_STRONG_PASSWORD
CLIENT_URL=https://letters.example.com
PUPPETEER_CACHE_DIR=/var/cache/call-letter-generator/puppeteer
SENDER_ENC_KEY=REPLACE_WITH_64_HEX_CHARACTERS
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
SMTP_SECURE=false
```

Generate separate random values for `JWT_SECRET` and `SENDER_ENC_KEY`:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

`CLIENT_URL` must be the public HTTPS origin, without a path. Multiple
front-end origins may be comma-separated. Keep `SENDER_ENC_KEY` stable and
include it in secure backups: changing or losing it makes saved SMTP
credentials unreadable. SMTP settings are optional until email delivery is
enabled. If configuring a sender from the application UI, set the encryption
key first.

Secure the environment file and allow the runtime account to read it:

```bash
sudo chown root:callletter /opt/call-letter-generator/server/.env
sudo chmod 0640 /opt/call-letter-generator/server/.env
```

Do not reuse development credentials, commit secrets, paste them into shell
history, or include them in support logs.

## 5. Install dependencies and build

From `/opt/call-letter-generator`:

```bash
npm ci
npm ci --prefix client
npm ci --prefix server
npm run build
```

Install the headless Chrome binary used by the PDF generator in a cache
directory accessible to the service:

```bash
sudo install -d -o callletter -g callletter -m 0750 \
  /var/cache/call-letter-generator/puppeteer
sudo -u callletter env \
  PUPPETEER_CACHE_DIR=/var/cache/call-letter-generator/puppeteer \
  /opt/call-letter-generator/server/node_modules/.bin/puppeteer \
  browsers install chrome
```

## 6. Apply migrations

Run committed migrations before starting the service:

```bash
sudo -u callletter sh -c \
  'cd /opt/call-letter-generator/server && ./node_modules/.bin/prisma migrate deploy'
```

Use `prisma migrate deploy` only in production. Do not run `prisma migrate dev`
against the production database.

## 7. Run the API with systemd

Create `/etc/systemd/system/call-letter-generator.service`:

```ini
[Unit]
Description=Smart Call Letter Generator
Wants=network-online.target
After=network-online.target postgresql.service

[Service]
Type=simple
User=callletter
Group=callletter
WorkingDirectory=/opt/call-letter-generator
EnvironmentFile=/opt/call-letter-generator/server/.env
ExecStart=/usr/bin/node /opt/call-letter-generator/server/dist/index.js
Restart=on-failure
RestartSec=5
TimeoutStopSec=15
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/call-letter-generator/server/uploads
ReadWritePaths=/opt/call-letter-generator/data
ReadWritePaths=/var/cache/call-letter-generator

[Install]
WantedBy=multi-user.target
```

Confirm the Node.js executable path with `command -v node` and update
`ExecStart` if it is not `/usr/bin/node`. Enable the service and check the
database-backed health endpoint:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now call-letter-generator
sudo systemctl status call-letter-generator
curl --fail http://127.0.0.1:5000/api/health
```

The endpoint should return HTTP 200 with `{"status":"ok","database":"ok",...}`.
View service logs with:

```bash
sudo journalctl -u call-letter-generator -n 100 --no-pager
sudo journalctl -u call-letter-generator -f
```

## 8. Configure Nginx and HTTPS

Create `/etc/nginx/sites-available/call-letter-generator` and replace the
example domain:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name letters.example.com;

    client_max_body_size 110m;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }
}
```

Enable the site, check the configuration, and obtain a TLS certificate:

```bash
sudo ln -s /etc/nginx/sites-available/call-letter-generator \
  /etc/nginx/sites-enabled/call-letter-generator
sudo nginx -t
sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d letters.example.com
```

Certbot configures HTTPS and renewal. Verify the public site, certificate
renewal timer, and health endpoint after setup. Keep the application bound to
localhost; Nginx is the only public web entry point.

## 9. Verify production

Check all of the following before handing over the deployment:

1. `https://letters.example.com` loads the frontend without browser console
   errors.
2. `https://letters.example.com/api/health` returns HTTP 200 and reports the
   database as available.
3. Administrator login works, and uploaded files remain available after a
   service restart.
4. PDF generation works on the VM. If it does not, check the Chrome cache,
   Linux libraries, and service logs.
5. Nginx and the VM firewall do not expose ports 5000 or 5432 publicly.
6. SMTP delivery works if email is enabled.

## Updates and rollback

For an update, first take a database and file backup. Then fetch the intended
release, install from lockfiles, build, apply migrations, and restart:

```bash
cd /opt/call-letter-generator
git pull --ff-only
npm ci
npm ci --prefix client
npm ci --prefix server
npm run build
sudo chgrp -R callletter /opt/call-letter-generator
sudo chmod -R g+rX /opt/call-letter-generator
sudo -u callletter sh -c \
  'cd /opt/call-letter-generator/server && ./node_modules/.bin/prisma migrate deploy'
sudo systemctl restart call-letter-generator
curl --fail http://127.0.0.1:5000/api/health
```

If an update fails, restore the previous application release and its matching
database backup. Prisma migrations are not automatically reversed; take a
database backup before applying migrations and review migration SQL before
deployment.

## Backups and recovery

Back up the PostgreSQL database, `server/uploads/`, and `data/` on a schedule.
Protect backups with encryption and access controls; uploads and database
records contain candidate information. Back up `SENDER_ENC_KEY` separately and
securely. Store backups outside the VM and periodically test a full restore on
a non-production instance.

For a local PostgreSQL installation, a basic database backup is:

```bash
sudo -u postgres pg_dump --format=custom call_letter_generator \
  > /var/backups/call-letter-generator-$(date +%F).dump
```

Ensure `/var/backups` is restricted to administrators, and include the
application upload and sender-data directories in your host backup policy.
