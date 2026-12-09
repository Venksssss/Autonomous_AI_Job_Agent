import { AppError, badRequest } from '../lib/errors';

// pdf-parse (SPEC: PDF text extraction). Loaded lazily; it has no type declarations here.
export async function extractPdfText(buffer: Buffer): Promise<string> {
  if (buffer.length === 0) throw badRequest('The uploaded PDF is empty', 'EMPTY_UPLOAD');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = require('pdf-parse') as (data: Buffer) => Promise<{ text: string }>;
  let text: string;
  try {
    text = (await pdfParse(buffer)).text;
  } catch {
    throw badRequest('Could not read that PDF. Try pasting the text instead.', 'PDF_PARSE_FAILED');
  }
  const cleaned = text
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  if (!cleaned) {
    throw new AppError(
      400,
      'PDF_NO_TEXT',
      'No text found in the PDF. Scanned PDFs need OCR first.',
    );
  }
  return cleaned;
}
