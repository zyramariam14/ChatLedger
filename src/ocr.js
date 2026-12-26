// Reads text from a screenshot. PaddleOCR (ocr_service) is used when OCR_URL is set;
// Tesseract, which runs inside Node, takes over if it is not set or not reachable.
import { createWorker } from 'tesseract.js';
import { fileURLToPath } from 'node:url';

const langPath = fileURLToPath(new URL('../node_modules/@tesseract.js-data/eng/4.0.0_best_int', import.meta.url));
let worker;

export const ocr = {
  async read(buffer) {
    if (process.env.OCR_URL) {
      try {
        const res = await fetch(`${process.env.OCR_URL}/read`,
          { method: 'POST', body: buffer, signal: AbortSignal.timeout(180000) });
        if (!res.ok) throw new Error(`status ${res.status}`);
        return { ...(await res.json()), engine: 'PADDLE' };
      } catch (err) {
        console.error('PaddleOCR not used:', err.message);
      }
    }
    worker ??= createWorker('eng', 1, { langPath, cacheMethod: 'none' });
    const { data } = await (await worker).recognize(buffer);
    return { text: data.text, confidence: data.confidence / 100, engine: 'TESSERACT' };
  },
};
