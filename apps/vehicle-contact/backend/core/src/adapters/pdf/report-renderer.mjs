// The ReportRenderer port (src/ports) over pdfkit: each report leaves as base64 with its SHA-256 (computed here, on
// exactly the bytes sent), so the recorded hash names this one file.
import {createHash} from 'node:crypto';
import {renderActivityReport} from './activity-report-pdf.mjs';
import {renderVehicleAccessReport} from './vehicle-access-pdf.mjs';

const sent = ({bytes, pages}) => ({base64: bytes.toString('base64'), size: bytes.length, pages, sha256: createHash('sha256').update(bytes).digest('hex')});

export const pdfReportRenderer = Object.freeze({
  async activityReport(model) { return sent(await renderActivityReport(model)); },
  async vehicleAccessReport(model) { return sent(await renderVehicleAccessReport(model)); },
});
