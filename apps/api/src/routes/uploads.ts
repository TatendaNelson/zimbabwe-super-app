import { createReadStream, existsSync, mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { requireUser } from '../lib/http.js';
import { newId, sanitizeFilename } from '../lib/security.js';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};
const MAX_BYTES = 5 * 1024 * 1024;

export async function uploadRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const publicDir = resolve(config.uploadDir, 'public');
  const privateDir = resolve(config.uploadDir, 'private');
  mkdirSync(publicDir, { recursive: true });
  mkdirSync(privateDir, { recursive: true });

  app.post('/uploads', async (req, reply) => {
    const user = await requireUser(req, ctx);
    const query = (req.query || {}) as { private?: string; kind?: string };
    const isPrivate = query.private === '1' || query.private === 'true';
    const file = await req.file();
    if (!file) throw badRequest('FILE_REQUIRED', 'Choose a file to upload.');
    const ext = MIME_EXT[file.mimetype];
    if (!ext) throw badRequest('FILE_TYPE_NOT_ALLOWED', 'Upload a JPG, PNG or WebP image (or PDF for documents).');
    if (ext === '.pdf' && !isPrivate) throw badRequest('FILE_TYPE_NOT_ALLOWED', 'PDF uploads are only accepted for private verification documents.');
    const buffer = await file.toBuffer();
    if (file.file.truncated || buffer.length > MAX_BYTES) throw badRequest('FILE_TOO_LARGE', 'Files must be 5 MB or smaller.');
    if (buffer.length === 0) throw badRequest('FILE_EMPTY', 'The uploaded file is empty.');

    const id = newId();
    const storageKey = `${id}${ext}`;
    const dir = isPrivate ? privateDir : publicDir;
    await writeFile(join(dir, storageKey), buffer);
    const kind = (query.kind || (isPrivate ? 'document' : 'image')).toString().slice(0, 40);
    await db.query(
      'INSERT INTO uploaded_files (id, owner_id, kind, original_name, mime_type, size_bytes, storage_key, is_private) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, user.id, kind, sanitizeFilename(file.filename || 'upload'), file.mimetype, buffer.length, storageKey, isPrivate],
    );
    return reply.code(201).send({
      file: {
        id,
        url: isPrivate ? `/api/uploads/private/${id}` : `/uploads/${storageKey}`,
        isPrivate,
        mimeType: file.mimetype,
        sizeBytes: buffer.length,
      },
    });
  });

  app.get('/uploads/private/:id', async (req, reply) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const res = await db.query<any>('SELECT * FROM uploaded_files WHERE id = $1 AND is_private = TRUE', [id]);
    const file = res.rows[0];
    if (!file) throw notFound('File not found.');
    if (file.owner_id !== user.id && user.role !== 'admin') throw forbidden('You do not have access to this document.');
    const path = join(privateDir, file.storage_key);
    if (!existsSync(path)) throw notFound('File is no longer available.');
    reply.header('Content-Type', file.mime_type).header('Cache-Control', 'private, no-store').header('Content-Disposition', `inline; filename="${file.original_name.replace(/["\\]/g, '_')}"`);
    return reply.send(createReadStream(path));
  });
}
