import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type {
  AvailableUserOption,
  BloodType,
  DominantFoot,
  FinanceCategory,
  FinanceEntry,
  FinanceType,
  GroupMember,
  GroupSummary,
  MatchEvent,
  MatchEventType,
  PeladaSession,
  PlayerProfile,
  PlayerStatsSummary,
  SkillRatings,
  TeamRoster,
  UserRole,
} from '../src/types.ts';
import { getAttendanceDeadlineMs } from '../src/utils/peladaTime.ts';
import { isValidPhone, normalizePhone } from '../src/utils/phone.ts';
import {
  getSportConfig,
  isValidSportType,
  type SportType,
} from '../src/utils/sportConfig.ts';
import {
  createSessionToken,
  hashActionPassword,
  isValidSixCharPassword,
  SESSION_TTL_MS,
  type SignedUserSnapshot,
  verifyActionPassword,
  verifySessionTokenPayload,
} from './security.ts';
import {
  type AppDatabase,
  computeFinalRating,
  drawBalancedTeams,
  getDb,
  getGroupMemberProfiles,
  sanitizeGroup,
  sanitizeUser,
  saveDb,
  syncRecurringPeladas,
  type StoredGroup,
  type StoredUser,
} from './store.ts';

const VALID_FEET: DominantFoot[] = ['Destro', 'Canhoto', 'Ambidestro'];

const VALID_BLOOD_TYPES: BloodType[] = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
  'Não informado',
];

const VALID_CATEGORIES: FinanceCategory[] = [
  'Mensalidade',
  'Diária Avulsa',
  'Aluguel de Quadra',
  'Material/Coletes',
  'Confraternização',
  'Outros',
];

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2_500_000) return false;
  if (trimmed.startsWith('/src/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function clampSkill(value: unknown, fallback = 7): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(10, Math.round(num)));
}

function normalizeSkills(input: unknown, fallback: SkillRatings): SkillRatings {
  if (!input || typeof input !== 'object') return fallback;
  const obj = input as Record<string, unknown>;
  return {
    habilidade: clampSkill(obj.habilidade, fallback.habilidade),
    preparoFisico: clampSkill(obj.preparoFisico, fallback.preparoFisico),
    chute: clampSkill(obj.chute, fallback.chute),
    defesa: clampSkill(obj.defesa, fallback.defesa),
    ataque: clampSkill(obj.ataque, fallback.ataque),
  };
}

function normalizePositionForSport(raw: unknown, sportType: SportType): string {
  const cfg = getSportConfig(sportType);
  if (typeof raw === 'string' && cfg.positions.includes(raw.trim())) {
    return raw.trim();
  }
  return cfg.defaultPosition;
}

function normalizePlayStyleForSport(raw: unknown, sportType: SportType): string {
  const cfg = getSportConfig(sportType);
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().slice(0, 80);
  }
  return cfg.defaultPlayStyle;
}

function normalizeLoginName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function matchesUserLogin(user: StoredUser, normalizedTarget: string): boolean {
  if (normalizeLoginName(user.name) === normalizedTarget) return true;
  if (user.username && normalizeLoginName(user.username) === normalizedTarget) {
    return true;
  }
  return false;
}

const SESSION_COOKIE_NAME = 'ql_session';

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return {};
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function getAuthTokenFromReq(req: Request): string {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME] || '';
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.header('x-forwarded-proto');
  return typeof proto === 'string' && proto.split(',')[0].trim() === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function toSignedSnapshot(user: StoredUser): SignedUserSnapshot {
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    phone: normalizePhone(user.phone || ''),
    role: user.role,
    avatarUrl:
      user.avatarUrl && user.avatarUrl.length <= 256 ? user.avatarUrl : '',
    address: user.address || '',
    dominantFoot: VALID_FEET.includes(user.dominantFoot)
      ? user.dominantFoot
      : 'Destro',
    preferredPosition: user.preferredPosition || 'Ala Direito',
    playStyle: user.playStyle || 'Ala veloz / 1x1',
    health: {
      emergencyContact: user.health?.emergencyContact || '',
      healthPlan: user.health?.healthPlan || 'Não informado',
      bloodType: user.health?.bloodType || 'Não informado',
      healthIssues: user.health?.healthIssues || 'Nenhum',
      continuousMedication: user.health?.continuousMedication || 'Nenhum',
    },
    selfSkills: { ...user.selfSkills },
    adminSkills: { ...user.adminSkills },
    finalRating: user.finalRating,
    profileCompleted: Boolean(user.profileCompleted),
    createdAt: user.createdAt,
  };
}

function hydrateUserFromSessionIfMissing(
  db: AppDatabase,
  userId: string,
  snapshot?: SignedUserSnapshot,
): void {
  if (!snapshot || snapshot.id !== userId) return;
  if (db.users.some((u) => u.id === userId)) return;

  const fallbackSkills: SkillRatings = {
    habilidade: 7,
    preparoFisico: 7,
    chute: 7,
    defesa: 7,
    ataque: 7,
  };
  const selfSkills = normalizeSkills(snapshot.selfSkills, fallbackSkills);
  const adminSkills = normalizeSkills(snapshot.adminSkills, selfSkills);
  const restored: StoredUser = {
    id: userId,
    name: typeof snapshot.name === 'string' && snapshot.name.trim() ? snapshot.name.trim() : 'Peladeiro',
    username: typeof snapshot.username === 'string' ? snapshot.username : undefined,
    phone: normalizePhone(snapshot.phone || ''),
    role:
      snapshot.role === 'owner' || snapshot.role === 'admin'
        ? snapshot.role
        : 'player',
    approvalStatus: 'approved',
    active: true,
    avatarUrl: typeof snapshot.avatarUrl === 'string' ? snapshot.avatarUrl : '',
    address: typeof snapshot.address === 'string' ? snapshot.address : '',
    dominantFoot: VALID_FEET.includes(snapshot.dominantFoot as DominantFoot)
      ? (snapshot.dominantFoot as DominantFoot)
      : 'Destro',
    preferredPosition:
      typeof snapshot.preferredPosition === 'string' && snapshot.preferredPosition.trim()
        ? snapshot.preferredPosition
        : 'Ala Direito',
    playStyle:
      typeof snapshot.playStyle === 'string' && snapshot.playStyle.trim()
        ? snapshot.playStyle
        : 'Ala veloz / 1x1',
    health: {
      emergencyContact: snapshot.health?.emergencyContact || '',
      healthPlan: snapshot.health?.healthPlan || 'Não informado',
      bloodType: VALID_BLOOD_TYPES.includes(snapshot.health?.bloodType as BloodType)
        ? (snapshot.health.bloodType as BloodType)
        : 'Não informado',
      healthIssues: snapshot.health?.healthIssues || 'Nenhum',
      continuousMedication: snapshot.health?.continuousMedication || 'Nenhum',
    },
    selfSkills,
    adminSkills,
    finalRating: computeFinalRating(adminSkills),
    adminReviewed: false,
    profileCompleted: Boolean(snapshot.profileCompleted),
    createdAt: snapshot.createdAt || new Date().toISOString(),
  };

  db.users.push(restored);
  saveDb(db);
}

function getActorId(req: Request, dbOverride?: AppDatabase): string {
  const token = getAuthTokenFromReq(req);
  if (!token) return '';
  const verified = verifySessionTokenPayload(token);
  if (!verified) return '';
  if (verified.snapshot) {
    const db = dbOverride || getDb();
    hydrateUserFromSessionIfMissing(db, verified.sub, verified.snapshot);
  }
  return verified.sub;
}

function requireAuthUser(
  db: AppDatabase,
  req: Request,
  res: Response,
  options: { requireCompletedProfile?: boolean } = {},
): StoredUser | null {
  const { requireCompletedProfile = true } = options;
  const actorId = getActorId(req, db);
  if (!actorId) {
    res.status(401).json({
      error: 'Faça login com seu nome e senha de 6 caracteres para continuar.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }
  const user = db.users.find((u) => u.id === actorId && u.active);
  if (!user) {
    res.status(401).json({
      error: 'Sessão inválida ou usuário inativo. Faça login novamente.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }
  if (requireCompletedProfile && !user.profileCompleted) {
    res.status(403).json({
      error: 'Conclua o preenchimento obrigatório da sua ficha de inscrição para acessar as peladas.',
      code: 'PROFILE_INCOMPLETE',
    });
    return null;
  }
  return user;
}

function getActionPasswordFromReq(req: Request): string {
  const headerVal = req.header('x-action-password');
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body.actionPassword === 'string') {
    return body.actionPassword.trim();
  }
  return '';
}

function isAdminRole(role: UserRole): boolean {
  return role === 'owner' || role === 'admin';
}

function isOwnerMember(group: StoredGroup, membership: GroupMember): boolean {
  return membership.role === 'owner' || group.ownerId === membership.playerId;
}

function verifyGroupActionPassword(
  group: StoredGroup,
  req: Request,
  res: Response,
): boolean {
  if (!group.actionPasswordHash || !group.actionPasswordSalt) {
    res.status(428).json({
      error: 'Defina uma senha de alterações para esta pelada antes de continuar.',
      code: 'PASSWORD_SETUP_REQUIRED',
    });
    return false;
  }
  const password = getActionPasswordFromReq(req);
  if (!password) {
    res.status(403).json({
      error: 'Informe a senha da pelada para confirmar esta alteração.',
      code: 'PASSWORD_REQUIRED',
    });
    return false;
  }
  if (!verifyActionPassword(password, group.actionPasswordHash, group.actionPasswordSalt)) {
    res.status(403).json({
      error: 'Senha da pelada incorreta.',
      code: 'INVALID_PASSWORD',
    });
    return false;
  }
  return true;
}

function computeStats(
  peladas: PeladaSession[],
  members: PlayerProfile[],
): Record<string, PlayerStatsSummary> {
  const stats: Record<string, PlayerStatsSummary> = {};
  for (const m of members) {
    stats[m.id] = {
      playerId: m.id,
      goals: 0,
      assists: 0,
      saves: 0,
      matchesAttended: 0,
      craqueVotes: 0,
      craqueTitles: 0,
    };
  }

  for (const pelada of peladas) {
    if (pelada.status === 'completed' || pelada.status === 'live') {
      for (const pid of pelada.presentPlayerIds) {
        if (stats[pid]) stats[pid].matchesAttended += 1;
      }
      for (const ev of pelada.live.events) {
        if (ev.type === 'goal') {
          if (stats[ev.playerId]) stats[ev.playerId].goals += 1;
          if (ev.assistPlayerId && stats[ev.assistPlayerId]) {
            stats[ev.assistPlayerId].assists += 1;
          }
        } else if (ev.type === 'assist') {
          if (stats[ev.playerId]) stats[ev.playerId].assists += 1;
        } else if (ev.type === 'save') {
          if (stats[ev.playerId]) stats[ev.playerId].saves += 1;
        }
      }
    }

    if (pelada.status === 'completed' && pelada.votes.length > 0) {
      const tally: Record<string, number> = {};
      for (const v of pelada.votes) {
        if (stats[v.targetPlayerId]) {
          stats[v.targetPlayerId].craqueVotes += 1;
        }
        tally[v.targetPlayerId] = (tally[v.targetPlayerId] || 0) + 1;
      }
      let maxVotes = 0;
      for (const count of Object.values(tally)) {
        if (count > maxVotes) maxVotes = count;
      }
      if (maxVotes > 0) {
        for (const [pid, count] of Object.entries(tally)) {
          if (count === maxVotes && stats[pid]) {
            stats[pid].craqueTitles += 1;
          }
        }
      }
    }
  }

  return stats;
}

function getGroupActorContext(
  db: AppDatabase,
  groupId: string,
  actorId: string,
  res: Response,
  options: {
    requireAdmin?: boolean;
    requireOwner?: boolean;
    allowPendingSelf?: boolean;
  } = {},
): { group: StoredGroup; membership: GroupMember; user: StoredUser } | null {
  const { requireAdmin = false, requireOwner = false, allowPendingSelf = false } = options;

  const group = db.groups.find((g) => g.id === groupId);
  if (!group) {
    res.status(404).json({ error: 'Pelada não encontrada.' });
    return null;
  }

  if (!actorId) {
    res.status(401).json({
      error: 'Faça login com seu nome e senha de 6 caracteres para continuar.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }

  const user = db.users.find((u) => u.id === actorId && u.active);
  if (!user) {
    res.status(403).json({
      error: 'Perfil selecionado não encontrado ou inativo.',
    });
    return null;
  }

  const membership = group.members.find((m) => m.playerId === actorId && m.active);
  if (!membership) {
    res.status(403).json({
      error: 'Você ainda não faz parte do elenco desta pelada.',
    });
    return null;
  }

  if (membership.approvalStatus === 'rejected') {
    res.status(403).json({
      error: 'Sua inscrição nesta pelada não foi aprovada.',
    });
    return null;
  }

  if (!allowPendingSelf && membership.approvalStatus !== 'approved') {
    res.status(403).json({
      error: 'Sua inscrição ainda aguarda aprovação do dono ou administrador desta pelada.',
    });
    return null;
  }

  if (requireOwner && !isOwnerMember(group, membership)) {
    res.status(403).json({
      error: 'Ação exclusiva do dono da pelada.',
    });
    return null;
  }

  if (requireAdmin && !isAdminRole(membership.role)) {
    res.status(403).json({
      error: 'Ação restrita ao dono e aos administradores desta pelada.',
    });
    return null;
  }

  return { group, membership, user };
}

function buildGroupSummaries(db: AppDatabase, actorId?: string): GroupSummary[] {
  const userMap = new Map(db.users.map((u) => [u.id, u]));
  return db.groups
    .map((group) => {
      const membership = actorId
        ? group.members.find((m) => m.playerId === actorId && m.active)
        : undefined;
      const isMember = Boolean(membership && membership.approvalStatus === 'approved');

      const approvedMembers = group.members.filter((m) => {
        const u = userMap.get(m.playerId);
        return Boolean(u && u.active && m.active && m.approvalStatus === 'approved');
      });
      const pendingMembers = group.members.filter((m) => {
        const u = userMap.get(m.playerId);
        return Boolean(u && u.active && m.active && m.approvalStatus === 'pending');
      });
      const adminCount = approvedMembers.filter((m) => isAdminRole(m.role)).length;
      const ownerId = group.ownerId || group.createdBy;
      const ownerUser = userMap.get(ownerId) || userMap.get(group.createdBy);

      const groupPeladas = db.peladas
        .filter((p) => p.groupId === group.id && p.status !== 'cancelled')
        .sort((a, b) => a.date.localeCompare(b.date));
      const nextMatch =
        groupPeladas.find((p) => p.status === 'live') ||
        groupPeladas.find((p) => p.status === 'scheduled') ||
        groupPeladas[groupPeladas.length - 1];

      const balance = db.finance
        .filter((f) => f.groupId === group.id)
        .reduce(
          (acc, entry) =>
            entry.type === 'income' ? acc + entry.amount : acc - entry.amount,
          0,
        );

      const sportType: SportType = isValidSportType(group.sportType)
        ? group.sportType
        : 'futsal';
      const sportCfg = getSportConfig(sportType);

      return {
        id: group.id,
        name: group.name,
        description: group.description,
        sportType,
        dayOfWeek: group.dayOfWeek,
        time: group.time,
        location: group.location,
        teamCount: group.teamCount,
        playersPerTeam: group.playersPerTeam || sportCfg.defaultPlayersPerTeam,
        autoSchedule: group.autoSchedule,
        ownerId,
        hasActionPassword: Boolean(group.actionPasswordHash && group.actionPasswordSalt),
        memberCount: approvedMembers.length,
        pendingCount: pendingMembers.length,
        adminCount,
        creatorName: ownerUser?.name || 'Organizador',
        isMember,
        myRole: membership ? membership.role : null,
        myApprovalStatus: membership ? membership.approvalStatus : null,
        nextMatchDate: nextMatch?.date,
        nextMatchTime: nextMatch?.time,
        nextMatchStatus: nextMatch?.status,
        balance,
      };
    })
    .sort((a, b) => {
      if (a.isMember !== b.isMember) return a.isMember ? -1 : 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
}

function buildGroupWorkspace(db: AppDatabase, group: StoredGroup) {
  const safeGroup = sanitizeGroup(group);
  const members = getGroupMemberProfiles(db, group);
  const memberIds = new Set(group.members.map((m) => m.playerId));
  const availableUsers: AvailableUserOption[] = db.users
    .filter((u) => u.active && !memberIds.has(u.id))
    .map((u) => ({
      id: u.id,
      name: u.name,
      phone: normalizePhone(u.phone),
      avatarUrl: u.avatarUrl,
      preferredPosition: u.preferredPosition,
      dominantFoot: u.dominantFoot,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const finance = db.finance
    .filter((f) => f.groupId === group.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const peladas = db.peladas
    .filter((p) => p.groupId === group.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  const approvedMembers = members.filter((m) => m.approvalStatus === 'approved');
  const stats = computeStats(peladas, approvedMembers);

  return {
    group: safeGroup,
    members,
    availableUsers,
    finance,
    peladas,
    stats,
  };
}

function createProfileRecord(params: {
  name: string;
  phone: string;
  avatarUrl?: string;
  address?: string;
  dominantFoot?: DominantFoot;
  preferredPosition?: string;
  playStyle?: string;
  health?: Partial<PlayerProfile['health']>;
  selfSkills?: SkillRatings;
  adminSkills?: SkillRatings;
}): StoredUser {
  const defaultSkills: SkillRatings = {
    habilidade: 7,
    preparoFisico: 7,
    chute: 7,
    defesa: 7,
    ataque: 7,
  };
  const selfSkills = params.selfSkills || defaultSkills;
  const adminSkills = params.adminSkills || selfSkills;

  return {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    name: params.name,
    phone: normalizePhone(params.phone),
    role: 'player',
    approvalStatus: 'approved',
    active: true,
    avatarUrl: params.avatarUrl || '',
    address: params.address || '',
    dominantFoot: params.dominantFoot || 'Destro',
    preferredPosition: params.preferredPosition || 'Ala Direito',
    playStyle: params.playStyle || 'Ala veloz / 1x1',
    health: {
      emergencyContact: params.health?.emergencyContact || '',
      healthPlan: params.health?.healthPlan || '',
      bloodType: params.health?.bloodType || 'Não informado',
      healthIssues: params.health?.healthIssues || 'Nenhum',
      continuousMedication: params.health?.continuousMedication || 'Nenhum',
    },
    selfSkills,
    adminSkills,
    finalRating: computeFinalRating(adminSkills),
    adminReviewed: true,
    createdAt: new Date().toISOString(),
  };
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ==========================================
  // SIMPLE AUTH (NAME + 6-CHAR PASSWORD) & MANDATORY FICHA
  // ==========================================

  app.post('/api/auth/register', (req, res) => {
    const db = getDb();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawName = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (rawName.length < 2 || rawName.length > 80) {
      res.status(400).json({ error: 'Informe um nome válido (entre 2 e 80 caracteres).' });
      return;
    }
    if (!isValidSixCharPassword(password)) {
      res.status(400).json({
        error:
          'A senha deve ter exatamente 6 caracteres (pode usar letras, números, acentos ou símbolos).',
      });
      return;
    }

    const normalizedTarget = normalizeLoginName(rawName);
    const exists = db.users.some(
      (u) => u.active && matchesUserLogin(u, normalizedTarget),
    );
    if (exists) {
      res.status(409).json({
        error: 'Já existe uma conta com este nome. Faça login ou informe outro nome.',
      });
      return;
    }

    const { hash, salt } = hashActionPassword(password);
    const defaultSkills: SkillRatings = {
      habilidade: 7,
      preparoFisico: 7,
      chute: 7,
      defesa: 7,
      ataque: 7,
    };

    const newUser: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      name: rawName,
      phone: '',
      role: 'player',
      approvalStatus: 'approved',
      active: true,
      avatarUrl: '',
      address: '',
      dominantFoot: 'Destro',
      preferredPosition: 'Ala Direito',
      playStyle: 'Ala veloz / 1x1',
      health: {
        emergencyContact: '',
        healthPlan: '',
        bloodType: 'Não informado',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { ...defaultSkills },
      adminSkills: { ...defaultSkills },
      finalRating: computeFinalRating(defaultSkills),
      adminReviewed: false,
      profileCompleted: false,
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: new Date().toISOString(),
    };

    db.users.push(newUser);
    saveDb(db);

    const token = createSessionToken(newUser.id, toSignedSnapshot(newUser));
    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  });

  app.post('/api/auth/login', (req, res) => {
    const db = getDb();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawName = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (rawName.length < 2) {
      res.status(400).json({ error: 'Informe seu nome para entrar.' });
      return;
    }
    if (!isValidSixCharPassword(password)) {
      res.status(400).json({
        error:
          'A senha deve ter exatamente 6 caracteres (letras, números, acentos ou símbolos).',
      });
      return;
    }

    const normalizedTarget = normalizeLoginName(rawName);
    const user = db.users.find(
      (u) => u.active && matchesUserLogin(u, normalizedTarget),
    );
    if (!user) {
      res.status(401).json({ error: 'Nome ou senha de 6 caracteres inválidos.' });
      return;
    }

    if (!user.passwordHash || !user.passwordSalt) {
      res.status(428).json({
        error:
          'Primeiro acesso: este cadastro ainda não possui senha definida. Confirme para ativar sua senha de 6 caracteres.',
        code: 'CLAIM_PASSWORD_REQUIRED',
        userName: user.name,
      });
      return;
    }

    if (!verifyActionPassword(password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Nome ou senha de 6 caracteres inválidos.' });
      return;
    }

    const token = createSessionToken(user.id, toSignedSnapshot(user));
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/claim-password', (req, res) => {
    const db = getDb();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawName = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (rawName.length < 2) {
      res.status(400).json({ error: 'Informe seu nome completo.' });
      return;
    }
    if (!isValidSixCharPassword(password)) {
      res.status(400).json({
        error:
          'A senha deve ter exatamente 6 caracteres (pode usar letras, números, acentos ou símbolos).',
      });
      return;
    }

    const normalizedTarget = normalizeLoginName(rawName);
    const user = db.users.find(
      (u) => u.active && matchesUserLogin(u, normalizedTarget),
    );
    if (!user) {
      res.status(404).json({ error: 'Cadastro não encontrado com este nome.' });
      return;
    }
    if (user.passwordHash && user.passwordSalt) {
      res.status(409).json({
        error: 'Este cadastro já possui uma senha configurada. Use a opção Entrar.',
        code: 'ALREADY_CLAIMED',
      });
      return;
    }

    const { hash, salt } = hashActionPassword(password);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    saveDb(db);

    const token = createSessionToken(user.id, toSignedSnapshot(user));
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const db = getDb();
    const user = requireAuthUser(db, req, res, { requireCompletedProfile: false });
    if (!user) return;
    const token = createSessionToken(user.id, toSignedSnapshot(user));
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.put('/api/auth/profile', (req, res) => {
    const db = getDb();
    const user = requireAuthUser(db, req, res, { requireCompletedProfile: false });
    if (!user) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Informe seu nome completo (mínimo 2 caracteres).' });
      return;
    }

    const normalizedName = normalizeLoginName(name);
    const nameConflict = db.users.find(
      (u) => u.id !== user.id && u.active && matchesUserLogin(u, normalizedName),
    );
    if (nameConflict) {
      res.status(409).json({
        error: 'Já existe outro peladeiro cadastrado com este nome.',
      });
      return;
    }

    const phone = normalizePhone(String(body.phone || ''));
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'Informe um número de telefone válido com DDD.' });
      return;
    }
    const phoneConflict = db.users.find(
      (u) => u.id !== user.id && u.active && normalizePhone(u.phone) === phone,
    );
    if (phoneConflict) {
      res.status(409).json({
        error: 'Este telefone já está vinculado a outro peladeiro.',
      });
      return;
    }

    const address = typeof body.address === 'string' ? body.address.trim().slice(0, 200) : '';
    if (address.length < 3) {
      res.status(400).json({ error: 'Informe seu endereço na ficha de inscrição.' });
      return;
    }

    const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : user.avatarUrl;
    if (!isSafeImageUrl(avatarUrl)) {
      res.status(400).json({ error: 'Formato de foto inválido ou muito grande.' });
      return;
    }

    const rawHealth = (body.health && typeof body.health === 'object'
      ? body.health
      : {}) as Record<string, unknown>;
    const emergencyContact =
      typeof rawHealth.emergencyContact === 'string'
        ? rawHealth.emergencyContact.trim().slice(0, 120)
        : '';
    if (emergencyContact.length < 3) {
      res.status(400).json({
        error: 'Informe um contato de emergência válido na sua ficha.',
      });
      return;
    }

    const dominantFoot: DominantFoot = VALID_FEET.includes(body.dominantFoot as DominantFoot)
      ? (body.dominantFoot as DominantFoot)
      : user.dominantFoot || 'Destro';
    const preferredPosition =
      typeof body.preferredPosition === 'string' && body.preferredPosition.trim()
        ? body.preferredPosition.trim().slice(0, 60)
        : user.preferredPosition || 'Ala Direito';
    const playStyle =
      typeof body.playStyle === 'string' && body.playStyle.trim()
        ? body.playStyle.trim().slice(0, 80)
        : user.playStyle || 'Ala veloz / 1x1';
    const bloodType: BloodType = VALID_BLOOD_TYPES.includes(rawHealth.bloodType as BloodType)
      ? (rawHealth.bloodType as BloodType)
      : user.health.bloodType || 'Não informado';
    const selfSkills = normalizeSkills(body.selfSkills, user.selfSkills);

    user.name = name;
    user.phone = phone;
    user.avatarUrl = avatarUrl;
    user.address = address;
    user.dominantFoot = dominantFoot;
    user.preferredPosition = preferredPosition;
    user.playStyle = playStyle;
    user.health = {
      emergencyContact,
      healthPlan:
        typeof rawHealth.healthPlan === 'string'
          ? rawHealth.healthPlan.trim().slice(0, 100) || 'Não informado'
          : user.health.healthPlan || 'Não informado',
      bloodType,
      healthIssues:
        typeof rawHealth.healthIssues === 'string'
          ? rawHealth.healthIssues.trim().slice(0, 250) || 'Nenhum'
          : user.health.healthIssues || 'Nenhum',
      continuousMedication:
        typeof rawHealth.continuousMedication === 'string'
          ? rawHealth.continuousMedication.trim().slice(0, 250) || 'Nenhum'
          : user.health.continuousMedication || 'Nenhum',
    };
    user.selfSkills = selfSkills;
    if (!user.adminReviewed) {
      user.adminSkills = { ...selfSkills };
      user.finalRating = computeFinalRating(selfSkills);
    }
    user.profileCompleted = true;

    saveDb(db);
    const token = createSessionToken(user.id, toSignedSnapshot(user));
    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(user) });
  });

  // ==========================================
  // PELADAS FIXAS (AUTHENTICATED ACCESS)
  // ==========================================

  app.get('/api/groups', (req, res) => {
    const db = getDb();
    const user = requireAuthUser(db, req, res, { requireCompletedProfile: false });
    if (!user) return;
    syncRecurringPeladas(db);
    const groups = buildGroupSummaries(db, user.id);
    res.json({ groups });
  });

  // Lookup player globally by phone number (authenticated)
  app.post('/api/players/lookup', (req, res) => {
    const db = getDb();
    const actor = requireAuthUser(db, req, res);
    if (!actor) return;
    const phone = normalizePhone(String(req.body?.phone || ''));
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'Informe um número de telefone válido com DDD.' });
      return;
    }
    const user = db.users.find((u) => normalizePhone(u.phone) === phone && u.active);
    if (!user) {
      res.json({ found: false });
      return;
    }
    res.json({ found: true, user: sanitizeUser(user) });
  });

  // Create a new fixed pelada — authenticated creator becomes OWNER and sets actionPassword
  app.post('/api/groups', (req, res) => {
    const db = getDb();
    const creator = requireAuthUser(db, req, res, { requireCompletedProfile: true });
    if (!creator) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    if (name.length < 2) {
      res.status(400).json({ error: 'Informe um nome válido para a pelada.' });
      return;
    }

    const actionPassword =
      typeof body.actionPassword === 'string' ? body.actionPassword.trim() : '';
    if (actionPassword.length < 4 || actionPassword.length > 40) {
      res.status(400).json({
        error: 'Crie uma senha de alteração com pelo menos 4 caracteres.',
      });
      return;
    }

    const sportType: SportType = isValidSportType(body.sportType)
      ? body.sportType
      : 'futsal';
    const sportCfg = getSportConfig(sportType);

    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
    const dayOfWeek = Math.max(0, Math.min(6, Number(body.dayOfWeek) || 0));
    const time =
      typeof body.time === 'string' && /^\d{2}:\d{2}$/.test(body.time)
        ? body.time
        : '20:30';
    const location =
      typeof body.location === 'string' && body.location.trim()
        ? body.location.trim().slice(0, 120)
        : sportCfg.venueLabel;
    const teamCount = Math.max(2, Math.min(6, Number(body.teamCount) || 2));
    const playersPerTeam = Math.max(
      3,
      Math.min(11, Number(body.playersPerTeam) || sportCfg.defaultPlayersPerTeam),
    );
    const autoSchedule = body.autoSchedule === undefined ? true : Boolean(body.autoSchedule);

    const { hash, salt } = hashActionPassword(actionPassword);
    const creatorSkills = { ...creator.selfSkills };
    const newGroup: StoredGroup = {
      id: `grp-${crypto.randomUUID().slice(0, 8)}`,
      name,
      description,
      sportType,
      dayOfWeek,
      time,
      location,
      teamCount,
      playersPerTeam,
      autoSchedule,
      ownerId: creator.id,
      actionPasswordHash: hash,
      actionPasswordSalt: salt,
      createdBy: creator.id,
      createdAt: new Date().toISOString(),
      members: [
        {
          playerId: creator.id,
          role: 'owner',
          approvalStatus: 'approved',
          active: true,
          dominantFoot: creator.dominantFoot || 'Destro',
          preferredPosition: sportCfg.defaultPosition,
          playStyle: sportCfg.defaultPlayStyle,
          selfSkills: { ...creatorSkills },
          adminSkills: { ...creatorSkills },
          finalRating: computeFinalRating(creatorSkills),
          adminReviewed: true,
          joinedAt: new Date().toISOString(),
        },
      ],
    };

    db.groups.push(newGroup);
    syncRecurringPeladas(db);
    saveDb(db);

    const summary = buildGroupSummaries(db, creator.id).find((g) => g.id === newGroup.id);
    res.status(201).json({
      group: sanitizeGroup(newGroup),
      summary,
      workspace: buildGroupWorkspace(db, newGroup),
      actor: sanitizeUser(creator),
    });
  });

  // Setup or update pelada action password
  app.post('/api/groups/:groupId/setup-password', (req, res) => {
    const db = getDb();
    const actorId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), actorId, res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const { group, membership } = ctx;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const newPassword =
      typeof body.newPassword === 'string'
        ? body.newPassword.trim()
        : typeof body.actionPassword === 'string'
          ? body.actionPassword.trim()
          : '';

    if (newPassword.length < 4 || newPassword.length > 40) {
      res.status(400).json({
        error: 'A senha da pelada deve ter entre 4 e 40 caracteres.',
      });
      return;
    }

    const alreadyHasPassword = Boolean(group.actionPasswordHash && group.actionPasswordSalt);
    if (alreadyHasPassword) {
      if (!isOwnerMember(group, membership)) {
        res.status(403).json({
          error: 'Apenas o dono da pelada pode alterar a senha já configurada.',
        });
        return;
      }
      const currentPassword =
        typeof body.currentPassword === 'string' ? body.currentPassword.trim() : '';
      if (!verifyActionPassword(currentPassword, group.actionPasswordHash, group.actionPasswordSalt)) {
        res.status(403).json({ error: 'Senha atual incorreta.' });
        return;
      }
    }

    const { hash, salt } = hashActionPassword(newPassword);
    group.actionPasswordHash = hash;
    group.actionPasswordSalt = salt;
    saveDb(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // Request enrollment in this pelada (requires completed Ficha; enters as PENDING until Owner/Admin approves)
  app.post('/api/groups/:groupId/join', (req, res) => {
    const groupId = String(req.params.groupId);
    const db = getDb();
    const user = requireAuthUser(db, req, res, { requireCompletedProfile: true });
    if (!user) return;

    const group = db.groups.find((g) => g.id === groupId);
    if (!group) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }

    const sportType: SportType = isValidSportType(group.sportType)
      ? group.sportType
      : 'futsal';
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const dominantFoot: DominantFoot = VALID_FEET.includes(body.dominantFoot as DominantFoot)
      ? (body.dominantFoot as DominantFoot)
      : user.dominantFoot || 'Destro';
    const preferredPosition = normalizePositionForSport(
      body.preferredPosition ?? user.preferredPosition,
      sportType,
    );
    const playStyle = normalizePlayStyleForSport(body.playStyle ?? user.playStyle, sportType);
    const selfSkills = normalizeSkills(body.selfSkills, user.selfSkills);

    const existing = group.members.find((m) => m.playerId === user.id);
    if (existing) {
      if (existing.approvalStatus === 'approved' && existing.active) {
        saveDb(db);
        res.json({
          status: 'approved',
          workspace: buildGroupWorkspace(db, group),
          actor: sanitizeUser(user),
        });
        return;
      }
      existing.active = true;
      existing.approvalStatus = 'pending';
      existing.isGuestInvite = false;
      existing.invitedById = undefined;
      existing.invitedByName = undefined;
      existing.inviteNote = undefined;
      existing.dominantFoot = dominantFoot;
      existing.preferredPosition = preferredPosition;
      existing.playStyle = playStyle;
      existing.selfSkills = selfSkills;
      existing.adminSkills = { ...selfSkills };
      existing.finalRating = computeFinalRating(selfSkills);
      existing.adminReviewed = false;
    } else {
      group.members.push({
        playerId: user.id,
        role: 'player',
        approvalStatus: 'pending',
        active: true,
        dominantFoot,
        preferredPosition,
        playStyle,
        selfSkills,
        adminSkills: { ...selfSkills },
        finalRating: computeFinalRating(selfSkills),
        adminReviewed: false,
        isGuestInvite: false,
        joinedAt: new Date().toISOString(),
      });
    }

    saveDb(db);
    res.json({
      status: 'pending',
      workspace: buildGroupWorkspace(db, group),
      actor: sanitizeUser(user),
    });
  });

  // Invite a guest using the exact Registration Ficha format (any approved member -> goes to Owner/Admin for approval)
  app.post('/api/groups/:groupId/invite', (req, res) => {
    const groupId = String(req.params.groupId);
    const db = getDb();
    const inviter = requireAuthUser(db, req, res, { requireCompletedProfile: true });
    if (!inviter) return;

    const ctx = getGroupActorContext(db, groupId, inviter.id, res);
    if (!ctx) return;

    const { group } = ctx;
    const sportType: SportType = isValidSportType(group.sportType)
      ? group.sportType
      : 'futsal';
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    const guestName =
      typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
    if (guestName.length < 2) {
      res.status(400).json({ error: 'Informe o nome completo do convidado.' });
      return;
    }

    const guestPhone = normalizePhone(String(body.phone || ''));
    if (!isValidPhone(guestPhone)) {
      res.status(400).json({ error: 'Informe o telefone com DDD do convidado.' });
      return;
    }

    const address = typeof body.address === 'string' ? body.address.trim().slice(0, 200) : '';
    if (address.length < 3) {
      res.status(400).json({ error: 'Informe o endereço do convidado na ficha de convite.' });
      return;
    }

    const rawHealth = (body.health && typeof body.health === 'object'
      ? body.health
      : {}) as Record<string, unknown>;
    const emergencyContact =
      typeof rawHealth.emergencyContact === 'string'
        ? rawHealth.emergencyContact.trim().slice(0, 120)
        : '';
    if (emergencyContact.length < 3) {
      res.status(400).json({
        error: 'Informe um contato de emergência válido na ficha do convidado.',
      });
      return;
    }

    const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
    if (!isSafeImageUrl(avatarUrl)) {
      res.status(400).json({ error: 'Formato de foto inválido ou muito grande.' });
      return;
    }

    const dominantFoot: DominantFoot = VALID_FEET.includes(body.dominantFoot as DominantFoot)
      ? (body.dominantFoot as DominantFoot)
      : 'Destro';
    const preferredPosition = normalizePositionForSport(body.preferredPosition, sportType);
    const playStyle = normalizePlayStyleForSport(body.playStyle, sportType);
    const defaultSkills: SkillRatings = {
      habilidade: 7,
      preparoFisico: 7,
      chute: 7,
      defesa: 7,
      ataque: 7,
    };
    const selfSkills = normalizeSkills(body.selfSkills, defaultSkills);
    const bloodType: BloodType = VALID_BLOOD_TYPES.includes(rawHealth.bloodType as BloodType)
      ? (rawHealth.bloodType as BloodType)
      : 'Não informado';
    const inviteNote =
      typeof body.inviteNote === 'string' ? body.inviteNote.trim().slice(0, 160) : undefined;

    let guestUser = db.users.find(
      (u) => normalizePhone(u.phone) === guestPhone && u.active,
    );

    if (!guestUser) {
      guestUser = createProfileRecord({
        name: guestName,
        phone: guestPhone,
        avatarUrl,
        address,
        dominantFoot,
        preferredPosition,
        playStyle,
        health: {
          emergencyContact,
          healthPlan:
            typeof rawHealth.healthPlan === 'string'
              ? rawHealth.healthPlan.trim().slice(0, 100) || 'Não informado'
              : 'Não informado',
          bloodType,
          healthIssues:
            typeof rawHealth.healthIssues === 'string'
              ? rawHealth.healthIssues.trim().slice(0, 250) || 'Nenhum'
              : 'Nenhum',
          continuousMedication:
            typeof rawHealth.continuousMedication === 'string'
              ? rawHealth.continuousMedication.trim().slice(0, 250) || 'Nenhum'
              : 'Nenhum',
        },
        selfSkills,
        adminSkills: selfSkills,
      });
      guestUser.profileCompleted = true;
      guestUser.adminReviewed = false;
      db.users.push(guestUser);
    }

    const existingMember = group.members.find((m) => m.playerId === guestUser!.id);
    if (existingMember) {
      if (existingMember.approvalStatus === 'approved' && existingMember.active) {
        res.status(409).json({ error: 'Este peladeiro já faz parte desta pelada.' });
        return;
      }
      if (existingMember.approvalStatus === 'pending' && existingMember.active) {
        res.status(409).json({
          error: 'Este peladeiro já está na fila aguardando aprovação do dono/admin.',
        });
        return;
      }
      existingMember.active = true;
      existingMember.approvalStatus = 'pending';
      existingMember.dominantFoot = dominantFoot;
      existingMember.preferredPosition = preferredPosition;
      existingMember.playStyle = playStyle;
      existingMember.selfSkills = selfSkills;
      existingMember.adminSkills = { ...selfSkills };
      existingMember.finalRating = computeFinalRating(selfSkills);
      existingMember.adminReviewed = false;
      existingMember.isGuestInvite = true;
      existingMember.invitedById = inviter.id;
      existingMember.invitedByName = inviter.name;
      existingMember.inviteNote = inviteNote;
    } else {
      group.members.push({
        playerId: guestUser.id,
        role: 'player',
        approvalStatus: 'pending',
        active: true,
        dominantFoot,
        preferredPosition,
        playStyle,
        selfSkills,
        adminSkills: { ...selfSkills },
        finalRating: computeFinalRating(selfSkills),
        adminReviewed: false,
        isGuestInvite: true,
        invitedById: inviter.id,
        invitedByName: inviter.name,
        inviteNote,
        joinedAt: new Date().toISOString(),
      });
    }

    saveDb(db);
    res.status(201).json({
      workspace: buildGroupWorkspace(db, group),
    });
  });

  // Full isolated workspace for a pelada (authenticated access)
  app.get('/api/groups/:groupId', (req, res) => {
    const db = getDb();
    const user = requireAuthUser(db, req, res, { requireCompletedProfile: true });
    if (!user) return;
    const group = db.groups.find((g) => g.id === String(req.params.groupId));
    if (!group) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    syncRecurringPeladas(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // Update fixed pelada settings (owner or admin)
  app.put('/api/groups/:groupId', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const body = req.body as Record<string, unknown>;
    const { group } = ctx;

    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      group.name = body.name.trim().slice(0, 100);
    }
    if (typeof body.description === 'string') {
      group.description = body.description.trim().slice(0, 240);
    }
    if (isValidSportType(body.sportType)) {
      group.sportType = body.sportType;
    }
    if (body.dayOfWeek !== undefined) {
      group.dayOfWeek = Math.max(0, Math.min(6, Number(body.dayOfWeek) || 0));
    }
    if (typeof body.time === 'string' && /^\d{2}:\d{2}$/.test(body.time)) {
      group.time = body.time;
    }
    if (typeof body.location === 'string' && body.location.trim()) {
      group.location = body.location.trim().slice(0, 120);
    }
    if (body.teamCount !== undefined) {
      group.teamCount = Math.max(2, Math.min(6, Number(body.teamCount) || 2));
    }
    if (body.playersPerTeam !== undefined) {
      group.playersPerTeam = Math.max(3, Math.min(11, Number(body.playersPerTeam) || 5));
    }
    if (typeof body.autoSchedule === 'boolean') {
      group.autoSchedule = body.autoSchedule;
    }

    syncRecurringPeladas(db);
    saveDb(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // Delete fixed pelada (OWNER ONLY)
  app.delete('/api/groups/:groupId', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireOwner: true,
    });
    if (!ctx) return;

    const groupId = ctx.group.id;
    db.groups = db.groups.filter((g) => g.id !== groupId);
    db.finance = db.finance.filter((f) => f.groupId !== groupId);
    db.peladas = db.peladas.filter((p) => p.groupId !== groupId);
    saveDb(db);
    res.json({ deletedId: groupId });
  });

  // ==========================================
  // GROUP MEMBERS, APPROVALS, ADMINS & SKILLS
  // ==========================================

  // Insert existing OR new athlete directly into pelada (requires Owner/Admin + actionPassword!)
  app.post('/api/groups/:groupId/members', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const { group, membership: requesterMembership } = ctx;
    if (!verifyGroupActionPassword(group, req, res)) return;

    const body = req.body as Record<string, unknown>;
    const canElectAdmin = isOwnerMember(group, requesterMembership);
    const requestedRole: UserRole =
      body.role === 'admin' && canElectAdmin ? 'admin' : 'player';
    const sportType: SportType = isValidSportType(group.sportType)
      ? group.sportType
      : 'futsal';
    const sportCfg = getSportConfig(sportType);

    // Mode 1: Add existing platform user by id
    if (typeof body.existingUserId === 'string' && body.existingUserId.trim()) {
      const targetUser = db.users.find((u) => u.id === body.existingUserId && u.active);
      if (!targetUser) {
        res.status(404).json({ error: 'Atleta não encontrado no sistema.' });
        return;
      }
      const existingMember = group.members.find((m) => m.playerId === targetUser.id);
      if (existingMember) {
        existingMember.active = true;
        existingMember.approvalStatus = 'approved';
        if (existingMember.role !== 'owner' && canElectAdmin) {
          existingMember.role = requestedRole;
        }
      } else {
        const skills = { ...targetUser.selfSkills };
        group.members.push({
          playerId: targetUser.id,
          role: requestedRole,
          approvalStatus: 'approved',
          active: true,
          dominantFoot: targetUser.dominantFoot || 'Destro',
          preferredPosition: normalizePositionForSport(
            body.preferredPosition || targetUser.preferredPosition,
            sportType,
          ),
          playStyle: normalizePlayStyleForSport(body.playStyle, sportType),
          selfSkills: { ...skills },
          adminSkills: { ...skills },
          finalRating: computeFinalRating(skills),
          adminReviewed: true,
          joinedAt: new Date().toISOString(),
        });
      }
      saveDb(db);
      res.status(201).json(buildGroupWorkspace(db, group));
      return;
    }

    // Mode 2: Create/link by phone + name
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const phone = normalizePhone(String(body.phone || ''));
    if (!isValidPhone(phone)) {
      res.status(400).json({ error: 'Informe um número de telefone válido com DDD.' });
      return;
    }

    const existingByPhone = db.users.find(
      (u) => normalizePhone(u.phone) === phone && u.active,
    );

    const dominantFoot: DominantFoot = VALID_FEET.includes(body.dominantFoot as DominantFoot)
      ? (body.dominantFoot as DominantFoot)
      : existingByPhone?.dominantFoot || 'Destro';
    const preferredPosition = normalizePositionForSport(
      body.preferredPosition,
      sportType,
    );
    const playStyle = normalizePlayStyleForSport(body.playStyle, sportType);

    const defaultSkills: SkillRatings = {
      habilidade: 7,
      preparoFisico: 7,
      chute: 7,
      defesa: 7,
      ataque: 7,
    };
    const selfSkills = normalizeSkills(body.selfSkills, defaultSkills);
    const adminSkills = normalizeSkills(body.adminSkills, selfSkills);

    if (existingByPhone) {
      const existingMember = group.members.find((m) => m.playerId === existingByPhone.id);
      if (existingMember) {
        existingMember.active = true;
        existingMember.approvalStatus = 'approved';
        existingMember.dominantFoot = dominantFoot;
        existingMember.preferredPosition = preferredPosition;
        existingMember.playStyle = playStyle;
        existingMember.selfSkills = selfSkills;
        existingMember.adminSkills = adminSkills;
        existingMember.finalRating = computeFinalRating(adminSkills);
        existingMember.adminReviewed = true;
      } else {
        group.members.push({
          playerId: existingByPhone.id,
          role: requestedRole,
          approvalStatus: 'approved',
          active: body.active === undefined ? true : Boolean(body.active),
          dominantFoot,
          preferredPosition,
          playStyle,
          selfSkills,
          adminSkills,
          finalRating: computeFinalRating(adminSkills),
          adminReviewed: true,
          joinedAt: new Date().toISOString(),
        });
      }
      saveDb(db);
      res.status(201).json(buildGroupWorkspace(db, group));
      return;
    }

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Informe o nome completo do peladeiro.' });
      return;
    }

    const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
    if (!isSafeImageUrl(avatarUrl)) {
      res.status(400).json({ error: 'Formato de foto inválido ou muito grande.' });
      return;
    }

    const rawHealth = (body.health && typeof body.health === 'object'
      ? body.health
      : {}) as Record<string, unknown>;
    const bloodType: BloodType = VALID_BLOOD_TYPES.includes(rawHealth.bloodType as BloodType)
      ? (rawHealth.bloodType as BloodType)
      : 'Não informado';

    const newUser = createProfileRecord({
      name,
      phone,
      avatarUrl,
      address: typeof body.address === 'string' ? body.address.trim().slice(0, 200) : '',
      dominantFoot,
      preferredPosition: preferredPosition || sportCfg.defaultPosition,
      playStyle,
      health: {
        emergencyContact:
          typeof rawHealth.emergencyContact === 'string'
            ? rawHealth.emergencyContact.trim().slice(0, 120)
            : '',
        healthPlan:
          typeof rawHealth.healthPlan === 'string'
            ? rawHealth.healthPlan.trim().slice(0, 100)
            : '',
        bloodType,
        healthIssues:
          typeof rawHealth.healthIssues === 'string'
            ? rawHealth.healthIssues.trim().slice(0, 250)
            : 'Nenhum',
        continuousMedication:
          typeof rawHealth.continuousMedication === 'string'
            ? rawHealth.continuousMedication.trim().slice(0, 250)
            : 'Nenhum',
      },
      selfSkills,
      adminSkills,
    });

    db.users.push(newUser);
    group.members.push({
      playerId: newUser.id,
      role: requestedRole,
      approvalStatus: 'approved',
      active: body.active === undefined ? true : Boolean(body.active),
      dominantFoot,
      preferredPosition,
      playStyle,
      selfSkills,
      adminSkills,
      finalRating: computeFinalRating(adminSkills),
      adminReviewed: true,
      joinedAt: new Date().toISOString(),
    });
    saveDb(db);
    res.status(201).json(buildGroupWorkspace(db, group));
  });

  // Approve pending player registration (Owner or Admin + actionPassword)
  app.post('/api/groups/:groupId/members/:playerId/approve', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const { group } = ctx;
    if (!verifyGroupActionPassword(group, req, res)) return;

    const targetId = String(req.params.playerId);
    const member = group.members.find((m) => m.playerId === targetId);
    if (!member) {
      res.status(404).json({ error: 'Solicitação de cadastro não encontrada.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    if (body.adminSkills) {
      member.adminSkills = normalizeSkills(body.adminSkills, member.adminSkills);
      member.finalRating = computeFinalRating(member.adminSkills);
    }
    member.approvalStatus = 'approved';
    member.active = true;
    member.adminReviewed = true;

    saveDb(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // Reject pending player registration (Owner or Admin)
  app.post('/api/groups/:groupId/members/:playerId/reject', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const { group } = ctx;
    const targetId = String(req.params.playerId);
    const member = group.members.find((m) => m.playerId === targetId);
    if (!member) {
      res.status(404).json({ error: 'Solicitação de cadastro não encontrada.' });
      return;
    }
    if (member.role === 'owner' || group.ownerId === targetId) {
      res.status(400).json({ error: 'Não é possível recusar o dono da pelada.' });
      return;
    }

    member.approvalStatus = 'rejected';
    member.active = false;
    saveDb(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // Update member characteristics (self OR Owner/Admin), review rating (Owner/Admin), elect Admin (Owner only)
  app.put('/api/groups/:groupId/members/:playerId', (req, res) => {
    const db = getDb();
    const actorId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), actorId, res, {
      allowPendingSelf: true,
    });
    if (!ctx) return;

    const targetId = String(req.params.playerId);
    const { group, membership: requesterMembership } = ctx;
    const isAdmin = isAdminRole(requesterMembership.role);
    const isOwner = isOwnerMember(group, requesterMembership);
    const isSelf = actorId === targetId;

    if (!isAdmin && !isSelf) {
      res.status(403).json({
        error: 'Você só pode editar as suas próprias características.',
      });
      return;
    }

    const memberIdx = group.members.findIndex((m) => m.playerId === targetId);
    const userIdx = db.users.findIndex((u) => u.id === targetId);
    if (memberIdx === -1 || userIdx === -1) {
      res.status(404).json({ error: 'Peladeiro não encontrado nesta pelada.' });
      return;
    }

    const currentMember = group.members[memberIdx];
    const currentUser = db.users[userIdx];
    const body = req.body as Record<string, unknown>;
    const sportType: SportType = isValidSportType(group.sportType)
      ? group.sportType
      : 'futsal';

    if (body.avatarUrl !== undefined && !isSafeImageUrl(body.avatarUrl)) {
      res.status(400).json({ error: 'Formato de imagem inválido ou muito grande.' });
      return;
    }

    // Validate phone change uniqueness
    let nextPhone = normalizePhone(currentUser.phone);
    if (typeof body.phone === 'string' && body.phone.trim()) {
      const normalized = normalizePhone(body.phone);
      if (!isValidPhone(normalized)) {
        res.status(400).json({ error: 'Informe um número de telefone válido com DDD.' });
        return;
      }
      const conflict = db.users.find(
        (u) => u.id !== targetId && normalizePhone(u.phone) === normalized && u.active,
      );
      if (conflict) {
        res.status(409).json({
          error: 'Este número de telefone já está cadastrado para outro peladeiro.',
        });
        return;
      }
      nextPhone = normalized;
    }

    let nextRole = currentMember.role;
    let nextActive = currentMember.active;

    if (body.role === 'admin' || body.role === 'player') {
      if (currentMember.role === 'owner' || group.ownerId === targetId) {
        res.status(400).json({
          error: 'O dono da pelada não pode perder o status de proprietário.',
        });
        return;
      } else if (body.role !== currentMember.role) {
        if (!isOwner) {
          res.status(403).json({
            error: 'Apenas o dono da pelada pode eleger ou remover administradores.',
          });
          return;
        }
        if (currentMember.approvalStatus !== 'approved') {
          res.status(400).json({
            error: 'Aprove a inscrição do peladeiro antes de elegê-lo administrador.',
          });
          return;
        }
        nextRole = body.role;
      }
    }

    if (isAdmin && typeof body.active === 'boolean') {
      if ((currentMember.role === 'owner' || group.ownerId === targetId) && !body.active) {
        res.status(400).json({ error: 'O dono da pelada não pode ser desativado.' });
        return;
      }
      nextActive = body.active;
    }

    const rawHealth = (body.health && typeof body.health === 'object'
      ? body.health
      : {}) as Record<string, unknown>;

    const nextSelfSkills = body.selfSkills
      ? normalizeSkills(body.selfSkills, currentMember.selfSkills)
      : currentMember.selfSkills;

    const nextAdminSkills =
      isAdmin && body.adminSkills
        ? normalizeSkills(body.adminSkills, currentMember.adminSkills)
        : currentMember.adminSkills;

    const nextAdminReviewed =
      isAdmin && body.adminSkills ? true : currentMember.adminReviewed;

    const nextFoot: DominantFoot = VALID_FEET.includes(body.dominantFoot as DominantFoot)
      ? (body.dominantFoot as DominantFoot)
      : currentMember.dominantFoot;
    const nextPosition =
      body.preferredPosition !== undefined
        ? normalizePositionForSport(body.preferredPosition, sportType)
        : currentMember.preferredPosition;
    const nextPlayStyle =
      body.playStyle !== undefined
        ? normalizePlayStyleForSport(body.playStyle, sportType)
        : currentMember.playStyle;

    // Personal & health identity stays shared on user
    db.users[userIdx] = {
      ...currentUser,
      name:
        typeof body.name === 'string' && body.name.trim().length >= 2
          ? body.name.trim().slice(0, 80)
          : currentUser.name,
      phone: nextPhone,
      avatarUrl:
        typeof body.avatarUrl === 'string'
          ? body.avatarUrl.trim()
          : currentUser.avatarUrl,
      address:
        typeof body.address === 'string'
          ? body.address.trim().slice(0, 200)
          : currentUser.address,
      health: {
        emergencyContact:
          typeof rawHealth.emergencyContact === 'string'
            ? rawHealth.emergencyContact.trim().slice(0, 120)
            : currentUser.health.emergencyContact,
        healthPlan:
          typeof rawHealth.healthPlan === 'string'
            ? rawHealth.healthPlan.trim().slice(0, 100)
            : currentUser.health.healthPlan,
        bloodType: VALID_BLOOD_TYPES.includes(rawHealth.bloodType as BloodType)
          ? (rawHealth.bloodType as BloodType)
          : currentUser.health.bloodType,
        healthIssues:
          typeof rawHealth.healthIssues === 'string'
            ? rawHealth.healthIssues.trim().slice(0, 250)
            : currentUser.health.healthIssues,
        continuousMedication:
          typeof rawHealth.continuousMedication === 'string'
            ? rawHealth.continuousMedication.trim().slice(0, 250)
            : currentUser.health.continuousMedication,
      },
    };

    // Per-pelada characteristics & ratings are isolated to this group!
    group.members[memberIdx] = {
      ...currentMember,
      role: nextRole,
      active: nextActive,
      dominantFoot: nextFoot,
      preferredPosition: nextPosition,
      playStyle: nextPlayStyle,
      selfSkills: nextSelfSkills,
      adminSkills: nextAdminSkills,
      finalRating: computeFinalRating(nextAdminSkills),
      adminReviewed: nextAdminReviewed,
    };

    saveDb(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // Remove a player from this pelada (Owner or Admin)
  app.delete('/api/groups/:groupId/members/:playerId', (req, res) => {
    const db = getDb();
    const actorId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), actorId, res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const targetId = String(req.params.playerId);
    const { group } = ctx;
    if (actorId === targetId) {
      res.status(400).json({ error: 'Você não pode remover a si mesmo desta pelada.' });
      return;
    }

    const targetMember = group.members.find((m) => m.playerId === targetId);
    if (!targetMember) {
      res.status(404).json({ error: 'Peladeiro não encontrado nesta pelada.' });
      return;
    }
    if (targetMember.role === 'owner' || group.ownerId === targetId) {
      res.status(400).json({ error: 'Não é possível remover o dono da pelada.' });
      return;
    }

    group.members = group.members.filter((m) => m.playerId !== targetId);
    for (const pel of db.peladas) {
      if (pel.groupId !== group.id) continue;
      pel.presentPlayerIds = pel.presentPlayerIds.filter((pid) => pid !== targetId);
      for (const team of pel.teams) {
        team.playerIds = team.playerIds.filter((pid) => pid !== targetId);
      }
    }

    saveDb(db);
    res.json(buildGroupWorkspace(db, group));
  });

  // ==========================================
  // SCOPED FINANCE PER PELADA (PASSWORD PROTECTED)
  // ==========================================

  app.post('/api/groups/:groupId/finance', (req, res) => {
    const db = getDb();
    const actorId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), actorId, res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    if (!verifyGroupActionPassword(ctx.group, req, res)) return;

    const body = req.body as Record<string, unknown>;
    const type: FinanceType = body.type === 'expense' ? 'expense' : 'income';
    const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : new Date().toISOString().slice(0, 10);
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const category: FinanceCategory = VALID_CATEGORIES.includes(
      body.category as FinanceCategory,
    )
      ? (body.category as FinanceCategory)
      : 'Outros';
    const amount = Number(body.amount);

    if (!description || description.length > 160) {
      res.status(400).json({ error: 'Informe uma descrição válida (até 160 caracteres).' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      res.status(400).json({ error: 'Informe um valor positivo válido.' });
      return;
    }

    const receiptUrl = typeof body.receiptUrl === 'string' ? body.receiptUrl.trim() : '';
    if (!isSafeImageUrl(receiptUrl)) {
      res.status(400).json({ error: 'Comprovante inválido ou acima do tamanho permitido.' });
      return;
    }

    const entry: FinanceEntry = {
      id: `fin-${crypto.randomUUID().slice(0, 8)}`,
      groupId: ctx.group.id,
      type,
      date,
      description,
      category,
      amount: Math.round(amount * 100) / 100,
      receiptUrl: receiptUrl || undefined,
      createdBy: actorId,
      createdAt: new Date().toISOString(),
    };

    db.finance.unshift(entry);
    saveDb(db);
    res.status(201).json({ entry });
  });

  app.put('/api/groups/:groupId/finance/:entryId', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    if (!verifyGroupActionPassword(ctx.group, req, res)) return;

    const entryId = String(req.params.entryId);
    const entry = db.finance.find(
      (f) => f.id === entryId && f.groupId === ctx.group.id,
    );
    if (!entry) {
      res.status(404).json({ error: 'Lançamento financeiro não encontrado nesta pelada.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (body.type === 'income' || body.type === 'expense') {
      entry.type = body.type;
    }
    if (typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      entry.date = body.date;
    }
    if (typeof body.description === 'string' && body.description.trim().length > 0) {
      entry.description = body.description.trim().slice(0, 160);
    }
    if (VALID_CATEGORIES.includes(body.category as FinanceCategory)) {
      entry.category = body.category as FinanceCategory;
    }
    if (body.amount !== undefined) {
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
        res.status(400).json({ error: 'Informe um valor positivo válido.' });
        return;
      }
      entry.amount = Math.round(amount * 100) / 100;
    }
    if (body.receiptUrl !== undefined) {
      const receiptUrl = typeof body.receiptUrl === 'string' ? body.receiptUrl.trim() : '';
      if (!isSafeImageUrl(receiptUrl)) {
        res.status(400).json({ error: 'Comprovante inválido ou acima do tamanho permitido.' });
        return;
      }
      entry.receiptUrl = receiptUrl || undefined;
    }

    saveDb(db);
    res.json({ entry });
  });

  app.delete('/api/groups/:groupId/finance/:entryId', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    if (!verifyGroupActionPassword(ctx.group, req, res)) return;

    const entryId = String(req.params.entryId);
    const exists = db.finance.some(
      (f) => f.id === entryId && f.groupId === ctx.group.id,
    );
    if (!exists) {
      res.status(404).json({ error: 'Lançamento financeiro não encontrado nesta pelada.' });
      return;
    }
    db.finance = db.finance.filter(
      (f) => !(f.id === entryId && f.groupId === ctx.group.id),
    );
    saveDb(db);
    res.json({ deletedId: entryId });
  });

  // ==========================================
  // SCOPED MATCH SESSIONS, TEAMS, LIVE & VOTING
  // ==========================================

  app.post('/api/groups/:groupId/peladas', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const { group } = ctx;
    const sportCfg = getSportConfig(group.sportType);
    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' && body.title.trim()
      ? body.title.trim().slice(0, 100)
      : `${group.name}`;
    const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : new Date().toISOString().slice(0, 10);
    const time = typeof body.time === 'string' && /^\d{2}:\d{2}$/.test(body.time)
      ? body.time
      : group.time;
    const scheduledAt =
      typeof body.scheduledAt === 'string' && Number.isFinite(Date.parse(body.scheduledAt))
        ? body.scheduledAt
        : undefined;
    const location = typeof body.location === 'string' && body.location.trim()
      ? body.location.trim().slice(0, 120)
      : group.location;
    const teamCount = Math.max(2, Math.min(6, Number(body.teamCount) || group.teamCount));
    const playersPerTeam = Math.max(
      3,
      Math.min(11, Number(body.playersPerTeam) || group.playersPerTeam || sportCfg.defaultPlayersPerTeam),
    );

    const groupMembers = getGroupMemberProfiles(db, group).filter(
      (m) => m.active && m.approvalStatus === 'approved',
    );
    const activeIds = new Set(groupMembers.map((m) => m.id));
    const presentPlayerIds = Array.isArray(body.presentPlayerIds)
      ? body.presentPlayerIds.filter((id): id is string => typeof id === 'string' && activeIds.has(id))
      : [];

    const presentPlayers = groupMembers.filter((m) => presentPlayerIds.includes(m.id));
    const drawResult = drawBalancedTeams(presentPlayers, teamCount, playersPerTeam);

    const newPelada: PeladaSession = {
      id: `pel-${crypto.randomUUID().slice(0, 8)}`,
      groupId: group.id,
      title,
      date,
      time,
      scheduledAt,
      location,
      teamCount,
      playersPerTeam,
      status: 'scheduled',
      presentPlayerIds,
      teams: drawResult.teams,
      adjustmentNote: drawResult.adjustmentNote,
      live: {
        homeTeamId: drawResult.teams[0]?.id || 'team-a',
        awayTeamId: drawResult.teams[1]?.id || 'team-b',
        homeScore: 0,
        awayScore: 0,
        isRunning: false,
        elapsedSeconds: 0,
        events: [],
      },
      votes: [],
      createdAt: new Date().toISOString(),
    };

    db.peladas.unshift(newPelada);
    saveDb(db);
    res.status(201).json({
      pelada: newPelada,
      workspace: buildGroupWorkspace(db, group),
    });
  });

  app.delete('/api/groups/:groupId/peladas/:peladaId', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const peladaId = String(req.params.peladaId);
    if (!db.peladas.some((p) => p.id === peladaId && p.groupId === ctx.group.id)) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    db.peladas = db.peladas.filter(
      (p) => !(p.id === peladaId && p.groupId === ctx.group.id),
    );
    saveDb(db);
    res.json({ deletedId: peladaId });
  });

  app.post('/api/groups/:groupId/peladas/:peladaId/cancel', (req, res) => {
    const db = getDb();
    const actorId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), actorId, res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    if (pelada.status === 'completed') {
      res.status(400).json({ error: 'Não é possível cancelar uma pelada já concluída.' });
      return;
    }

    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : 'Cancelada pela administração';

    pelada.status = 'cancelled';
    pelada.live.isRunning = false;
    pelada.live.lastStartedAt = undefined;
    pelada.cancellationReason = reason;
    pelada.cancelledAt = new Date().toISOString();
    pelada.cancelledBy = actorId;

    saveDb(db);
    res.json({ pelada });
  });

  app.post('/api/groups/:groupId/peladas/:peladaId/reactivate', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    if (pelada.status !== 'cancelled') {
      res.status(400).json({ error: 'Apenas peladas canceladas podem ser reativadas.' });
      return;
    }

    pelada.status = 'scheduled';
    pelada.cancellationReason = undefined;
    pelada.cancelledAt = undefined;
    pelada.cancelledBy = undefined;

    saveDb(db);
    res.json({ pelada });
  });

  app.post('/api/groups/:groupId/peladas/:peladaId/attendance', (req, res) => {
    const db = getDb();
    const actorId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), actorId, res);
    if (!ctx) return;

    const isAdmin = isAdminRole(ctx.membership.role);
    const targetPlayerId =
      isAdmin && typeof req.body?.playerId === 'string'
        ? req.body.playerId
        : actorId;

    const memberExists = ctx.group.members.some(
      (m) =>
        m.playerId === targetPlayerId &&
        m.active &&
        m.approvalStatus === 'approved',
    );
    if (!memberExists) {
      res.status(400).json({ error: 'Atleta não está aprovado nesta pelada.' });
      return;
    }

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Partida não encontrada.' });
      return;
    }
    if (pelada.status === 'cancelled') {
      res.status(400).json({ error: 'Esta pelada foi cancelada pela administração.' });
      return;
    }
    if (pelada.status === 'completed') {
      res.status(400).json({ error: 'Pelada já concluída.' });
      return;
    }

    const deadlineMs = getAttendanceDeadlineMs(pelada);
    if (!isAdmin && Date.now() > deadlineMs) {
      res.status(400).json({
        error: 'O prazo de confirmação encerrou 1 hora antes do início da pelada para o sorteio dos times.',
      });
      return;
    }

    const exists = pelada.presentPlayerIds.includes(targetPlayerId);
    if (exists) {
      pelada.presentPlayerIds = pelada.presentPlayerIds.filter((pid) => pid !== targetPlayerId);
      for (const team of pelada.teams) {
        team.playerIds = team.playerIds.filter((pid) => pid !== targetPlayerId);
      }
    } else {
      pelada.presentPlayerIds.push(targetPlayerId);
    }

    saveDb(db);
    res.json({ pelada });
  });

  app.post('/api/groups/:groupId/peladas/:peladaId/draw-teams', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    if (pelada.status === 'cancelled') {
      res.status(400).json({ error: 'Pelada cancelada não pode ter times sorteados.' });
      return;
    }

    const teamCount = req.body?.teamCount !== undefined
      ? Math.max(2, Math.min(6, Number(req.body.teamCount) || pelada.teamCount))
      : pelada.teamCount;
    const playersPerTeam = req.body?.playersPerTeam !== undefined
      ? Math.max(3, Math.min(11, Number(req.body.playersPerTeam) || pelada.playersPerTeam || 5))
      : (pelada.playersPerTeam || 5);

    pelada.teamCount = teamCount;
    pelada.playersPerTeam = playersPerTeam;

    const groupMembers = getGroupMemberProfiles(db, ctx.group).filter(
      (m) =>
        m.active &&
        m.approvalStatus === 'approved' &&
        pelada.presentPlayerIds.includes(m.id),
    );
    const drawResult = drawBalancedTeams(groupMembers, teamCount, playersPerTeam);
    pelada.teams = drawResult.teams;
    pelada.adjustmentNote = drawResult.adjustmentNote;
    pelada.live.homeTeamId = pelada.teams[0]?.id || 'team-a';
    pelada.live.awayTeamId = pelada.teams[1]?.id || 'team-b';

    saveDb(db);
    res.json({ pelada });
  });

  app.put('/api/groups/:groupId/peladas/:peladaId/teams', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    if (pelada.status === 'cancelled') {
      res.status(400).json({ error: 'Pelada cancelada.' });
      return;
    }

    const incomingTeams = req.body?.teams;
    if (!Array.isArray(incomingTeams) || incomingTeams.length < 2) {
      res.status(400).json({ error: 'É necessário enviar pelo menos 2 times.' });
      return;
    }

    const presentSet = new Set(pelada.presentPlayerIds);
    const assigned = new Set<string>();
    const sanitizedTeams: TeamRoster[] = [];

    for (const rawTeam of incomingTeams) {
      if (!rawTeam || typeof rawTeam !== 'object') continue;
      const t = rawTeam as TeamRoster;
      const validIds: string[] = [];
      if (Array.isArray(t.playerIds)) {
        for (const pid of t.playerIds) {
          if (typeof pid === 'string' && presentSet.has(pid) && !assigned.has(pid)) {
            assigned.add(pid);
            validIds.push(pid);
          }
        }
      }
      sanitizedTeams.push({
        id: String(t.id),
        name: String(t.name).slice(0, 30),
        color: t.color || 'emerald',
        playerIds: validIds,
      });
    }

    pelada.teams = sanitizedTeams;
    saveDb(db);
    res.json({ pelada });
  });

  // Live Match Controls
  app.post('/api/groups/:groupId/peladas/:peladaId/live/control', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    if (pelada.status === 'cancelled') {
      res.status(400).json({ error: 'Esta pelada foi cancelada.' });
      return;
    }

    const action = req.body?.action;
    const now = Date.now();

    if (action === 'start') {
      pelada.status = 'live';
      if (!pelada.live.isRunning) {
        pelada.live.isRunning = true;
        pelada.live.lastStartedAt = now;
      }
    } else if (action === 'pause') {
      if (pelada.live.isRunning && pelada.live.lastStartedAt) {
        const delta = Math.max(0, Math.floor((now - pelada.live.lastStartedAt) / 1000));
        pelada.live.elapsedSeconds += delta;
      }
      pelada.live.isRunning = false;
      pelada.live.lastStartedAt = undefined;
    } else if (action === 'next_game') {
      pelada.live.homeScore = 0;
      pelada.live.awayScore = 0;
      pelada.live.elapsedSeconds = 0;
      pelada.live.isRunning = false;
      pelada.live.lastStartedAt = undefined;
      if (typeof req.body?.homeTeamId === 'string') {
        pelada.live.homeTeamId = req.body.homeTeamId;
      }
      if (typeof req.body?.awayTeamId === 'string') {
        pelada.live.awayTeamId = req.body.awayTeamId;
      }
    } else if (action === 'set_matchup') {
      const homeTeamId = String(req.body?.homeTeamId || '');
      const awayTeamId = String(req.body?.awayTeamId || '');
      if (
        homeTeamId &&
        awayTeamId &&
        homeTeamId !== awayTeamId &&
        pelada.teams.some((t) => t.id === homeTeamId) &&
        pelada.teams.some((t) => t.id === awayTeamId)
      ) {
        pelada.live.homeTeamId = homeTeamId;
        pelada.live.awayTeamId = awayTeamId;
      } else {
        res.status(400).json({ error: 'Selecione dois times diferentes válidos.' });
        return;
      }
    } else if (action === 'finish_pelada') {
      if (pelada.live.isRunning && pelada.live.lastStartedAt) {
        const delta = Math.max(0, Math.floor((now - pelada.live.lastStartedAt) / 1000));
        pelada.live.elapsedSeconds += delta;
      }
      pelada.live.isRunning = false;
      pelada.live.lastStartedAt = undefined;
      pelada.status = 'completed';
    } else if (action === 'reopen_live') {
      pelada.status = 'live';
    } else {
      res.status(400).json({ error: 'Ação inválida.' });
      return;
    }

    saveDb(db);
    const members = getGroupMemberProfiles(db, ctx.group).filter(
      (m) => m.approvalStatus === 'approved',
    );
    const groupPeladas = db.peladas.filter((p) => p.groupId === ctx.group.id);
    const stats = computeStats(groupPeladas, members);
    res.json({ pelada, stats });
  });

  app.post('/api/groups/:groupId/peladas/:peladaId/live/event', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }
    if (pelada.status === 'cancelled') {
      res.status(400).json({ error: 'Esta pelada foi cancelada.' });
      return;
    }

    const type = req.body?.type as MatchEventType;
    const teamId = String(req.body?.teamId || '');
    const playerId = String(req.body?.playerId || '');
    const assistPlayerId =
      typeof req.body?.assistPlayerId === 'string' && req.body.assistPlayerId
        ? req.body.assistPlayerId
        : undefined;

    if (!['goal', 'assist', 'save'].includes(type)) {
      res.status(400).json({ error: 'Tipo de lance inválido.' });
      return;
    }
    if (!pelada.teams.some((t) => t.id === teamId)) {
      res.status(400).json({ error: 'Time inválido.' });
      return;
    }
    if (!pelada.presentPlayerIds.includes(playerId)) {
      res.status(400).json({ error: 'Jogador não está na lista de presentes.' });
      return;
    }

    const now = Date.now();
    const currentSeconds =
      pelada.live.elapsedSeconds +
      (pelada.live.isRunning && pelada.live.lastStartedAt
        ? Math.max(0, Math.floor((now - pelada.live.lastStartedAt) / 1000))
        : 0);

    const minute = Math.max(1, Math.ceil(currentSeconds / 60));

    const event: MatchEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      type,
      teamId,
      playerId,
      assistPlayerId:
        type === 'goal' && assistPlayerId && assistPlayerId !== playerId
          ? assistPlayerId
          : undefined,
      minute,
      createdAt: new Date().toISOString(),
    };

    pelada.status = 'live';
    pelada.live.events.unshift(event);
    if (type === 'goal') {
      if (teamId === pelada.live.homeTeamId) {
        pelada.live.homeScore += 1;
      } else if (teamId === pelada.live.awayTeamId) {
        pelada.live.awayScore += 1;
      }
    }

    saveDb(db);
    const members = getGroupMemberProfiles(db, ctx.group).filter(
      (m) => m.approvalStatus === 'approved',
    );
    const groupPeladas = db.peladas.filter((p) => p.groupId === ctx.group.id);
    const stats = computeStats(groupPeladas, members);
    res.status(201).json({ pelada, event, stats });
  });

  app.delete('/api/groups/:groupId/peladas/:peladaId/live/event/:eventId', (req, res) => {
    const db = getDb();
    const ctx = getGroupActorContext(db, String(req.params.groupId), getActorId(req), res, {
      requireAdmin: true,
    });
    if (!ctx) return;

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }

    const eventId = String(req.params.eventId);
    const ev = pelada.live.events.find((e) => e.id === eventId);
    if (!ev) {
      res.status(404).json({ error: 'Lance não encontrado.' });
      return;
    }

    if (ev.type === 'goal') {
      if (ev.teamId === pelada.live.homeTeamId && pelada.live.homeScore > 0) {
        pelada.live.homeScore -= 1;
      } else if (ev.teamId === pelada.live.awayTeamId && pelada.live.awayScore > 0) {
        pelada.live.awayScore -= 1;
      }
    }

    pelada.live.events = pelada.live.events.filter((e) => e.id !== eventId);
    saveDb(db);
    const members = getGroupMemberProfiles(db, ctx.group).filter(
      (m) => m.approvalStatus === 'approved',
    );
    const groupPeladas = db.peladas.filter((p) => p.groupId === ctx.group.id);
    const stats = computeStats(groupPeladas, members);
    res.json({ pelada, stats });
  });

  // Post-Match Voting
  app.post('/api/groups/:groupId/peladas/:peladaId/vote', (req, res) => {
    const db = getDb();
    const voterId = getActorId(req);
    const ctx = getGroupActorContext(db, String(req.params.groupId), voterId, res);
    if (!ctx) return;

    const targetPlayerId = String(req.body?.targetPlayerId || '');

    const pelada = db.peladas.find(
      (p) => p.id === String(req.params.peladaId) && p.groupId === ctx.group.id,
    );
    if (!pelada) {
      res.status(404).json({ error: 'Pelada não encontrada.' });
      return;
    }

    if (pelada.status !== 'completed') {
      res.status(400).json({
        error: 'A votação só é liberada após a conclusão da pelada.',
      });
      return;
    }

    if (!pelada.presentPlayerIds.includes(voterId)) {
      res.status(403).json({
        error: 'Apenas peladeiros presentes nesta partida podem votar.',
      });
      return;
    }

    if (voterId === targetPlayerId) {
      res.status(400).json({
        error: 'Regra da pelada: não é permitido votar em si mesmo.',
      });
      return;
    }

    if (!pelada.presentPlayerIds.includes(targetPlayerId)) {
      res.status(400).json({
        error: 'O atleta escolhido não participou desta pelada.',
      });
      return;
    }

    const existingIdx = pelada.votes.findIndex((v) => v.voterId === voterId);
    const voteRecord = {
      voterId,
      targetPlayerId,
      createdAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      pelada.votes[existingIdx] = voteRecord;
    } else {
      pelada.votes.push(voteRecord);
    }

    saveDb(db);
    const members = getGroupMemberProfiles(db, ctx.group);
    const groupPeladas = db.peladas.filter((p) => p.groupId === ctx.group.id);
    const stats = computeStats(groupPeladas, members.filter((m) => m.approvalStatus === 'approved'));
    res.json({ pelada, stats });
  });

  return app;
}
