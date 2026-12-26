import { limits } from './assistant-limits.js';
// The originating reply ID pins a UI selection to a search even across retries and tabs.
const header =
  /^\/pdf\s+(?:([a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})\s+)?((?:\[[1-9]\d?\]\s*)+)\s+([\s\S]+)$/i;
// Sent by the “Do not read PDFs” control and stored with the prompt, like
// /search. A retry after a reload must keep the same source boundary.
export function parseNoPdf(prompt: string) {
  const match = /^\s*\/nopdf\s+/i.exec(prompt);
  return {
    noPdf: match !== null,
    content: match ? prompt.slice(match[0].length) : prompt,
  };
}
export function parsePdfRequest(text: string) {
  const match = header.exec(text.trim());
  if (!match || !match[3].trim() || /^\s*\[\d+\]/.test(match[3])) return;
  const indices = match[2].match(/\d+/g)!.map(Number);
  if (
    indices.length > limits.pdfWorks ||
    new Set(indices).size !== indices.length
  )
    return;
  return { messageId: match[1], indices, question: match[3].trim() };
}
export function stripPdfId(text: string) {
  const request = parsePdfRequest(text);
  return request?.messageId ? text.replace(request.messageId + ' ', '') : text;
}
