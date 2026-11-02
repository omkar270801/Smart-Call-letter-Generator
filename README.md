# Smart Call Letter Generator

Internal IIM Mumbai HR application for creating, saving, and bulk-generating personalised call letters.

## What it does

- Create a call letter with a fixed official A4 layout and live preview.
- Save work-in-progress letters as drafts.
- Save a letter configuration as a reusable **Recruitment Template**.
- Import candidates from an Excel or CSV file, with column mapping.
- Select a saved template and generate personalised call letters for selected candidates or the full candidate list.
- Preview, print, and download generated letters as PDFs.
- Manage saved templates: open, edit, duplicate, delete, and use for generation.

Generated call letters are tracked on their candidate records. A PDF is rendered when it is previewed, downloaded, or emailed; generated DOCX/PDF output is not kept on disk. The saved template is used again whenever the candidate letter is rendered.

## Technology

- Frontend: React, TypeScript, Vite, Tailwind CSS
- Backend: Node.js, Express, Prisma
- Database: PostgreSQL
- Authentication: JWT-based administrator login

## Prerequisites

- Node.js 18 or newer
- PostgreSQL database

## Setup

Install dependencies:

```bash
npm install
npm --prefix client install
npm --prefix server install
```

Create `server/.env` from `server/.env.example`, then set at least:

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/call_letter_generator"
JWT_SECRET="replace-with-a-secure-secret"
ADMIN_EMAIL="admin@iimmumbai.ac.in"
ADMIN_PASSWORD="change-this-password"
```

Apply database migrations and generate the Prisma client:

```bash
cd server
npx prisma migrate deploy
npx prisma generate
```

Run the application from the project root:

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:5000`

## Main workflow

1. Open **Create Letter** and enter the recruitment and reporting details.
2. Select **Save as Template**, provide a name, and save the reusable configuration.
3. Open **Candidate Database** and upload the candidate Excel/CSV file.
4. Map the spreadsheet columns and import the candidates.
5. Select **Bulk PDF Generate** or **Generate All**.
6. Select a saved Word recruitment template in the generation dialog.
7. Choose all, pending, or a list of application numbers, then generate.
8. Preview, download, or print the call letters from the Candidate Database.

## Excel import format

Required columns are typically:

| Application Number | Candidate Name | Email | Mobile Number | Position |
| --- | --- | --- | --- | --- |
| IIMM-JR-ASA-00003 | John Doe | john@example.com | 9876543210 | Junior Assistant (Admin) |

Optional fields include Government Employee, Distance Education, CGPA, and Candidate Type. The import screen lets you map source columns before importing.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Token signing secret; required for authentication |
| `JWT_EXPIRES_IN` | Token validity period, e.g. `7d` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Initial administrator credentials |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP settings if email delivery is enabled later |
| `CLIENT_URL` | Browser origin, normally `http://localhost:5173` |

## Project layout

```text
client/                 React application
  src/pages/            Create Letter, Templates, Candidates, and lists
  src/components/       Form, preview, layout, and UI components
server/                 Express API
  src/routes/           Authentication, letters, candidates, templates
  prisma/               Prisma schema and database migrations
```

## Notes

- The current Create Letter screen deliberately remains the template editor and preview screen.
- Saved templates are scoped to the signed-in administrator.
- Candidate removal deletes the candidate records and their generated-letter status. Generated PDF/DOCX files are temporary and are not retained.

## License

Internal use — IIM Mumbai HR Department.
