import * as XLSX from 'xlsx';

const HEADER_ALIASES: Record<string, string[]> = {
  applicationNumber: ['application number', 'app number', 'app no', 'app no.', 'appno', 'application no', 'application no.', 'applicationnumber', 'registration no', 'registration no.', 'registration number', 'reg no', 'regno', 'application #', 'app #'],
  name: ['candidate name', 'candidate name.', 'applicant name', 'full name', 'name'],
  email: ['email', 'email address', 'email id', 'emailid', 'e-mail', 'e-mail id'],
  mobile: ['mobile number', 'mobile', 'mobile no', 'phone', 'phone number', 'contact number'],
  position: ['position', 'area', 'role', 'job title', 'designation', 'post applied'],
  isGovernmentEmployee: ['government employee', 'govt employee', 'is government employee'],
  hasDistanceEducation: ['distance education', 'has distance education'],
  hasCGPA: ['cgpa', 'has cgpa'],
  candidateType: ['candidate type', 'type', 'fresher/experienced'],
  invitationDate: ['invitation date'],
  reportingTime: ['reporting time'],
  venue: ['venue'],
};

function normalizeHeader(header: string) {
  return String(header || '').trim().toLowerCase();
}

export function getFieldKeyForHeader(header: string): string | null {
  const normalized = normalizeHeader(header);
  if (!normalized) return null;
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((alias) => normalized === alias || normalized.includes(alias))) {
      return key;
    }
  }
  return null;
}

export function getRowFieldValue(row: Record<string, any>, field: string): any {
  const normalizedField = normalizeHeader(field);
  const exact = row[field];
  if (exact !== undefined) return exact;
  const aliases = HEADER_ALIASES[normalizedField] || [];
  for (const key of Object.keys(row)) {
    const normalizedKey = normalizeHeader(key);
    if (normalizedKey === normalizedField || aliases.some((alias) => normalizedKey === alias)) {
      return row[key];
    }
  }
  return undefined;
}

export async function getSheetHeaders(file: File, sheetName?: string): Promise<string[]> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheet = workbook.Sheets[sheetName || workbook.SheetNames[0]];
  const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  const headers = (rows[0] || []).map((h) => String(h || '').trim());
  return headers;
}

export async function getWorkbookSheetNames(file: File): Promise<string[]> {
  const buf = await file.arrayBuffer();
  return XLSX.read(buf, { type: 'array' }).SheetNames;
}

/** Read the first worksheet exactly as it will be imported (hidden rows excluded). */
export async function getSheetRows(file: File, sheetName?: string): Promise<Record<string, any>[]> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheet = workbook.Sheets[sheetName || workbook.SheetNames[0]];
  return XLSX.utils
    .sheet_to_json<Record<string, any>>(sheet, { defval: '', raw: false, skipHidden: true })
    .filter((row) => Object.values(row).some((value) => String(value ?? '').trim() !== ''));
}

export function mapRows(rows: Record<string, any>[], mapping: Record<string, string | null>) {
  return rows.map((row) => {
    const mapped: Record<string, string> = {};
    for (const [header, target] of Object.entries(mapping)) {
      if (target && target !== 'ignore') mapped[target] = String(row[header] ?? '').trim();
    }
    return mapped;
  });
}

export async function remapAndSerialize(file: File, mapping: Record<string, string | null>, sheetName?: string) {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sourceSheetName = sheetName || workbook.SheetNames[0];
  const sheet = workbook.Sheets[sourceSheetName];
  // Preserve only visible rows. Excel filters hide excluded candidates, but
  // SheetJS otherwise reads those hidden rows as normal data.
  const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false, skipHidden: true });

  const remapped = rows.map((row) => {
    const out: Record<string, any> = {};
    for (const [orig, val] of Object.entries(row)) {
      const target = mapping[orig] ?? null;
      if (target && target !== 'ignore') {
        out[target] = val;
      }
    }
    return out;
  });

  const newWs = XLSX.utils.json_to_sheet(remapped);
  const newWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(newWb, newWs, 'Sheet1');
  const arrayBuf = XLSX.write(newWb, { bookType: 'xlsx', type: 'array' });
  return new Blob([arrayBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export async function extractApplicationNumbers(file: File): Promise<string[]> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet, { defval: '', skipHidden: true });

  const appNos: string[] = [];
  for (const row of rows) {
    const appNo =
      getRowFieldValue(row, 'applicationNumber') ??
      getRowFieldValue(row, 'Application Number') ??
      getRowFieldValue(row, 'Registration No') ??
      getRowFieldValue(row, 'App No') ??
      getRowFieldValue(row, 'AppNumber') ??
      getRowFieldValue(row, 'appNumber') ??
      getRowFieldValue(row, 'regNo') ??
      getRowFieldValue(row, 'Reg No') ??
      getRowFieldValue(row, 'RegNo') ??
      '';
    const trimmed = String(appNo).trim();
    if (trimmed && !appNos.includes(trimmed)) appNos.push(trimmed);
  }
  return appNos;
}

export const TARGET_FIELDS: { label: string; key: string }[] = [
  { label: 'Application Number', key: 'applicationNumber' },
  { label: 'Candidate Name', key: 'name' },
  { label: 'Email', key: 'email' },
  { label: 'Mobile Number', key: 'mobile' },
  { label: 'Position', key: 'position' },
  { label: 'Government Employee (yes/no)', key: 'isGovernmentEmployee' },
  { label: 'Distance Education (yes/no)', key: 'hasDistanceEducation' },
  { label: 'CGPA (yes/no)', key: 'hasCGPA' },
  { label: 'Candidate Type (fresher/experienced)', key: 'candidateType' },
  { label: 'Invitation Date', key: 'invitationDate' },
  { label: 'Reporting Time', key: 'reportingTime' },
  { label: 'Venue', key: 'venue' },
];
