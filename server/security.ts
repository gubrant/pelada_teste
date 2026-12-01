import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SignedUserSnapshot {
  id: string;
  name: string;
  username?: string;
  phone: string;
  role: 'owner' | 'admin' | 'player';
  avatarUrl?: string;
  address: string;
  dominantFoot: 'Destro' | 'Canhoto' | 'Ambidestro';
  preferredPosition: string;
  playStyle: string;
  health: {
    emergencyContact: string;
    healthPlan: string;
    bloodType: string;
    healthIssues: string;
    continuousMedication: string;
  };
  selfSkills: {
    habilidade: number;
    preparoFisico: number;
    chute: number;
    defesa: number;
    ataque: number;
  };
  adminSkills: {
    habilidade: number;
    preparoFisico: number;
    chute: number;
    defesa: number;
    ataque: number;
  };
  finalRating: number;
  profileCompleted: boolean;
  createdAt: string;
}

function readSafeFile(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function resolveSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;

  // In stateful Node runtimes (local dev / Cloud Run / VM), persist a random 32-byte secret in data/
  if (!process.env.VERCEL) {
    try {
      const dataDir = path.resolve(process.cwd(), 'data');
      const secretFile = path.join(dataDir, '.session-secret');
      if (fs.existsSync(secretFile)) {
        const existing = fs.readFileSync(secretFile, 'utf8').trim();
        if (existing.length >= 32) return existing;
      }
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
      return generated;
    } catch {
      // Fallback to deployment-consistent derivation below if filesystem is read-only
    }
  }

  // In stateless serverless environments (e.g. Vercel without SESSION_SECRET env var),
  // derive a deployment-consistent key so separate Lambda instances verify each other's tokens.
  const deploymentSignals = [
    process.env.VERCEL_PROJECT_ID,
    process.env.VERCEL_ORG_ID,
    process.env.VERCEL_DEPLOYMENT_ID,
    process.env.VERCEL_GIT_COMMIT_SHA,
    process.env.VERCEL_URL,
    process.env.APP_URL,
    process.cwd(),
    readSafeFile(path.resolve(process.cwd(), 'package.json')),
  ]
    .filter(Boolean)
    .join('|');

  return crypto
    .createHash('sha256')
    .update(deploymentSignals || crypto.randomBytes(32).toString('hex'))
    .digest('hex');
}

const SESSION_SECRET = resolveSessionSecret();

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isValidSixCharPassword(password: unknown): password is string {
  if (typeof password !== 'string') return false;
  return Array.from(password).length === 6;
}

export function hashActionPassword(password: string): {
  hash: string;
  salt: string;
} {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyActionPassword(
  password: string,
  expectedHash?: string,
  salt?: string,
): boolean {
  if (!password || !expectedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(expectedHash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function createSessionToken(
  userId: string,
  snapshot?: SignedUserSnapshot,
): string {
  const payloadObj: Record<string, unknown> = {
    sub: userId,
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  if (snapshot) {
    payloadObj.u = snapshot;
  }
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionTokenPayload(token: string): {
  sub: string;
  snapshot?: SignedUserSnapshot;
} | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { sub?: unknown; exp?: unknown; u?: unknown };
    if (
      typeof parsed.sub !== 'string' ||
      !parsed.sub ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    const snapshot =
      parsed.u && typeof parsed.u === 'object'
        ? (parsed.u as SignedUserSnapshot)
        : undefined;
    return { sub: parsed.sub, snapshot };
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string): string | null {
  return verifySessionTokenPayload(token)?.sub ?? null;
}
