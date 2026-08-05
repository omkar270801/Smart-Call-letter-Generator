export const SELECTION_PROCESS_OPTIONS = [
  'Written Test',
  'Computer Based Skill Test',
  'Skill Test',
  'Typing Test',
  'Practical Test',
  'Trade Test',
  'Viva',
  'Interview',
  'Group Discussion',
] as const;

export const REQUIRED_DOCUMENTS = [
  'Marksheet',
  'Degree Certificate',
  'Experience Certificate',
  'Salary Slip',
  'Aadhaar Card',
  'PAN Card',
  'Passport',
  'Identity Proof',
  'Caste Certificate',
  'EWS Certificate',
  'PwD Certificate',
  'Ex-serviceman Certificate',
  'NOC',
  'Distance Education Certificate',
  'CGPA Conversion Certificate',
] as const;

export const CLAUSE_TOGGLES = [
  { id: 'subjectToEligibility', label: 'Subject to Eligibility', defaultEnabled: true },
  { id: 'originalDocumentsRequired', label: 'Original Documents Required', defaultEnabled: true },
  { id: 'selfAttestedCopies', label: 'Self Attested Copies', defaultEnabled: true },
  { id: 'nocRequired', label: 'NOC Required', defaultEnabled: true },
  { id: 'distanceEducationClause', label: 'Distance Education Clause', defaultEnabled: false },
  { id: 'cgpaConversionClause', label: 'CGPA Conversion Clause', defaultEnabled: false },
  { id: 'experienceCertificateClause', label: 'Experience Certificate Clause', defaultEnabled: true },
  { id: 'computerSkillTestQualifying', label: 'Computer Skill Test Qualifying', defaultEnabled: true },
  { id: 'finalSelectionClause', label: 'Final Selection Clause', defaultEnabled: true },
  { id: 'noTADA', label: 'No TA/DA', defaultEnabled: true },
  { id: 'attendanceConfirmation', label: 'Attendance Confirmation', defaultEnabled: true },
  { id: 'canvassingDisqualification', label: 'Canvassing Disqualification', defaultEnabled: true },
] as const;

export const PARAGRAPH_TEMPLATES = [
  {
    id: 'para1',
    clauseId: 'intro',
    defaultContent: '',
    editable: false,
  },
  {
    id: 'para2',
    clauseId: 'subjectToEligibility',
    defaultContent:
      'The {{selectionProcessText}} is completely <strong>provisional</strong> and subject to fulfilment of all requirements of eligibility, experience and other terms and conditions as per IIM ACT & STATUTES/GOI Norms currently applicable.',
    editable: true,
  },
  {
    id: 'para3',
    clauseId: 'selfAttestedCopies',
    defaultContent:
      'You are requested to bring this call letter along with self-attested copies of all relevant documents, including {{documentsList}}, as well as the original identity proof for verification at the time of the {{selectionProcessShort}}. The documents should be arranged strictly as per the checklist attached. In case any required document is not produced or is found incomplete, the candidature will not be considered for the selection process. Your cooperation in this regard is highly appreciated.',
    editable: true,
  },
  {
    id: 'para4',
    clauseId: 'originalDocumentsRequired',
    defaultContent:
      'You are provisionally eligible for the position, subject to verification of documents. In case you are found ineligible during document verification, your candidature shall be treated as null and void.',
    editable: true,
  },
  {
    id: 'para5',
    clauseId: 'nocRequired',
    defaultContent:
      'If you are currently working in Govt./Autonomous Bodies, and not applied through proper channel, in such case you are required to produce "No Objection Certificate" from your current employer at the time of written test. Otherwise, your candidature will not be considered further.',
    editable: true,
  },
  {
    id: 'para6',
    clauseId: 'distanceEducationClause',
    defaultContent:
      'In case, you have acquired any educational qualification through Distance Education, you must submit evidence in support of such course/programme that it was <strong>recognized</strong> through Distance Education Council (DEC), Govt. of India.',
    editable: true,
  },
  {
    id: 'para7',
    clauseId: 'cgpaConversionClause',
    defaultContent:
      'If grading (CGPA etc.) is awarded in any examination, equivalent marks and percentage is to be submitted at the time of document verification along with proof of conversion formula.',
    editable: true,
  },
  {
    id: 'para8',
    clauseId: 'experienceCertificateClause',
    defaultContent:
      'The experience certificate should contain the designation, post, pay level, nature of appointment, duration of service and brief job profile.',
    editable: true,
    hideForFresher: true,
  },
  {
    id: 'para9',
    clauseId: 'computerSkillTestQualifying',
    defaultContent:
      'The Computer-Based Skill Test shall be qualifying in nature, and candidates will be required to secure the minimum qualifying marks as prescribed by the Institute.',
    editable: true,
  },
  {
    id: 'para10',
    clauseId: 'finalSelectionClause',
    defaultContent:
      'The final selection will be based on the combined performance in the written test and post-related Viva, subject to qualifying the computer based skill test',
    editable: true,
  },
  {
    id: 'para11',
    clauseId: 'noTADA',
    defaultContent: 'No TA/DA will be provided for attending the selection process.',
    editable: true,
  },
  {
    id: 'para12',
    clauseId: 'attendanceConfirmation',
    defaultContent:
      'You may confirm your acceptance for attending the selection process by e-mail to <a href="mailto:{{email}}">{{email}}</a> at the earliest.',
    editable: true,
  },
  {
    id: 'para13',
    clauseId: 'canvassingDisqualification',
    defaultContent:
      'Canvassing in any form by any candidate will lead to disqualification of candidature of such candidate.',
    editable: true,
  },
  {
    id: 'para14',
    clauseId: 'attendanceConfirmation',
    defaultContent:
      'Please confirm your attendance for examination, in response to this email, by {{attendanceDeadline}}.',
    editable: true,
  },
];

export const DEFAULT_LETTER_DATA = {
  applicationNumber: 'IIMM-JR-ASA-00002',
  candidateName: '',
  position: 'Junior Assistant (Admin)',
  advertisementNumber: 'Admn/Rectt/2026/15',
  advertisementDate: '27 May 2026',
  invitationDate: '08th August 2026',
  invitationDay: 'Saturday',
  reportingTime: '09:00 AM',
  venue: 'Syndicate-03 (2nd Floor, Admin Building)',
  reportingLocation: 'IIM Mumbai',
  officerName: '',
  officerDesignation: 'Senior Executive Officer (Admin & HR)',
  email: 'career.support@iimmumbai.ac.in',
  mobileNumber: '',
  selectionProcess: ['Written Test', 'Computer Based Skill Test', 'Viva'],
  requiredDocuments: [
    'Marksheet',
    'Degree Certificate',
    'Experience Certificate',
    'Salary Slip',
    'Aadhaar Card',
    'Caste Certificate',
    'Ex-serviceman Certificate',
    'Identity Proof',
  ],
  customDocuments: [],
  clauseToggles: Object.fromEntries(CLAUSE_TOGGLES.map((c) => [c.id, c.defaultEnabled])),
  paragraphOverrides: {},
  isGovernmentEmployee: false,
  hasDistanceEducation: false,
  hasCGPA: false,
  candidateType: 'experienced' as const,
  attendanceDeadline: '30th July 2026',
  status: 'draft' as const,
};
