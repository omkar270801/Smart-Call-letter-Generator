export type CandidateType = 'fresher' | 'experienced';
export type LetterStatus = 'draft' | 'generated' | 'sent';

export interface ClauseToggle {
  id: string;
  label: string;
  defaultEnabled: boolean;
  conditionalOn?: string;
}

export interface ParagraphTemplate {
  id: string;
  clauseId: string;
  defaultContent: string;
  editable: boolean;
  hideForFresher?: boolean;
}

export interface CallLetterData {
  id?: string;
  _id?: string;
  applicationNumber: string;
  candidateName: string;
  position: string;
  advertisementNumber: string;
  advertisementDate: string;
  invitationDate: string;
  invitationDay: string;
  reportingTime: string;
  venue: string;
  reportingLocation: string;
  officerName: string;
  officerDesignation: string;
  email: string;
  mobileNumber: string;
  photoUrl?: string;
  photoPreview?: string;
  selectionProcess: string[];
  requiredDocuments: string[];
  customDocuments: string[];
  clauseToggles: Record<string, boolean>;
  paragraphOverrides: Record<string, string>;
  isGovernmentEmployee: boolean;
  hasDistanceEducation: boolean;
  hasCGPA: boolean;
  candidateType: CandidateType;
  attendanceDeadline: string;
  status: LetterStatus;
  qrCode?: string;
  digitalSignature?: string;
  templateId?: string | null;
  candidateId?: string | null;
  generatedDocxPath?: string | null;
  generatedPdfPath?: string | null;
  templateSnapshot?: Record<string, unknown> | null;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface RecruitmentTemplate {
  id: string;
  name: string;
  config: Partial<CallLetterData>;
  type?: 'APPLICATION' | 'WORD';
  description?: string | null;
  position?: string | null;
  documentPath?: string | null;
  fieldMapping?: Record<string, string>;
  templateData?: Partial<CallLetterData>;
  createdAt: string;
  updatedAt: string;
}

export interface Candidate {
  id: string;
  _id?: string;
  applicationNumber: string;
  name: string;
  email: string | null;
  mobile: string | null;
  position: string | null;
  isGovernmentEmployee: boolean;
  hasDistanceEducation: boolean;
  hasCGPA: boolean;
  candidateType: CandidateType;
  emailSent?: boolean;
  callLetterGenerated?: boolean;
  callLetterTemplateId?: string | null;
}
