# Smart Call Letter Generator

Internal IIM Mumbai HR application for creating and managing personalised call
letters, recruitment templates, and candidate records.

## Features

- Create and save call-letter drafts and reusable recruitment templates.
- Import candidates from CSV or Excel files.
- Generate, preview, download, and email candidate letters.
- Import Word templates and map document placeholders to candidate data.
- Manage email drafts and SMTP sender accounts.

Generated documents are rendered when needed rather than retained as generated
PDF/DOCX files. Uploaded Word templates, photos, and other application uploads
are stored under `server/uploads`; SMTP sender settings are stored under `data`.
Back up these directories as well as PostgreSQL.

## Technology

- Frontend: React, TypeScript, Vite, Tailwind CSS
- API: Node.js, Express 5, TypeScript
- Database: PostgreSQL via Prisma
- Authentication: JWT

## Requirements

- Node.js 22.12 or newer (Node.js 24 LTS recommended)
- PostgreSQL 14 or newer
- Chrome/Chromium runtime libraries for server-side PDF generation on Linux

## Local development

Install the root and frontend dependencies:

```bash
npm ci
npm ci --prefix client
```

Before installing the server dependencies, create `server/.env` from
`server/.env.example`. Prisma needs `DATABASE_URL` to generate its client. Set
a local PostgreSQL connection, a unique JWT secret, and the initial
administrator credentials:

```env
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/call_letter_generator?schema=public
JWT_SECRET=replace-with-at-least-32-random-characters
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-with-a-unique-password
CLIENT_URL=http://localhost:5174
```

Then install the server dependencies:

```bash
npm ci --prefix server
```

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Apply committed migrations and start the frontend and API:

```bash
npm --prefix server exec prisma -- migrate deploy
npm run dev
```

The Vite development server is at `http://localhost:5174` and proxies API and
upload requests to the API at `http://localhost:5000`. The API health endpoint
is `http://localhost:5000/api/health`.

## Production

For a Linux VM installation with PostgreSQL, Nginx, TLS, systemd, backups, and
upgrade steps, follow [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md).

Production startup requires `DATABASE_URL`, a non-placeholder `JWT_SECRET`
(at least 32 bytes), `ADMIN_EMAIL`, a non-placeholder `ADMIN_PASSWORD` (12 to
72 bytes), and `CLIENT_URL` (one or more comma-separated HTTPS origins). The
API binds to `127.0.0.1` by default in production. Put it behind a
TLS-terminating reverse proxy; do not expose the API or PostgreSQL ports
publicly.

## Candidate import

The import screen maps source columns to application fields. A typical source
includes:

| Application Number | Candidate Name | Email | Mobile Number | Position |
| --- | --- | --- | --- | --- |
| IIMM-JR-ASA-00003 | Example Candidate | candidate@example.com | 9876543210 | Junior Assistant (Admin) |

Optional fields include Government Employee, Distance Education, CGPA, and
Candidate Type. A sample CSV is available at
[`client/public/candidate-upload-sample.csv`](client/public/candidate-upload-sample.csv).

## Data and operations

- Database changes belong in `server/prisma/migrations`; production deploys
  apply them with `prisma migrate deploy`.
- Do not use `prisma migrate dev` against production.
- Keep `server/.env`, database backups, `data/`, and `server/uploads/` out of
  source control and restrict access to them.
- SMTP is optional until email delivery is configured. Set and safely back up
  `SENDER_ENC_KEY` before saving SMTP sender credentials; changing the key
  makes previously stored credentials unreadable.

## Project layout

```text
client/                 React application
server/                 Express API and Prisma schema/migrations
server/uploads/         Persistent uploaded documents and photos
data/                   Persistent encrypted SMTP sender settings
docs/                   Operational documentation
```

Internal use — IIM Mumbai HR Department.
