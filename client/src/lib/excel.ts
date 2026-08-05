import * as XLSX from 'xlsx';

export async function getSheetHeaders(file: File): Promise<string[]> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  const headers = (rows[0] || []).map((h) => String(h || '').trim());
  return headers;
}

export async function remapAndSerialize(file: File, mapping: Record<string, string | null>) {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });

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
