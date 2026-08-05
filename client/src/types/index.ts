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
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface Candidate {
  _id?: string;
  applicationNumber: string;
  name: string;
  email: string;
  mobile: string;
  position: string;
  isGovernmentEmployee: boolean;
  hasDistanceEducation: boolean;
  hasCGPA: boolean;
  candidateType: CandidateType;
}
