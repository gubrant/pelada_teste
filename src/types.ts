import type { SportType } from './utils/sportConfig';

export type { SportType };

export type UserRole = 'owner' | 'admin' | 'player';

export type ApprovalStatus = 'approved' | 'pending' | 'rejected';

export type DominantFoot = 'Destro' | 'Canhoto' | 'Ambidestro';

export type FutsalPosition = string;

export type BloodType =
  | 'A+'
  | 'A-'
  | 'B+'
  | 'B-'
  | 'AB+'
  | 'AB-'
  | 'O+'
  | 'O-'
  | 'Não informado';

export interface SkillRatings {
  habilidade: number;
  preparoFisico: number;
  chute: number;
  defesa: number;
  ataque: number;
}

export interface HealthInfo {
  emergencyContact: string;
  healthPlan: string;
  bloodType: BloodType;
  healthIssues: string;
  continuousMedication: string;
}

export interface PlayerProfile {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  active: boolean;
  avatarUrl: string;
  address: string;
  dominantFoot: DominantFoot;
  preferredPosition: string;
  playStyle: string;
  health: HealthInfo;
  selfSkills: SkillRatings;
  adminSkills: SkillRatings;
  finalRating: number;
  adminReviewed: boolean;
  profileCompleted?: boolean;
  isGuestInvite?: boolean;
  invitedById?: string;
  invitedByName?: string;
  inviteNote?: string;
  createdAt: string;
}

export interface AvailableUserOption {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string;
  preferredPosition: string;
  dominantFoot: DominantFoot;
}

export interface GroupMember {
  playerId: string;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  active: boolean;
  dominantFoot: DominantFoot;
  preferredPosition: string;
  playStyle: string;
  selfSkills: SkillRatings;
  adminSkills: SkillRatings;
  finalRating: number;
  adminReviewed: boolean;
  isGuestInvite?: boolean;
  invitedById?: string;
  invitedByName?: string;
  inviteNote?: string;
  joinedAt: string;
}

export interface PeladaGroup {
  id: string;
  name: string;
  description: string;
  sportType: SportType;
  dayOfWeek: number; // 0 = Domingo ... 6 = Sábado
  time: string;
  location: string;
  teamCount: number;
  playersPerTeam: number;
  autoSchedule: boolean;
  ownerId: string;
  hasActionPassword: boolean;
  createdBy: string;
  createdAt: string;
  members: GroupMember[];
}

export interface GroupSummary {
  id: string;
  name: string;
  description: string;
  sportType: SportType;
  dayOfWeek: number;
  time: string;
  location: string;
  teamCount: number;
  playersPerTeam: number;
  autoSchedule: boolean;
  ownerId: string;
  hasActionPassword: boolean;
  memberCount: number;
  pendingCount: number;
  adminCount: number;
  creatorName: string;
  isMember: boolean;
  myRole: UserRole | null;
  myApprovalStatus: ApprovalStatus | null;
  nextMatchDate?: string;
  nextMatchTime?: string;
  nextMatchStatus?: PeladaStatus;
  balance?: number;
}

export type FinanceType = 'income' | 'expense';

export type FinanceCategory =
  | 'Mensalidade'
  | 'Diária Avulsa'
  | 'Aluguel de Quadra'
  | 'Material/Coletes'
  | 'Confraternização'
  | 'Outros';

export interface FinanceEntry {
  id: string;
  groupId: string;
  type: FinanceType;
  date: string;
  description: string;
  category: FinanceCategory;
  amount: number;
  receiptUrl?: string;
  createdBy: string;
  createdAt: string;
}

export type TeamColor = 'emerald' | 'amber' | 'slate' | 'rose';

export interface TeamRoster {
  id: string;
  name: string;
  color: TeamColor;
  playerIds: string[];
}

export type MatchEventType = 'goal' | 'assist' | 'save';

export interface MatchEvent {
  id: string;
  type: MatchEventType;
  teamId: string;
  playerId: string;
  assistPlayerId?: string;
  minute: number;
  createdAt: string;
}

export interface LiveMatchState {
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  isRunning: boolean;
  elapsedSeconds: number;
  lastStartedAt?: number;
  events: MatchEvent[];
}

export interface PostMatchVote {
  voterId: string;
  targetPlayerId: string;
  createdAt: string;
}

export type PeladaStatus = 'scheduled' | 'live' | 'completed' | 'cancelled';

export interface PeladaSession {
  id: string;
  groupId: string;
  title: string;
  date: string;
  time: string;
  location: string;
  teamCount: number;
  playersPerTeam: number;
  status: PeladaStatus;
  presentPlayerIds: string[];
  teams: TeamRoster[];
  adjustmentNote?: string;
  live: LiveMatchState;
  votes: PostMatchVote[];
  autoScheduled?: boolean;
  scheduledAt?: string;
  cancellationReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  createdAt: string;
}

export interface PlayerStatsSummary {
  playerId: string;
  goals: number;
  assists: number;
  saves: number;
  matchesAttended: number;
  craqueVotes: number;
  craqueTitles: number;
}
