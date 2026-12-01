import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  FinanceEntry,
  GroupMember,
  PeladaGroup,
  PeladaSession,
  PlayerProfile,
  SkillRatings,
  TeamColor,
  TeamRoster,
} from '../src/types.ts';
import { normalizePhone } from '../src/utils/phone.ts';
import { getSportConfig, isValidSportType, type SportType } from '../src/utils/sportConfig.ts';
import { hashActionPassword } from './security.ts';

export interface StoredUser extends PlayerProfile {
  passwordHash?: string;
  passwordSalt?: string;
  username?: string;
  pinHash?: string;
  pinSalt?: string;
  approvalStatus_legacy?: string;
  requestedGroupIds?: string[];
  requestedNotes?: string;
}

export interface StoredGroup extends Omit<PeladaGroup, 'hasActionPassword'> {
  actionPasswordHash?: string;
  actionPasswordSalt?: string;
}

export interface AppDatabase {
  schemaVersion: number;
  users: StoredUser[];
  groups: StoredGroup[];
  finance: FinanceEntry[];
  peladas: PeladaSession[];
}

export function computeFinalRating(skills: SkillRatings): number {
  const sum =
    skills.habilidade +
    skills.preparoFisico +
    skills.chute +
    skills.defesa +
    skills.ataque;
  return Math.round((sum / 5) * 10) / 10;
}

export function sanitizeUser(user: StoredUser): PlayerProfile {
  const {
    passwordHash: _pwdHash,
    passwordSalt: _pwdSalt,
    pinHash: _hash,
    pinSalt: _salt,
    username: _username,
    approvalStatus_legacy: _approvalLegacy,
    requestedGroupIds: _requestedGroupIds,
    requestedNotes: _requestedNotes,
    ...safe
  } = user;
  const normalizedPhone = normalizePhone(safe.phone || '');
  return {
    ...safe,
    phone: normalizedPhone,
    playStyle: safe.playStyle || 'Ala veloz / 1x1',
    approvalStatus: safe.approvalStatus || 'approved',
    profileCompleted:
      typeof safe.profileCompleted === 'boolean'
        ? safe.profileCompleted
        : Boolean(safe.name && normalizedPhone.length >= 10),
  };
}

export function sanitizeGroup(group: StoredGroup): PeladaGroup {
  const {
    actionPasswordHash,
    actionPasswordSalt,
    ...rest
  } = group;
  return {
    ...rest,
    sportType: isValidSportType(rest.sportType) ? rest.sportType : 'futsal',
    ownerId: rest.ownerId || rest.createdBy,
    hasActionPassword: Boolean(actionPasswordHash && actionPasswordSalt),
  };
}

export function getGroupMemberProfiles(
  db: AppDatabase,
  group: StoredGroup | PeladaGroup,
): PlayerProfile[] {
  const sportCfg = getSportConfig(group.sportType);
  const userMap = new Map(db.users.map((u) => [u.id, u]));
  const result: PlayerProfile[] = [];
  for (const member of group.members) {
    const user = userMap.get(member.playerId);
    if (!user) continue;
    const base = sanitizeUser(user);
    result.push({
      ...base,
      role: member.role || (group.ownerId === user.id ? 'owner' : 'player'),
      approvalStatus: member.approvalStatus || 'approved',
      active: user.active && member.active,
      dominantFoot: member.dominantFoot || base.dominantFoot || 'Destro',
      preferredPosition:
        member.preferredPosition || base.preferredPosition || sportCfg.defaultPosition,
      playStyle: member.playStyle || base.playStyle || sportCfg.defaultPlayStyle,
      selfSkills: member.selfSkills || base.selfSkills,
      adminSkills: member.adminSkills,
      finalRating: member.finalRating,
      adminReviewed: member.adminReviewed,
      isGuestInvite: member.isGuestInvite,
      invitedById: member.invitedById,
      invitedByName: member.invitedByName,
      inviteNote: member.inviteNote,
    });
  }
  return result;
}

export interface DrawResult {
  teams: TeamRoster[];
  effectiveTeamCount: number;
  adjustmentNote?: string;
}

export function drawBalancedTeams(
  players: PlayerProfile[],
  teamCount: number,
  playersPerTeam = 5,
): DrawResult {
  const requestedTeams = Math.max(2, Math.min(6, Math.floor(teamCount) || 2));
  const perTeam = Math.max(3, Math.min(11, Math.floor(playersPerTeam) || 5));

  let effectiveTeamCount = requestedTeams;
  if (players.length >= 4 && players.length < requestedTeams * 2) {
    effectiveTeamCount = Math.max(2, Math.floor(players.length / 2));
  }

  const labels = ['Time A', 'Time B', 'Time C', 'Time D', 'Time E', 'Time F'];
  const colors: TeamColor[] = ['emerald', 'amber', 'slate', 'rose', 'emerald', 'amber'];

  const teams: {
    id: string;
    name: string;
    color: TeamColor;
    playerIds: string[];
    ratingSum: number;
  }[] = Array.from({ length: effectiveTeamCount }, (_, idx) => ({
    id: `team-${String.fromCharCode(97 + idx)}`,
    name: labels[idx],
    color: colors[idx],
    playerIds: [],
    ratingSum: 0,
  }));

  const shuffleWithinRating = (list: PlayerProfile[]) =>
    [...list].sort((a, b) => {
      const diff = b.finalRating - a.finalRating;
      if (Math.abs(diff) > 0.05) return diff;
      return Math.random() - 0.5;
    });

  const goalkeepers = shuffleWithinRating(
    players.filter((p) => p.preferredPosition === 'Goleiro'),
  );
  const outfielders = shuffleWithinRating(
    players.filter((p) => p.preferredPosition !== 'Goleiro'),
  );

  const assignPlayer = (player: PlayerProfile) => {
    const sortedTeams = [...teams].sort((a, b) => {
      if (a.playerIds.length !== b.playerIds.length) {
        return a.playerIds.length - b.playerIds.length;
      }
      return a.ratingSum - b.ratingSum;
    });
    const target = sortedTeams[0];
    target.playerIds.push(player.id);
    target.ratingSum += player.finalRating;
  };

  goalkeepers.forEach(assignPlayer);
  outfielders.forEach(assignPlayer);

  const expectedTotal = requestedTeams * perTeam;
  let adjustmentNote: string | undefined;

  if (players.length > 0) {
    const countsSummary = teams
      .map((t) => `${t.name} (${t.playerIds.length})`)
      .join(', ');

    if (effectiveTeamCount !== requestedTeams) {
      adjustmentNote = `Apenas ${players.length} confirmados para ${requestedTeams} times de ${perTeam}. Ajuste automático para ${effectiveTeamCount} times: ${countsSummary}.`;
    } else if (players.length < expectedTotal) {
      adjustmentNote = `${players.length} confirmados para ${expectedTotal} vagas (${requestedTeams}×${perTeam}). Ajuste automático aplicado: ${countsSummary}.`;
    } else if (players.length > expectedTotal) {
      adjustmentNote = `${players.length} confirmados superam ${expectedTotal} vagas (${requestedTeams}×${perTeam}). Todos foram distribuídos: ${countsSummary}.`;
    }
  }

  return {
    teams: teams.map(({ id, name, color, playerIds }) => ({
      id,
      name,
      color,
      playerIds,
    })),
    effectiveTeamCount,
    adjustmentNote,
  };
}

function resolveDataFile(): string {
  const preferTmp = Boolean(process.env.VERCEL);
  const baseDir = preferTmp ? '/tmp' : path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(baseDir)) {
      fs.mkdirSync(baseDir, { recursive: true });
    }
    return path.join(baseDir, 'quadralivre.json');
  } catch {
    return path.join('/tmp', 'quadralivre.json');
  }
}

function formatDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function formatMonthOffset(monthsOffset: number, day: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + monthsOffset);
  d.setDate(Math.min(day, 28));
  return d.toISOString().slice(0, 10);
}

function createSeedUser(
  partial: Omit<
    PlayerProfile,
    'finalRating' | 'createdAt' | 'active' | 'adminReviewed' | 'approvalStatus' | 'playStyle'
  > & {
    username?: string;
    initialPassword?: string;
    active?: boolean;
    adminReviewed?: boolean;
    approvalStatus?: 'approved' | 'pending';
    playStyle?: string;
  },
): StoredUser {
  const { initialPassword, ...rest } = partial;
  const creds = initialPassword ? hashActionPassword(initialPassword) : null;
  return {
    ...rest,
    phone: normalizePhone(rest.phone),
    playStyle: rest.playStyle || 'Ala veloz / 1x1',
    approvalStatus: rest.approvalStatus || 'approved',
    active: rest.active ?? true,
    adminReviewed: rest.adminReviewed ?? true,
    finalRating: computeFinalRating(rest.adminSkills),
    profileCompleted: true,
    ...(creds ? { passwordHash: creds.hash, passwordSalt: creds.salt } : {}),
    createdAt: new Date().toISOString(),
  };
}

function toGroupMember(
  user: StoredUser,
  overrides: Partial<GroupMember> = {},
): GroupMember {
  const adminSkills = overrides.adminSkills || { ...user.adminSkills };
  return {
    playerId: user.id,
    role: overrides.role || user.role,
    approvalStatus: overrides.approvalStatus || 'approved',
    active: overrides.active ?? user.active,
    dominantFoot: overrides.dominantFoot || user.dominantFoot,
    preferredPosition: overrides.preferredPosition || user.preferredPosition,
    playStyle: overrides.playStyle || user.playStyle,
    selfSkills: overrides.selfSkills || { ...user.selfSkills },
    adminSkills,
    finalRating: computeFinalRating(adminSkills),
    adminReviewed: overrides.adminReviewed ?? user.adminReviewed,
    joinedAt: overrides.joinedAt || user.createdAt,
  };
}

function createInitialSeed(): AppDatabase {
  const users: StoredUser[] = [
    createSeedUser({
      id: 'usr-didi',
      username: 'didi',
      initialPassword: '123456',
      name: 'Didi Silva',
      phone: '11990010001',
      role: 'owner',
      avatarUrl: '/src/assets/images/avatar_didi_1795567439459.jpg',
      address: 'Rua das Acácias, 240 — Vila Olímpia, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Ala Direito',
      playStyle: 'Ala veloz / 1x1',
      health: {
        emergencyContact: 'Camila Silva · (11) 99812-4410',
        healthPlan: 'Bradesco Saúde Top',
        bloodType: 'O+',
        healthIssues: 'Nenhuma restrição relatada',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 9, preparoFisico: 8, chute: 8, defesa: 7, ataque: 9 },
      adminSkills: { habilidade: 9, preparoFisico: 8, chute: 8, defesa: 7, ataque: 9 },
    }),
    createSeedUser({
      id: 'usr-mario',
      username: 'mario',
      initialPassword: '123456',
      name: 'Mário Costa',
      phone: '11990010002',
      role: 'admin',
      avatarUrl: '/src/assets/images/avatar_mario_1795567439816.jpg',
      address: 'Av. Paulista, 1180, Apto 74 — Bela Vista, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Goleiro',
      playStyle: 'Goleiro / Saída com os pés',
      health: {
        emergencyContact: 'Fernanda Costa · (11) 99144-3209',
        healthPlan: 'SulAmérica Especial',
        bloodType: 'A+',
        healthIssues: 'Histórico leve de entorse no tornozelo esquerdo',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 7, preparoFisico: 8, chute: 7, defesa: 9, ataque: 5 },
      adminSkills: { habilidade: 7, preparoFisico: 8, chute: 7, defesa: 10, ataque: 5 },
    }),
    createSeedUser({
      id: 'usr-lucas',
      name: 'Lucas Ferreira',
      phone: '11990010003',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Vergueiro, 890 — Paraíso, São Paulo - SP',
      dominantFoot: 'Canhoto',
      preferredPosition: 'Ala Esquerdo',
      playStyle: 'Armador de quadra',
      health: {
        emergencyContact: 'Marcos Ferreira · (11) 98765-1102',
        healthPlan: 'Unimed Paulistana',
        bloodType: 'B+',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 9, preparoFisico: 9, chute: 8, defesa: 7, ataque: 8 },
      adminSkills: { habilidade: 8, preparoFisico: 9, chute: 8, defesa: 7, ataque: 8 },
    }),
    createSeedUser({
      id: 'usr-rafael',
      name: 'Rafael Mendes',
      phone: '11990010004',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Augusta, 1520 — Consolação, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Fixo',
      playStyle: 'Fixo marcador',
      health: {
        emergencyContact: 'Paula Mendes · (11) 99601-7783',
        healthPlan: 'Amil 400',
        bloodType: 'O-',
        healthIssues: 'Asma leve induzida por esforço',
        continuousMedication: 'Bombinha preventiva (uso eventual)',
      },
      selfSkills: { habilidade: 7, preparoFisico: 7, chute: 8, defesa: 9, ataque: 6 },
      adminSkills: { habilidade: 7, preparoFisico: 7, chute: 8, defesa: 9, ataque: 6 },
    }),
    createSeedUser({
      id: 'usr-bruno',
      name: 'Bruno Rocha',
      phone: '11990010005',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Domingos de Morais, 450 — Vila Mariana, São Paulo - SP',
      dominantFoot: 'Ambidestro',
      preferredPosition: 'Pivô',
      playStyle: 'Pivô de referência',
      health: {
        emergencyContact: 'Ricardo Rocha · (11) 98322-9045',
        healthPlan: 'Porto Seguro Saúde',
        bloodType: 'AB+',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 8, preparoFisico: 6, chute: 9, defesa: 5, ataque: 9 },
      adminSkills: { habilidade: 8, preparoFisico: 6, chute: 9, defesa: 6, ataque: 9 },
    }),
    createSeedUser({
      id: 'usr-thiago',
      name: 'Thiago Nogueira',
      phone: '11990010006',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Joaquim Floriano, 610 — Itaim Bibi, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Goleiro',
      playStyle: 'Goleiro seguro',
      health: {
        emergencyContact: 'Juliana Nogueira · (11) 99200-1854',
        healthPlan: 'NotreDame Intermédica',
        bloodType: 'A-',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 6, preparoFisico: 7, chute: 6, defesa: 9, ataque: 4 },
      adminSkills: { habilidade: 6, preparoFisico: 7, chute: 6, defesa: 9, ataque: 4 },
    }),
    createSeedUser({
      id: 'usr-kaue',
      name: 'Kauê Oliveira',
      phone: '11990010007',
      role: 'player',
      avatarUrl: '',
      address: 'Av. Pompéia, 320 — Perdizes, São Paulo - SP',
      dominantFoot: 'Canhoto',
      preferredPosition: 'Ala Esquerdo',
      playStyle: 'Ala veloz / 1x1',
      health: {
        emergencyContact: 'Sônia Oliveira · (11) 98119-5541',
        healthPlan: 'SUS / Cartão Nacional',
        bloodType: 'O+',
        healthIssues: 'Alergia a dipirona',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 8, preparoFisico: 8, chute: 7, defesa: 6, ataque: 8 },
      adminSkills: { habilidade: 7, preparoFisico: 8, chute: 7, defesa: 6, ataque: 8 },
    }),
    createSeedUser({
      id: 'usr-guilherme',
      name: 'Guilherme Alves',
      phone: '11990010008',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Clélia, 940 — Lapa, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Fixo',
      playStyle: 'Fixo marcador',
      health: {
        emergencyContact: 'André Alves · (11) 97433-2298',
        healthPlan: 'Bradesco Saúde',
        bloodType: 'B-',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 7, preparoFisico: 8, chute: 7, defesa: 8, ataque: 7 },
      adminSkills: { habilidade: 7, preparoFisico: 8, chute: 7, defesa: 8, ataque: 7 },
    }),
    createSeedUser({
      id: 'usr-pedro',
      name: 'Pedro Henrique',
      phone: '11990010009',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Cerro Corá, 512 — Alto de Pinheiros, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Pivô',
      playStyle: 'Pivô de referência',
      health: {
        emergencyContact: 'Mariana Souza · (11) 99554-6012',
        healthPlan: 'Omint',
        bloodType: 'A+',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 8, preparoFisico: 7, chute: 8, defesa: 6, ataque: 8 },
      adminSkills: { habilidade: 7, preparoFisico: 7, chute: 8, defesa: 6, ataque: 8 },
    }),
    createSeedUser({
      id: 'usr-vitor',
      name: 'Vitor Ribeiro',
      phone: '11990010010',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Cardeal Arcoverde, 1210 — Pinheiros, São Paulo - SP',
      dominantFoot: 'Canhoto',
      preferredPosition: 'Ala Direito',
      playStyle: 'Ala veloz / 1x1',
      health: {
        emergencyContact: 'Lúcia Ribeiro · (11) 98441-3099',
        healthPlan: 'SulAmérica',
        bloodType: 'O+',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 6, preparoFisico: 9, chute: 7, defesa: 7, ataque: 7 },
      adminSkills: { habilidade: 6, preparoFisico: 9, chute: 7, defesa: 7, ataque: 7 },
    }),
    createSeedUser({
      id: 'usr-vinicius',
      name: 'Vinícius Souza',
      phone: '11990010011',
      role: 'player',
      avatarUrl: '',
      address: 'Rua Bela Cintra, 410 — Consolação, São Paulo - SP',
      dominantFoot: 'Destro',
      preferredPosition: 'Ala Direito',
      playStyle: 'Ala veloz / 1x1',
      health: {
        emergencyContact: 'Carla Souza · (11) 99123-8877',
        healthPlan: 'Unimed',
        bloodType: 'O+',
        healthIssues: 'Nenhum',
        continuousMedication: 'Nenhum',
      },
      selfSkills: { habilidade: 8, preparoFisico: 8, chute: 7, defesa: 6, ataque: 8 },
      adminSkills: { habilidade: 8, preparoFisico: 8, chute: 7, defesa: 6, ataque: 8 },
    }),
  ];

  const arenaGroupId = 'grp-arena-sul';
  const quintaGroupId = 'grp-quinta-vila';

  const envSeedPassword = process.env.SEED_PELADA_PASSWORD?.trim();
  const seedCred = envSeedPassword ? hashActionPassword(envSeedPassword) : null;

  const arenaUsers = users.filter((u) => u.id !== 'usr-vinicius');
  const vinicius = users.find((u) => u.id === 'usr-vinicius')!;

  const groups: StoredGroup[] = [
    {
      id: arenaGroupId,
      name: 'Pelada Arena Sul · Terças',
      description: 'Futsal tradicional das terças à noite na quadra coberta da Vila Olímpia.',
      sportType: 'futsal',
      dayOfWeek: 2,
      time: '20:30',
      location: 'Ginásio Arena Sul — Quadra 1',
      teamCount: 2,
      playersPerTeam: 5,
      autoSchedule: true,
      ownerId: 'usr-didi',
      actionPasswordHash: seedCred?.hash,
      actionPasswordSalt: seedCred?.salt,
      createdBy: 'usr-didi',
      createdAt: new Date(Date.now() - 86400000 * 30).toISOString(),
      members: [
        ...arenaUsers.map((u) =>
          toGroupMember(u, {
            role:
              u.id === 'usr-didi'
                ? 'owner'
                : u.id === 'usr-mario'
                  ? 'admin'
                  : 'player',
          }),
        ),
        toGroupMember(vinicius, {
          role: 'player',
          approvalStatus: 'pending',
          adminReviewed: false,
        }),
      ],
    },
    {
      id: quintaGroupId,
      name: 'Society Quinta Show · Vila Mariana',
      description: 'Futebol Society semanal em campo sintético na Vila Mariana.',
      sportType: 'society',
      dayOfWeek: 4,
      time: '21:00',
      location: 'Arena Vila Mariana — Campo Sintético 2',
      teamCount: 3,
      playersPerTeam: 7,
      autoSchedule: true,
      ownerId: 'usr-bruno',
      actionPasswordHash: seedCred?.hash,
      actionPasswordSalt: seedCred?.salt,
      createdBy: 'usr-bruno',
      createdAt: new Date(Date.now() - 86400000 * 14).toISOString(),
      members: [
        toGroupMember(users.find((u) => u.id === 'usr-bruno')!, {
          role: 'owner',
          preferredPosition: 'Atacante',
          playStyle: 'Ponta de velocidade',
          adminSkills: { habilidade: 9, preparoFisico: 7, chute: 9, defesa: 5, ataque: 9 },
        }),
        toGroupMember(users.find((u) => u.id === 'usr-mario')!, {
          role: 'admin',
          preferredPosition: 'Zagueiro',
          playStyle: 'Zagueiro de cobertura',
          // Nota diferente nesta pelada de Society!
          selfSkills: { habilidade: 6, preparoFisico: 7, chute: 6, defesa: 8, ataque: 5 },
          adminSkills: { habilidade: 6, preparoFisico: 7, chute: 6, defesa: 8, ataque: 5 },
        }),
        toGroupMember(users.find((u) => u.id === 'usr-lucas')!, {
          role: 'player',
          preferredPosition: 'Meio-Campo',
          playStyle: 'Armador central',
          adminSkills: { habilidade: 9, preparoFisico: 8, chute: 8, defesa: 7, ataque: 9 },
        }),
        toGroupMember(users.find((u) => u.id === 'usr-kaue')!, {
          role: 'player',
          preferredPosition: 'Ala Esquerdo',
          playStyle: 'Box-to-box (ida e volta)',
        }),
        toGroupMember(users.find((u) => u.id === 'usr-thiago')!, {
          role: 'player',
          preferredPosition: 'Goleiro',
          playStyle: 'Goleiro seguro',
        }),
        toGroupMember(users.find((u) => u.id === 'usr-pedro')!, {
          role: 'player',
          preferredPosition: 'Atacante',
          playStyle: 'Ponta de velocidade',
        }),
      ],
    },
  ];

  const finance: FinanceEntry[] = [
    {
      id: 'fin-1',
      groupId: arenaGroupId,
      type: 'income',
      date: formatMonthOffset(-2, 5),
      description: 'Mensalidades da turma — Lote completo',
      category: 'Mensalidade',
      amount: 1200,
      createdBy: 'usr-didi',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-2',
      groupId: arenaGroupId,
      type: 'expense',
      date: formatMonthOffset(-2, 8),
      description: 'Locação mensal Ginásio Arena Sul (4 terças)',
      category: 'Aluguel de Quadra',
      amount: 880,
      createdBy: 'usr-mario',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-3',
      groupId: arenaGroupId,
      type: 'income',
      date: formatMonthOffset(-1, 6),
      description: 'Mensalidades da turma — Mês anterior',
      category: 'Mensalidade',
      amount: 1320,
      createdBy: 'usr-didi',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-4',
      groupId: arenaGroupId,
      type: 'expense',
      date: formatMonthOffset(-1, 10),
      description: 'Locação mensal Ginásio Arena Sul',
      category: 'Aluguel de Quadra',
      amount: 880,
      createdBy: 'usr-mario',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-5',
      groupId: arenaGroupId,
      type: 'expense',
      date: formatMonthOffset(-1, 18),
      description: 'Compra de 2 bolas Penalty Max 500 + 12 coletes',
      category: 'Material/Coletes',
      amount: 340,
      createdBy: 'usr-didi',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-6',
      groupId: arenaGroupId,
      type: 'income',
      date: formatMonthOffset(0, 4),
      description: 'Mensalidades confirmadas do mês atual',
      category: 'Mensalidade',
      amount: 1440,
      createdBy: 'usr-didi',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-7',
      groupId: arenaGroupId,
      type: 'income',
      date: formatMonthOffset(0, 12),
      description: 'Diárias avulsas convidados (3 atletas)',
      category: 'Diária Avulsa',
      amount: 135,
      createdBy: 'usr-mario',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-8',
      groupId: arenaGroupId,
      type: 'expense',
      date: formatMonthOffset(0, 14),
      description: 'Reserva quadra coberta + arbitragem',
      category: 'Aluguel de Quadra',
      amount: 920,
      createdBy: 'usr-mario',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-9',
      groupId: arenaGroupId,
      type: 'expense',
      date: formatMonthOffset(0, 19),
      description: 'Gelo, isotônico e água pós-jogo',
      category: 'Confraternização',
      amount: 145,
      createdBy: 'usr-didi',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-q1',
      groupId: quintaGroupId,
      type: 'income',
      date: formatMonthOffset(0, 3),
      description: 'Rateio mensal Quinta Show (6 mensalistas)',
      category: 'Mensalidade',
      amount: 720,
      createdBy: 'usr-bruno',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-q2',
      groupId: quintaGroupId,
      type: 'expense',
      date: formatMonthOffset(0, 7),
      description: 'Aluguel campo sintético Vila Mariana',
      category: 'Aluguel de Quadra',
      amount: 460,
      createdBy: 'usr-bruno',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'fin-q3',
      groupId: quintaGroupId,
      type: 'income',
      date: formatMonthOffset(0, 15),
      description: 'Diárias avulsas de quinta-feira',
      category: 'Diária Avulsa',
      amount: 180,
      createdBy: 'usr-mario',
      createdAt: new Date().toISOString(),
    },
  ];

  const tempDb: AppDatabase = { schemaVersion: 3, users, groups, finance: [], peladas: [] };
  const arenaMembers = getGroupMemberProfiles(tempDb, groups[0]).filter(
    (m) => m.approvalStatus === 'approved',
  );
  const arenaIds = arenaMembers.map((u) => u.id);

  const completedPeladaTeams: TeamRoster[] = [
    {
      id: 'team-a',
      name: 'Time A',
      color: 'emerald',
      playerIds: ['usr-didi', 'usr-mario', 'usr-rafael', 'usr-bruno', 'usr-vitor'],
    },
    {
      id: 'team-b',
      name: 'Time B',
      color: 'amber',
      playerIds: ['usr-thiago', 'usr-lucas', 'usr-kaue', 'usr-guilherme', 'usr-pedro'],
    },
  ];

  const nextMatchDateObj = new Date(Date.now() + 4 * 60 * 60 * 1000);
  const nextDateStr = `${nextMatchDateObj.getFullYear()}-${String(nextMatchDateObj.getMonth() + 1).padStart(2, '0')}-${String(nextMatchDateObj.getDate()).padStart(2, '0')}`;
  const nextTimeStr = `${String(nextMatchDateObj.getHours()).padStart(2, '0')}:${String(nextMatchDateObj.getMinutes()).padStart(2, '0')}`;

  const todayDraw = drawBalancedTeams(arenaMembers.slice(0, 8), 2, 5);

  const quintaMembers = getGroupMemberProfiles(tempDb, groups[1]).filter(
    (m) => m.approvalStatus === 'approved',
  );
  const quintaDraw = drawBalancedTeams(quintaMembers, 3, 7);

  const peladas: PeladaSession[] = [
    {
      id: 'pel-today',
      groupId: arenaGroupId,
      title: 'Pelada de Hoje · Arena Sul',
      date: nextDateStr,
      time: nextTimeStr,
      scheduledAt: nextMatchDateObj.toISOString(),
      location: 'Ginásio Arena Sul — Quadra 1',
      teamCount: 2,
      playersPerTeam: 5,
      status: 'scheduled',
      presentPlayerIds: arenaIds.slice(0, 8),
      teams: todayDraw.teams,
      adjustmentNote: todayDraw.adjustmentNote,
      live: {
        homeTeamId: 'team-a',
        awayTeamId: 'team-b',
        homeScore: 0,
        awayScore: 0,
        isRunning: false,
        elapsedSeconds: 0,
        events: [],
      },
      votes: [],
      createdAt: new Date().toISOString(),
    },
    {
      id: 'pel-last-week',
      groupId: arenaGroupId,
      title: 'Pelada Semana Passada · Arena Sul',
      date: formatDateOffset(-7),
      time: '20:30',
      location: 'Ginásio Arena Sul — Quadra 1',
      teamCount: 2,
      playersPerTeam: 5,
      status: 'completed',
      presentPlayerIds: arenaIds,
      teams: completedPeladaTeams,
      live: {
        homeTeamId: 'team-a',
        awayTeamId: 'team-b',
        homeScore: 6,
        awayScore: 5,
        isRunning: false,
        elapsedSeconds: 3000,
        events: [
          {
            id: 'evt-1',
            type: 'goal',
            teamId: 'team-a',
            playerId: 'usr-didi',
            assistPlayerId: 'usr-bruno',
            minute: 6,
            createdAt: new Date().toISOString(),
          },
          {
            id: 'evt-2',
            type: 'save',
            teamId: 'team-a',
            playerId: 'usr-mario',
            minute: 11,
            createdAt: new Date().toISOString(),
          },
          {
            id: 'evt-3',
            type: 'goal',
            teamId: 'team-b',
            playerId: 'usr-lucas',
            assistPlayerId: 'usr-kaue',
            minute: 14,
            createdAt: new Date().toISOString(),
          },
          {
            id: 'evt-4',
            type: 'goal',
            teamId: 'team-a',
            playerId: 'usr-bruno',
            assistPlayerId: 'usr-didi',
            minute: 22,
            createdAt: new Date().toISOString(),
          },
          {
            id: 'evt-5',
            type: 'save',
            teamId: 'team-b',
            playerId: 'usr-thiago',
            minute: 29,
            createdAt: new Date().toISOString(),
          },
          {
            id: 'evt-6',
            type: 'goal',
            teamId: 'team-a',
            playerId: 'usr-didi',
            minute: 41,
            createdAt: new Date().toISOString(),
          },
        ],
      },
      votes: [
        { voterId: 'usr-mario', targetPlayerId: 'usr-didi', createdAt: new Date().toISOString() },
        { voterId: 'usr-rafael', targetPlayerId: 'usr-didi', createdAt: new Date().toISOString() },
        { voterId: 'usr-lucas', targetPlayerId: 'usr-mario', createdAt: new Date().toISOString() },
        { voterId: 'usr-bruno', targetPlayerId: 'usr-didi', createdAt: new Date().toISOString() },
        { voterId: 'usr-thiago', targetPlayerId: 'usr-lucas', createdAt: new Date().toISOString() },
      ],
      createdAt: new Date(Date.now() - 86400000 * 7).toISOString(),
    },
    {
      id: 'pel-quinta-1',
      groupId: quintaGroupId,
      title: 'Society Quinta Show · Edição da Semana',
      date: formatDateOffset(2),
      time: '21:00',
      location: 'Arena Vila Mariana — Campo Sintético 2',
      teamCount: 3,
      playersPerTeam: 7,
      status: 'scheduled',
      presentPlayerIds: quintaMembers.map((m) => m.id),
      teams: quintaDraw.teams,
      adjustmentNote: quintaDraw.adjustmentNote,
      live: {
        homeTeamId: quintaDraw.teams[0]?.id || 'team-a',
        awayTeamId: quintaDraw.teams[1]?.id || 'team-b',
        homeScore: 0,
        awayScore: 0,
        isRunning: false,
        elapsedSeconds: 0,
        events: [],
      },
      votes: [],
      autoScheduled: true,
      createdAt: new Date().toISOString(),
    },
  ];

  return { schemaVersion: 3, users, groups, finance, peladas };
}

export function getNextOccurrenceForGroup(group: {
  dayOfWeek: number;
  time: string;
}): {
  date: string;
  scheduledAt: string;
} {
  const [hh, mm] = group.time.split(':').map((n) => Number(n) || 0);
  const now = new Date();
  const candidate = new Date(now);
  candidate.setHours(hh, mm, 0, 0);

  const currentDow = candidate.getDay();
  let daysAhead = (group.dayOfWeek - currentDow + 7) % 7;
  if (daysAhead === 0 && candidate.getTime() <= now.getTime()) {
    daysAhead = 7;
  }
  candidate.setDate(candidate.getDate() + daysAhead);

  const date = `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(candidate.getDate()).padStart(2, '0')}`;
  return { date, scheduledAt: candidate.toISOString() };
}

export function syncRecurringPeladas(db: AppDatabase): boolean {
  if (!Array.isArray(db.groups)) {
    db.groups = [];
  }
  let changed = false;

  for (const group of db.groups) {
    if (!group.autoSchedule) continue;
    const { date, scheduledAt } = getNextOccurrenceForGroup(group);

    const alreadyExists = db.peladas.some(
      (p) =>
        p.groupId === group.id &&
        ((p.date === date && p.time === group.time) || Boolean(p.autoScheduled && p.date === date)),
    );
    if (alreadyExists) continue;

    const sportCfg = getSportConfig(group.sportType);
    const emptyDraw = drawBalancedTeams(
      [],
      group.teamCount,
      group.playersPerTeam || sportCfg.defaultPlayersPerTeam,
    );
    db.peladas.unshift({
      id: `pel-${crypto.randomUUID().slice(0, 8)}`,
      groupId: group.id,
      title: `${group.name} (${date.slice(8, 10)}/${date.slice(5, 7)})`,
      date,
      time: group.time,
      scheduledAt,
      location: group.location,
      teamCount: group.teamCount,
      playersPerTeam: group.playersPerTeam || sportCfg.defaultPlayersPerTeam,
      status: 'scheduled',
      presentPlayerIds: [],
      teams: emptyDraw.teams,
      live: {
        homeTeamId: emptyDraw.teams[0]?.id || 'team-a',
        awayTeamId: emptyDraw.teams[1]?.id || 'team-b',
        homeScore: 0,
        awayScore: 0,
        isRunning: false,
        elapsedSeconds: 0,
        events: [],
      },
      votes: [],
      autoScheduled: true,
      createdAt: new Date().toISOString(),
    });
    changed = true;
  }

  if (changed) {
    saveDb(db);
  }
  return changed;
}

const DEFAULT_ACCOUNTS: Record<string, { username: string; password: string }> = {
  'usr-didi': { username: 'didi', password: '123456' },
  'usr-mario': { username: 'mario', password: '123456' },
};

function ensureDefaultAccounts(db: AppDatabase): boolean {
  let changed = false;
  for (const [id, spec] of Object.entries(DEFAULT_ACCOUNTS)) {
    const user = db.users.find((u) => u.id === id);
    if (!user) continue;
    if (!user.username) {
      user.username = spec.username;
      changed = true;
    }
    if (!user.passwordHash || !user.passwordSalt) {
      const { hash, salt } = hashActionPassword(spec.password);
      user.passwordHash = hash;
      user.passwordSalt = salt;
      user.profileCompleted = true;
      changed = true;
    }
  }
  return changed;
}

function migrateToV3(rawDb: Partial<AppDatabase>): AppDatabase {
  const users = Array.isArray(rawDb.users) ? rawDb.users : [];
  users.forEach((u, idx) => {
    const normalized = normalizePhone(u.phone || '');
    if (typeof u.profileCompleted !== 'boolean') {
      u.phone =
        normalized.length >= 10
          ? normalized
          : `1199001${String(idx + 1).padStart(4, '0')}`;
      u.profileCompleted = true;
    } else {
      u.phone = normalized;
    }
    if (!u.playStyle) u.playStyle = 'Ala veloz / 1x1';
    if (!u.approvalStatus) u.approvalStatus = 'approved';
  });

  const userMap = new Map(users.map((u) => [u.id, u]));
  const rawGroups = Array.isArray(rawDb.groups) ? (rawDb.groups as StoredGroup[]) : [];

  for (const g of rawGroups) {
    const sportType: SportType = isValidSportType(g.sportType) ? g.sportType : 'futsal';
    g.sportType = sportType;
    const sportCfg = getSportConfig(sportType);
    if (!g.playersPerTeam) g.playersPerTeam = sportCfg.defaultPlayersPerTeam;
    if (!Array.isArray(g.members)) g.members = [];
    if (!g.ownerId) g.ownerId = g.createdBy || g.members[0]?.playerId || '';

    for (const m of g.members) {
      const u = userMap.get(m.playerId);
      if (!m.approvalStatus) m.approvalStatus = 'approved';
      if (!m.role) m.role = 'player';
      if (m.playerId === g.ownerId) m.role = 'owner';
      if (!m.dominantFoot) m.dominantFoot = u?.dominantFoot || 'Destro';
      if (!m.preferredPosition) {
        m.preferredPosition = u?.preferredPosition || sportCfg.defaultPosition;
      }
      if (!m.playStyle) m.playStyle = u?.playStyle || sportCfg.defaultPlayStyle;
      if (!m.selfSkills) {
        m.selfSkills = u?.selfSkills
          ? { ...u.selfSkills }
          : { ...m.adminSkills };
      }
    }
  }

  const peladas = Array.isArray(rawDb.peladas) ? rawDb.peladas : [];
  for (const p of peladas) {
    if (!p.playersPerTeam) p.playersPerTeam = 5;
  }

  return {
    schemaVersion: 3,
    users,
    groups: rawGroups,
    finance: Array.isArray(rawDb.finance) ? rawDb.finance : [],
    peladas,
  };
}

let memoryDb: AppDatabase | null = null;
const dataFilePath = resolveDataFile();

export function getDb(): AppDatabase {
  if (memoryDb) return memoryDb;
  try {
    if (fs.existsSync(dataFilePath)) {
      const raw = fs.readFileSync(dataFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppDatabase>;
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        if (
          (parsed.schemaVersion === 3 || parsed.schemaVersion === 2) &&
          Array.isArray(parsed.groups)
        ) {
          memoryDb = migrateToV3(parsed);
          const defaultsUpdated = ensureDefaultAccounts(memoryDb);
          syncRecurringPeladas(memoryDb);
          if (parsed.schemaVersion !== 3 || defaultsUpdated) {
            saveDb(memoryDb);
          }
          return memoryDb;
        }
        // Migrate v1 data into v3
        const seed = createInitialSeed();
        const defaultGroupId = seed.groups[0].id;
        const users = parsed.users as StoredUser[];
        const migratedGroup: StoredGroup = {
          ...seed.groups[0],
          members: users.map((u) => toGroupMember(u, { role: u.role })),
        };
        const migratedFinance = (parsed.finance || []).map((f) => ({
          ...f,
          groupId: (f as FinanceEntry).groupId || defaultGroupId,
        }));
        const migratedPeladas = (parsed.peladas || []).map((p) => ({
          ...p,
          groupId: (p as PeladaSession).groupId || defaultGroupId,
          playersPerTeam: p.playersPerTeam || 5,
        }));
        memoryDb = migrateToV3({
          schemaVersion: 3,
          users,
          groups: [migratedGroup, seed.groups[1]],
          finance: [...migratedFinance, ...seed.finance.filter((f) => f.groupId !== defaultGroupId)],
          peladas: [...migratedPeladas, ...seed.peladas.filter((p) => p.groupId !== defaultGroupId)],
        });
        syncRecurringPeladas(memoryDb);
        saveDb(memoryDb);
        return memoryDb;
      }
    }
  } catch {
    // Fallback to seed if corrupted or unreadable
  }

  memoryDb = createInitialSeed();
  syncRecurringPeladas(memoryDb);
  saveDb(memoryDb);
  return memoryDb;
}

export function saveDb(db: AppDatabase): void {
  memoryDb = db;
  try {
    fs.writeFileSync(dataFilePath, JSON.stringify(db, null, 2), 'utf8');
  } catch {
    // Graceful fallback if filesystem is read-only in restricted runtime
  }
}
