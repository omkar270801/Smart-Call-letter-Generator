import { useMemo } from 'react';
import type { CallLetterData } from '@/types';
import { PARAGRAPH_TEMPLATES } from '@/data/template';
import {
  buildTemplateVars,
  formatSelectionProcessSentence,
  getEffectiveClauses,
  replaceTemplateVars,
} from '@/lib/utils';

interface CallLetterPreviewProps {
  data: CallLetterData;
  pageNumber?: number;
  totalPages?: number;
  showFooter?: boolean;
}

export function CallLetterPreview({ data, pageNumber = 1, totalPages = 1, showFooter = true }: CallLetterPreviewProps) {
  const templateVars = useMemo(() => buildTemplateVars(data), [data]);
  const effectiveClauses = useMemo(
    () =>
      getEffectiveClauses({
        clauseToggles: data.clauseToggles,
        isGovernmentEmployee: data.isGovernmentEmployee,
        hasDistanceEducation: data.hasDistanceEducation,
        hasCGPA: data.hasCGPA,
      }),
    [data]
  );

  const selectionText = formatSelectionProcessSentence(data.selectionProcess);
  const photoSrc = data.photoPreview || data.photoUrl;

  const visibleParagraphs = PARAGRAPH_TEMPLATES.filter((para) => {
    if (para.id === 'para1') return false;
    if (para.hideForFresher && data.candidateType === 'fresher') return false;
    return effectiveClauses[para.clauseId] !== false;
  });

  const getParagraphContent = (paraId: string, defaultContent: string) => {
    const override = data.paragraphOverrides[paraId];
    const content = override || defaultContent;
    return replaceTemplateVars(content, templateVars);
  };

  const invitationDisplay = data.invitationDay
    ? `${data.invitationDate} (${data.invitationDay})`
    : data.invitationDate;

  const venueFull = `${data.venue}, ${data.reportingLocation}`;

  return (
    <div className="call-letter-page shadow-lg mx-auto" id="call-letter-preview">
      <p className="letter-greeting">Dear Applicant,</p>
      <p>&nbsp;</p>

      <ol className="numbered-list" start={1}>
        <li>
          With reference to your application for the position of <strong>{data.position}</strong> at{' '}
          {data.reportingLocation} in response to the Institute Advertisement No.{' '}
          <strong>
            {data.advertisementNumber} dated {data.advertisementDate}
          </strong>
          , you are requested to appear for a {selectionText} as per the following schedule:
        </li>
      </ol>

      <p>&nbsp;</p>

      <table className="details-table">
        <tbody>
          <tr>
            <td className="label-cell">Application No.</td>
            <td className="value-cell">{data.applicationNumber}</td>
            <td className="photo-cell" rowSpan={4}>
              <div className="photo-placeholder">
                {photoSrc ? (
                  <img src={photoSrc} alt="Passport photograph" />
                ) : (
                  <span style={{ fontSize: '10pt', padding: '8px', textAlign: 'center' }}>
                    Affix your recent colour passport size photograph
                    <br />
                    (35 mm x 45 mm)
                  </span>
                )}
              </div>
              {!photoSrc && (
                <>
                  <div>Affix your recent colour passport size photograph</div>
                  <div>(35 mm x 45 mm)</div>
                </>
              )}
            </td>
          </tr>
          <tr>
            <td className="label-cell">Date of Invitation</td>
            <td className="value-cell">{invitationDisplay}</td>
          </tr>
          <tr>
            <td className="label-cell">Reporting Time</td>
            <td className="value-cell">{data.reportingTime}</td>
          </tr>
          <tr>
            <td className="label-cell">Venue for reporting</td>
            <td className="value-cell">{venueFull}</td>
          </tr>
        </tbody>
      </table>

      <p>&nbsp;</p>

      <ol className="numbered-list" start={2}>
        {visibleParagraphs.map((para) => (
          <li
            key={para.id}
            className={para.id === 'para2' ? 'bold-provisional' : undefined}
            dangerouslySetInnerHTML={{
              __html: getParagraphContent(para.id, para.defaultContent),
            }}
          />
        ))}
      </ol>

      <p>&nbsp;</p>
      <p>&nbsp;</p>

      <div className="signature-block">
        <p style={{ paddingLeft: '6480', textAlign: 'left' as const, marginLeft: 'auto', width: 'fit-content', marginRight: 0 }}>
          Yours sincerely,
        </p>
        <p className="sd-line">-SD-</p>
        <p className="officer-designation">{data.officerDesignation}</p>
      </div>

      {data.qrCode && (
        <div style={{ position: 'absolute', bottom: '30mm', left: '30mm' }}>
          <img src={data.qrCode} alt="QR Code" width={60} height={60} />
        </div>
      )}

      {showFooter && (
        <div className="page-footer">
          Page {pageNumber} of {totalPages}
        </div>
      )}
    </div>
  );
}
