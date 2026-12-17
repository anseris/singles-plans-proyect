import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

export const MAX_TRIP_DOCUMENT_SIZE = 5 * 1024 * 1024;
export const MAX_DOCUMENTS_PER_BOOKING = 10;

const extensions = new Map<string, string>([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
]);

const signatures: Array<[string, number[]]> = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
];

// Los documentos no se sirven como estáticos: solo se descargan mediante la API con comprobación de titular.
export function tripDocumentsDir(): string {
  return process.env['TRIP_DOCUMENTS_DIR'] ?? resolve(process.cwd(), 'uploads', 'trip-documents');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_TRIP_DOCUMENT_SIZE, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!extensions.has(file.mimetype)) {
      callback(new Error('Formato no permitido. Usa PDF, JPG o PNG.'));
      return;
    }
    callback(null, true);
  },
}).single('file');

export function uploadTripDocument(req: Request, res: Response, next: NextFunction): void {
  upload(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ message: 'El archivo no puede superar los 5 MB.' });
      return;
    }
    res.status(400).json({ message: error instanceof Error ? error.message : 'No se pudo subir el archivo.' });
  });
}

export function matchesSignature(buffer: Buffer, mimeType: string): boolean {
  const signature = signatures.find(([type]) => type === mimeType)?.[1];
  return !!signature && signature.every((byte, index) => buffer[index] === byte);
}

export async function saveTripDocument(buffer: Buffer, mimeType: string): Promise<string> {
  const fileName = `${randomUUID()}.${extensions.get(mimeType) ?? 'bin'}`;
  await mkdir(tripDocumentsDir(), { recursive: true });
  await writeFile(join(tripDocumentsDir(), fileName), buffer);
  return fileName;
}

export async function removeTripDocument(fileName: string): Promise<void> {
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(fileName)) return;
  await unlink(join(tripDocumentsDir(), fileName)).catch(() => undefined);
}

export function tripDocumentPath(fileName: string): string | null {
  return /^[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(fileName) ? join(tripDocumentsDir(), fileName) : null;
}

export function sendTripDocument(
  res: Response,
  document: { fileName: string; name: string; mimeType: string },
): void {
  const path = tripDocumentPath(document.fileName);
  if (!path) {
    res.status(404).json({ message: 'No se encontró el documento.' });
    return;
  }
  res.setHeader('Content-Type', document.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`);
  res.sendFile(path, (error) => {
    if (error && !res.headersSent) res.status(404).json({ message: 'No se encontró el documento.' });
  });
}
