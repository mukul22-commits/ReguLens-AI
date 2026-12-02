import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function getBaseStorageDir(): string {
  return path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
}

function getCategoryRoot(category: 'evidence' | 'sources'): string {
  return path.resolve(getBaseStorageDir(), category);
}

export function ensureVaultDirectories(): void {
  fs.mkdirSync(getCategoryRoot('evidence'), { recursive: true });
  fs.mkdirSync(getCategoryRoot('sources'), { recursive: true });
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function resolveConfinedPath(rootDir: string, relativeKey: string): string {
  const normalizedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(normalizedRoot, relativeKey);
  if (!resolvedTarget.startsWith(normalizedRoot + path.sep)) {
    throw new Error('Path traversal attempt blocked: target escapes private storage boundary.');
  }
  return resolvedTarget;
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.txt', '.md', '.csv', '.json', '.png', '.jpg', '.jpeg', '.log']);

export function validateUploadMetadata(filename: string, mimeType: string, sizeBytes: number): void {
  if (sizeBytes <= 0 || sizeBytes > 10 * 1024 * 1024) {
    throw new Error('File size must be between 1 byte and 10 MB.');
  }
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension '${ext}'. Allowed: ${Array.from(ALLOWED_EXTENSIONS).join(', ')}`);
  }
  if (mimeType.includes('executable') || mimeType.includes('x-msdownload') || mimeType.includes('javascript')) {
    throw new Error('Rejected potentially unsafe MIME type.');
  }
}

export function storePrivateObject(
  category: 'evidence' | 'sources',
  tenantId: string,
  buffer: Buffer
): { objectKey: string; sha256Hash: string } {
  ensureVaultDirectories();
  const root = getCategoryRoot(category);
  const sha256Hash = computeSha256(buffer);
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const relativeKey = path.join(safeTenant, sha256Hash);
  const fullPath = resolveConfinedPath(root, relativeKey);

  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, buffer, { mode: 0o600 });
  }

  return { objectKey: relativeKey, sha256Hash };
}

export function readPrivateObject(
  category: 'evidence' | 'sources',
  tenantId: string,
  objectKey: string
): Buffer {
  const root = getCategoryRoot(category);
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!objectKey.startsWith(safeTenant + path.sep) && !objectKey.startsWith(safeTenant + '/')) {
    throw new Error('Cross-tenant object access denied.');
  }
  const fullPath = resolveConfinedPath(root, objectKey);
  if (!fs.existsSync(fullPath)) {
    throw new Error('Stored object missing from private vault.');
  }
  return fs.readFileSync(fullPath);
}

export function verifyPrivateObjectHash(
  category: 'evidence' | 'sources',
  tenantId: string,
  objectKey: string,
  expectedSha256: string
): { status: 'verified' | 'mismatch' | 'missing'; recomputedHash: string | null } {
  try {
    const bytes = readPrivateObject(category, tenantId, objectKey);
    const recomputedHash = computeSha256(bytes);
    return {
      status: recomputedHash === expectedSha256 ? 'verified' : 'mismatch',
      recomputedHash,
    };
  } catch {
    return { status: 'missing', recomputedHash: null };
  }
}
