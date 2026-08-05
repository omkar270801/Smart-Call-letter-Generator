import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatSelectionProcess(selected: string[]): string {
  if (selected.length === 0) return 'selection process';
  const lower = selected.map((s) => s.toLowerCase());
  if (lower.length === 1) return lower[0];
  if (lower.length === 2) return `${lower[0]} & ${lower[1]}`;
  return `${lower.slice(0, -1).join(', ')} & ${lower[lower.length - 1]}`;
}

export function formatSelectionProcessSentence(selected: string[]): string {
  if (selected.length === 0) return 'selection process';
  const formatted = selected.map((s, i) => {
    if (i === 0) return s.toLowerCase();
    return s.toLowerCase();
  });
  if (formatted.length === 1) return formatted[0];
  if (formatted.length === 2) return `${formatted[0]} & ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(', ')} & ${formatted[formatted.length - 1]}`;
}

export function formatDocumentsList(documents: string[]): string {
  if (documents.length === 0) return 'all relevant documents';
  const lower = documents.map((d) => d.toLowerCase());
  if (lower.length <= 2) return lower.join(', ');
  return `${lower.slice(0, -1).join(', ')}, and ${lower[lower.length - 1]}`;
}

export function replaceTemplateVars(
  content: string,
  vars: Record<string, string>
): string {
  return content.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
}

export function getEffectiveClauses(data: {
  clauseToggles: Record<string, boolean>;
  isGovernmentEmployee: boolean;
  hasDistanceEducation: boolean;
  hasCGPA: boolean;
}): Record<string, boolean> {
  const toggles = { ...data.clauseToggles };
  if (data.isGovernmentEmployee) toggles.nocRequired = true;
  if (data.hasDistanceEducation) toggles.distanceEducationClause = true;
  if (data.hasCGPA) toggles.cgpaConversionClause = true;
  return toggles;
}

export function buildTemplateVars(data: {
  selectionProcess: string[];
  requiredDocuments: string[];
  customDocuments: string[];
  email: string;
  attendanceDeadline: string;
  position: string;
  applicationNumber: string;
  candidateName: string;
  invitationDate: string;
  reportingTime: string;
  venue: string;
  officerName: string;
  officerDesignation: string;
  advertisementNumber: string;
  advertisementDate: string;
  reportingLocation: string;
}): Record<string, string> {
  const allDocs = [...data.requiredDocuments, ...data.customDocuments];
  return {
    selectionProcessText: formatSelectionProcess(data.selectionProcess),
    selectionProcessShort: formatSelectionProcessSentence(data.selectionProcess),
    documentsList: formatDocumentsList(allDocs),
    email: data.email,
    attendanceDeadline: data.attendanceDeadline,
    position: data.position,
    applicationNumber: data.applicationNumber,
    candidateName: data.candidateName,
    invitationDate: data.invitationDate,
    reportingTime: data.reportingTime,
    venue: data.venue,
    officerName: data.officerName,
    officerDesignation: data.officerDesignation,
    advertisementNumber: data.advertisementNumber,
    advertisementDate: data.advertisementDate,
    reportingLocation: data.reportingLocation,
  };
}
