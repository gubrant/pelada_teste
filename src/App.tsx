import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ClipboardCheck,
  Clock,
  Home,
  Lock,
  LogOut,
  Radio,
  Share2,
  Shield,
  Sliders,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AuthGateView } from './components/AuthGateView';
import { FinanceView } from './components/FinanceView';
import { HomeDashboard, type AppTab } from './components/HomeDashboard';
import { LiveMatchView } from './components/LiveMatchView';
import { PeladaHubView } from './components/PeladaHubView';
import { PeladasView } from './components/PeladasView';
import {
  PlayerRegistrationForm,
  type FichaSubmitPayload,
} from './components/PlayerRegistrationForm';
import { PlayersView } from './components/PlayersView';
import type {
  ApprovalStatus,
  AvailableUserOption,
  DominantFoot,
  FinanceCategory,
  FinanceEntry,
  FinanceType,
  GroupSummary,
  MatchEventType,
  PeladaGroup,
  PeladaSession,
  PlayerProfile,
  PlayerStatsSummary,
  SkillRatings,
  SportType,
  TeamRoster,
  UserRole,
} from './types';
import { ApiError, apiFetch, getPeladaShareUrl } from './utils/api';
import { getSportConfig } from './utils/sportConfig';

const NON_MEMBER_USER: PlayerProfile = {
  id: '',
  name: 'Não inscrito',
  phone: '',
  role: 'player',
  approvalStatus: 'approved',
  active: false,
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
  selfSkills: { habilidade: 7, preparoFisico: 7, chute: 7, defesa: 7, ataque: 7 },
  adminSkills: { habilidade: 7, preparoFisico: 7, chute: 7, defesa: 7, ataque: 7 },
  finalRating: 7,
  adminReviewed: false,
  profileCompleted: false,
  createdAt: '',
};

const FEET: DominantFoot[] = ['Destro', 'Canhoto', 'Ambidestro'];

const NAV_ITEMS: {
  id: AppTab;
  label: string;
  icon: typeof Home;
}[] = [
  { id: 'home', label: 'Início', icon: Home },
  { id: 'pelada', label: 'Pelada', icon: CalendarDays },
  { id: 'live', label: 'Ao Vivo', icon: Radio },
  { id: 'players', label: 'Elenco', icon: Users },
  { id: 'finance', label: 'Caixa', icon: Wallet },
];

interface WorkspaceResponse {
  group: PeladaGroup;
  members: PlayerProfile[];
  availableUsers: AvailableUserOption[];
  finance: FinanceEntry[];
  peladas: PeladaSession[];
  stats: Record<string, PlayerStatsSummary>;
}

interface PendingPasswordPrompt {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: (password: string) => Promise<void>;
}

function getInitialPeladaIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const queryId = params.get('pelada')?.trim();
  if (queryId) return queryId;

  const match = window.location.pathname.match(/^\/pelada\/([^/]+)\/?$/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return null;
}

export default function App() {
  // In-memory session state only (never persisted to browser storage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [loggedUser, setLoggedUser] = useState<PlayerProfile | null>(null);
  const [pendingGroupLinkId, setPendingGroupLinkId] = useState<string | null>(
    () => getInitialPeladaIdFromUrl(),
  );

  // Hub state
  const [viewMode, setViewMode] = useState<'hub' | 'workspace'>(() =>
    getInitialPeladaIdFromUrl() ? 'workspace' : 'hub',
  );
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);

  // Active pelada group workspace state
  const [activeGroup, setActiveGroup] = useState<PeladaGroup | null>(null);
  const [members, setMembers] = useState<PlayerProfile[]>([]);
  const [availableUsers, setAvailableUsers] = useState<AvailableUserOption[]>([]);
  const [finance, setFinance] = useState<FinanceEntry[]>([]);
  const [peladas, setPeladas] = useState<PeladaSession[]>([]);
  const [stats, setStats] = useState<Record<string, PlayerStatsSummary>>({});
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedPeladaId, setSelectedPeladaId] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [openInviteOnPlayersTab, setOpenInviteOnPlayersTab] = useState(false);

  // Join Current Workspace Modal
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinPosition, setJoinPosition] = useState('Ala Direito');
  const [joinFoot, setJoinFoot] = useState<DominantFoot>('Destro');
  const [joinPlayStyle, setJoinPlayStyle] = useState('Ala veloz / 1x1');
  const [joinSkills, setJoinSkills] = useState<SkillRatings>({
    habilidade: 7,
    preparoFisico: 7,
    chute: 7,
    defesa: 7,
    ataque: 7,
  });
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Action Password Modal
  const [passwordPrompt, setPasswordPrompt] =
    useState<PendingPasswordPrompt | null>(null);
  const [promptPasswordValue, setPromptPasswordValue] = useState('');
  const [promptError, setPromptError] = useState<string | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);

  const sportCfg = useMemo(
    () => getSportConfig(activeGroup?.sportType),
    [activeGroup?.sportType],
  );

  const workspaceUser = useMemo(() => {
    if (!loggedUser) return NON_MEMBER_USER;
    return members.find((m) => m.id === loggedUser.id && m.active) || NON_MEMBER_USER;
  }, [loggedUser, members]);

  const approvedMembers = useMemo(
    () =>
      members
        .filter((m) => m.active && m.approvalStatus === 'approved')
        .sort((a, b) => {
          const rank = (r: UserRole) => (r === 'owner' ? 0 : r === 'admin' ? 1 : 2);
          if (rank(a.role) !== rank(b.role)) return rank(a.role) - rank(b.role);
          return a.name.localeCompare(b.name, 'pt-BR');
        }),
    [members],
  );

  const pendingMembers = useMemo(
    () => members.filter((m) => m.active && m.approvalStatus === 'pending'),
    [members],
  );

  const isAdminOrOwner =
    (workspaceUser.role === 'owner' || workspaceUser.role === 'admin') &&
    workspaceUser.approvalStatus === 'approved';

  const applyWorkspace = useCallback((ws: WorkspaceResponse) => {
    setActiveGroup(ws.group);
    setMembers(ws.members);
    setAvailableUsers(ws.availableUsers);
    setFinance(ws.finance);
    setPeladas(ws.peladas);
    setStats(ws.stats);
    setSelectedPeladaId((prev) => {
      if (prev && ws.peladas.some((p) => p.id === prev)) return prev;
      return ws.peladas[0]?.id || null;
    });
  }, []);

  const loadGroupsList = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? authToken;
      if (!token) return;
      setLoadingGroups(true);
      try {
        const res = await apiFetch<{ groups: GroupSummary[] }>(
          '/api/groups',
          {},
          token,
        );
        setGroups(res.groups);
      } catch (err) {
        setGlobalError(
          err instanceof Error ? err.message : 'Erro ao carregar peladas.',
        );
      } finally {
        setLoadingGroups(false);
      }
    },
    [authToken],
  );

  const openGroupWorkspace = useCallback(
    async (groupId: string, tokenOverride?: string | null) => {
      const token = tokenOverride ?? authToken;
      if (!token) return;
      setLoadingWorkspace(true);
      setGlobalError(null);
      try {
        const ws = await apiFetch<WorkspaceResponse>(
          `/api/groups/${groupId}`,
          {},
          token,
        );
        applyWorkspace(ws);
        setActiveTab('home');
        setViewMode('workspace');
        window.history.replaceState(
          null,
          '',
          `/?pelada=${encodeURIComponent(groupId)}`,
        );
        window.scrollTo(0, 0);
      } catch (err) {
        setViewMode('hub');
        window.history.replaceState(null, '', '/');
        setGlobalError(
          err instanceof Error
            ? err.message
            : 'Pelada não encontrada ou link inválido.',
        );
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [authToken, applyWorkspace],
  );

  const refreshActiveWorkspace = useCallback(async () => {
    if (!activeGroup || !authToken) return;
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}`,
      {},
      authToken,
    );
    applyWorkspace(ws);
  }, [activeGroup, authToken, applyWorkspace]);

  // Auto-refresh active pelada workspace every 5s while viewing Ao Vivo
  useEffect(() => {
    if (
      !authToken ||
      !loggedUser?.profileCompleted ||
      viewMode !== 'workspace' ||
      activeTab !== 'live' ||
      !activeGroup
    ) {
      return;
    }
    const interval = window.setInterval(async () => {
      try {
        const ws = await apiFetch<WorkspaceResponse>(
          `/api/groups/${activeGroup.id}`,
          {},
          authToken,
        );
        applyWorkspace(ws);
      } catch {
        // Silent background refresh
      }
    }, 5000);
    return () => window.clearInterval(interval);
  }, [authToken, loggedUser?.profileCompleted, viewMode, activeTab, activeGroup, applyWorkspace]);

  async function handleAuthenticated(token: string, user: PlayerProfile) {
    setAuthToken(token);
    setLoggedUser(user);
    setGlobalError(null);
    if (user.profileCompleted) {
      if (pendingGroupLinkId) {
        const targetId = pendingGroupLinkId;
        setPendingGroupLinkId(null);
        await openGroupWorkspace(targetId, token);
      } else {
        setViewMode('hub');
        await loadGroupsList(token);
      }
    }
  }

  async function handleCompleteMandatoryProfile(payload: FichaSubmitPayload) {
    if (!authToken) return;
    const res = await apiFetch<{ user: PlayerProfile }>(
      '/api/auth/profile',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      authToken,
    );
    setLoggedUser(res.user);
    setGlobalError(null);
    if (pendingGroupLinkId) {
      const targetId = pendingGroupLinkId;
      setPendingGroupLinkId(null);
      await openGroupWorkspace(targetId, authToken);
    } else {
      setViewMode('hub');
      await loadGroupsList(authToken);
    }
  }

  function handleLogout() {
    setAuthToken(null);
    setLoggedUser(null);
    setActiveGroup(null);
    setGroups([]);
    setMembers([]);
    setPeladas([]);
    setFinance([]);
    setStats({});
    setSelectedPeladaId(null);
    setActiveTab('home');
    setViewMode('hub');
    setGlobalError(null);
    setPasswordPrompt(null);
    setShowJoinModal(false);
  }

  async function handleReturnToHub() {
    setViewMode('hub');
    setActiveGroup(null);
    setSelectedPeladaId(null);
    setActiveTab('home');
    setGlobalError(null);
    window.history.replaceState(null, '', '/');
    await loadGroupsList(authToken);
    window.scrollTo(0, 0);
  }

  async function handleCopyHeaderLink() {
    const targetUrl =
      viewMode === 'workspace' && activeGroup
        ? getPeladaShareUrl(activeGroup.id)
        : window.location.origin;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  function openJoinCurrentGroupModal() {
    if (!loggedUser) return;
    setJoinError(null);
    setJoinPosition(
      sportCfg.positions.includes(loggedUser.preferredPosition)
        ? loggedUser.preferredPosition
        : sportCfg.defaultPosition,
    );
    setJoinFoot(loggedUser.dominantFoot || 'Destro');
    setJoinPlayStyle(
      sportCfg.playStyles.includes(loggedUser.playStyle)
        ? loggedUser.playStyle
        : sportCfg.defaultPlayStyle,
    );
    setJoinSkills({ ...loggedUser.selfSkills });
    setShowJoinModal(true);
  }

  async function handleRequestJoinFromHub(
    groupId: string,
    payload: {
      preferredPosition: string;
      dominantFoot: DominantFoot;
      playStyle: string;
      selfSkills: SkillRatings;
    },
  ) {
    if (!authToken) return;
    await apiFetch<{
      status: ApprovalStatus;
      workspace: WorkspaceResponse;
    }>(
      `/api/groups/${groupId}/join`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      authToken,
    );
    await loadGroupsList(authToken);
  }

  // Hub create group
  async function handleCreateGroup(payload: {
    name: string;
    sportType: SportType;
    description: string;
    dayOfWeek: number;
    time: string;
    location: string;
    teamCount: number;
    playersPerTeam: number;
    autoSchedule: boolean;
    actionPassword: string;
  }) {
    if (!authToken) return;
    const res = await apiFetch<{
      group: PeladaGroup;
      actor?: PlayerProfile;
    }>(
      '/api/groups',
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
    await loadGroupsList(authToken);
    await openGroupWorkspace(res.group.id, authToken);
  }

  async function handleJoinCurrentGroupSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeGroup || !authToken) return;
    setJoinError(null);
    setJoining(true);
    try {
      const res = await apiFetch<{
        status: ApprovalStatus;
        workspace: WorkspaceResponse;
        actor: PlayerProfile;
      }>(
        `/api/groups/${activeGroup.id}/join`,
        {
          method: 'POST',
          body: JSON.stringify({
            preferredPosition: joinPosition,
            dominantFoot: joinFoot,
            playStyle: joinPlayStyle,
            selfSkills: joinSkills,
          }),
        },
        authToken,
      );
      applyWorkspace(res.workspace);
      setShowJoinModal(false);
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Erro ao enviar solicitação.',
      );
    } finally {
      setJoining(false);
    }
  }

  async function ensureGroupPassword(password: string) {
    if (!activeGroup || !authToken) return;
    if (!activeGroup.hasActionPassword) {
      const ws = await apiFetch<WorkspaceResponse>(
        `/api/groups/${activeGroup.id}/setup-password`,
        { method: 'POST', body: JSON.stringify({ newPassword: password }) },
        authToken,
      );
      applyWorkspace(ws);
    }
  }

  async function handleSetupPassword(payload: {
    currentPassword?: string;
    newPassword: string;
  }) {
    if (!activeGroup || !authToken) return;
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}/setup-password`,
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
    applyWorkspace(ws);
  }

  async function handleUpdateGroup(payload: Record<string, unknown>) {
    if (!activeGroup || !authToken) return;
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      authToken,
    );
    applyWorkspace(ws);
  }

  async function handleDeleteGroup() {
    if (!activeGroup || !authToken) return;
    await apiFetch<{ deletedId: string }>(
      `/api/groups/${activeGroup.id}`,
      { method: 'DELETE' },
      authToken,
    );
    await handleReturnToHub();
  }

  // Member mutations scoped to activeGroup
  async function handleAddExistingMember(
    existingUserId: string,
    role: UserRole,
    actionPassword: string,
  ) {
    if (!activeGroup || !authToken) return;
    await ensureGroupPassword(actionPassword);
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}/members`,
      {
        method: 'POST',
        body: JSON.stringify({ existingUserId, role, actionPassword }),
      },
      authToken,
      actionPassword,
    );
    applyWorkspace(ws);
  }

  async function handleCreatePlayer(
    payload: Record<string, unknown>,
    actionPassword: string,
  ) {
    if (!activeGroup || !authToken) return;
    await ensureGroupPassword(actionPassword);
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}/members`,
      { method: 'POST', body: JSON.stringify({ ...payload, actionPassword }) },
      authToken,
      actionPassword,
    );
    applyWorkspace(ws);
  }

  async function handleInviteGuest(payload: FichaSubmitPayload) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{ workspace: WorkspaceResponse }>(
      `/api/groups/${activeGroup.id}/invite`,
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
    applyWorkspace(res.workspace);
  }

  function handleApprovePendingPlayer(player: PlayerProfile) {
    if (!activeGroup || !authToken) return;
    setPromptPasswordValue('');
    setPromptError(null);
    setPasswordPrompt({
      title: `Aprovar ${player.name}`,
      description: activeGroup.hasActionPassword
        ? 'Digite a senha de alterações da pelada para confirmar a participação deste atleta.'
        : 'Defina a senha de alterações desta pelada (1º uso) para aprovar este atleta.',
      confirmLabel: player.isGuestInvite ? 'Aprovar convidado' : 'Aprovar inscrição',
      onConfirm: async (pwd: string) => {
        await ensureGroupPassword(pwd);
        const ws = await apiFetch<WorkspaceResponse>(
          `/api/groups/${activeGroup.id}/members/${player.id}/approve`,
          { method: 'POST', body: JSON.stringify({ actionPassword: pwd }) },
          authToken,
          pwd,
        );
        applyWorkspace(ws);
      },
    });
  }

  async function handleRejectPendingPlayer(playerId: string) {
    if (!activeGroup || !authToken) return;
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}/members/${playerId}/reject`,
      { method: 'POST' },
      authToken,
    );
    applyWorkspace(ws);
  }

  async function handleUpdatePlayer(id: string, payload: Record<string, unknown>) {
    if (!activeGroup || !authToken) return;
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}/members/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      authToken,
    );
    applyWorkspace(ws);
    if (loggedUser && id === loggedUser.id) {
      const updatedSelf = ws.members.find((m) => m.id === loggedUser.id);
      if (updatedSelf) {
        setLoggedUser((prev) =>
          prev
            ? {
                ...prev,
                name: updatedSelf.name,
                phone: updatedSelf.phone,
                avatarUrl: updatedSelf.avatarUrl,
                address: updatedSelf.address,
                health: updatedSelf.health,
              }
            : prev,
        );
      }
    }
  }

  async function handleDeletePlayer(id: string) {
    if (!activeGroup || !authToken) return;
    const ws = await apiFetch<WorkspaceResponse>(
      `/api/groups/${activeGroup.id}/members/${id}`,
      { method: 'DELETE' },
      authToken,
    );
    applyWorkspace(ws);
  }

  // Finance mutations
  async function handleCreateFinance(
    payload: {
      type: FinanceType;
      date: string;
      description: string;
      category: FinanceCategory;
      amount: number;
      receiptUrl?: string;
    },
    actionPassword: string,
  ) {
    if (!activeGroup || !authToken) return;
    await ensureGroupPassword(actionPassword);
    const res = await apiFetch<{ entry: FinanceEntry }>(
      `/api/groups/${activeGroup.id}/finance`,
      { method: 'POST', body: JSON.stringify({ ...payload, actionPassword }) },
      authToken,
      actionPassword,
    );
    setFinance((prev) => [res.entry, ...prev]);
  }

  async function handleUpdateFinance(
    entryId: string,
    payload: {
      type: FinanceType;
      date: string;
      description: string;
      category: FinanceCategory;
      amount: number;
      receiptUrl?: string;
    },
    actionPassword: string,
  ) {
    if (!activeGroup || !authToken) return;
    await ensureGroupPassword(actionPassword);
    const res = await apiFetch<{ entry: FinanceEntry }>(
      `/api/groups/${activeGroup.id}/finance/${entryId}`,
      { method: 'PUT', body: JSON.stringify({ ...payload, actionPassword }) },
      authToken,
      actionPassword,
    );
    setFinance((prev) => prev.map((f) => (f.id === entryId ? res.entry : f)));
  }

  function handleDeleteFinance(entry: FinanceEntry) {
    if (!activeGroup || !authToken) return;
    setPromptPasswordValue('');
    setPromptError(null);
    setPasswordPrompt({
      title: 'Excluir lançamento',
      description: activeGroup.hasActionPassword
        ? `Confirme a senha da pelada para excluir "${entry.description}".`
        : `Defina a senha da pelada (1º uso) para excluir "${entry.description}".`,
      confirmLabel: 'Confirmar exclusão',
      onConfirm: async (pwd: string) => {
        await ensureGroupPassword(pwd);
        await apiFetch<{ deletedId: string }>(
          `/api/groups/${activeGroup.id}/finance/${entry.id}`,
          { method: 'DELETE', body: JSON.stringify({ actionPassword: pwd }) },
          authToken,
          pwd,
        );
        setFinance((prev) => prev.filter((f) => f.id !== entry.id));
      },
    });
  }

  async function handlePasswordPromptSubmit(e: FormEvent) {
    e.preventDefault();
    if (!passwordPrompt) return;
    const clean = promptPasswordValue.trim();
    if (clean.length < 4) {
      setPromptError('Informe a senha com pelo menos 4 caracteres.');
      return;
    }
    setPromptError(null);
    setPromptBusy(true);
    try {
      await passwordPrompt.onConfirm(clean);
      setPasswordPrompt(null);
      setPromptPasswordValue('');
    } catch (err) {
      if (err instanceof ApiError) {
        setPromptError(err.message);
      } else {
        setPromptError('Erro ao validar senha.');
      }
    } finally {
      setPromptBusy(false);
    }
  }

  // Match session mutations scoped to activeGroup
  async function handleCreatePelada(payload: {
    title: string;
    date: string;
    time: string;
    scheduledAt?: string;
    location: string;
    teamCount: number;
    playersPerTeam: number;
    presentPlayerIds: string[];
  }) {
    if (!activeGroup || !authToken) throw new Error('Pelada não selecionada.');
    const res = await apiFetch<{ pelada: PeladaSession }>(
      `/api/groups/${activeGroup.id}/peladas`,
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
    await refreshActiveWorkspace();
    return res.pelada;
  }

  async function handleDeletePelada(id: string) {
    if (!activeGroup || !authToken) return;
    await apiFetch<{ deletedId: string }>(
      `/api/groups/${activeGroup.id}/peladas/${id}`,
      { method: 'DELETE' },
      authToken,
    );
    await refreshActiveWorkspace();
  }

  async function handleCancelPelada(id: string, reason?: string) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{ pelada: PeladaSession }>(
      `/api/groups/${activeGroup.id}/peladas/${id}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === id ? res.pelada : p)));
  }

  async function handleReactivatePelada(id: string) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{ pelada: PeladaSession }>(
      `/api/groups/${activeGroup.id}/peladas/${id}/reactivate`,
      { method: 'POST' },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === id ? res.pelada : p)));
  }

  async function handleToggleAttendance(peladaId: string, playerId?: string) {
    if (!activeGroup || !authToken) return;
    if (!workspaceUser.id || workspaceUser.approvalStatus !== 'approved') {
      openJoinCurrentGroupModal();
      return;
    }
    const res = await apiFetch<{ pelada: PeladaSession }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/attendance`,
      { method: 'POST', body: JSON.stringify(playerId ? { playerId } : {}) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
  }

  async function handleDrawTeams(
    peladaId: string,
    teamCount: number,
    playersPerTeam: number,
  ) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{ pelada: PeladaSession }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/draw-teams`,
      { method: 'POST', body: JSON.stringify({ teamCount, playersPerTeam }) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
  }

  async function handleUpdateTeams(peladaId: string, teams: TeamRoster[]) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{ pelada: PeladaSession }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/teams`,
      { method: 'PUT', body: JSON.stringify({ teams }) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
  }

  async function handleLiveControl(
    peladaId: string,
    payload: Record<string, unknown>,
  ) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{
      pelada: PeladaSession;
      stats?: Record<string, PlayerStatsSummary>;
    }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/live/control`,
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
    if (res.stats) setStats(res.stats);
  }

  async function handleAddLiveEvent(
    peladaId: string,
    payload: {
      type: MatchEventType;
      teamId: string;
      playerId: string;
      assistPlayerId?: string;
    },
  ) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{
      pelada: PeladaSession;
      stats?: Record<string, PlayerStatsSummary>;
    }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/live/event`,
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
    if (res.stats) setStats(res.stats);
  }

  async function handleDeleteLiveEvent(peladaId: string, eventId: string) {
    if (!activeGroup || !authToken) return;
    const res = await apiFetch<{
      pelada: PeladaSession;
      stats?: Record<string, PlayerStatsSummary>;
    }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/live/event/${eventId}`,
      { method: 'DELETE' },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
    if (res.stats) setStats(res.stats);
  }

  async function handleCastVote(peladaId: string, targetPlayerId: string) {
    if (!activeGroup || !authToken) return;
    if (!workspaceUser.id || workspaceUser.approvalStatus !== 'approved') {
      openJoinCurrentGroupModal();
      return;
    }
    const res = await apiFetch<{
      pelada: PeladaSession;
      stats: Record<string, PlayerStatsSummary>;
    }>(
      `/api/groups/${activeGroup.id}/peladas/${peladaId}/vote`,
      { method: 'POST', body: JSON.stringify({ targetPlayerId }) },
      authToken,
    );
    setPeladas((prev) => prev.map((p) => (p.id === peladaId ? res.pelada : p)));
    setStats(res.stats);
  }

  function navigateTo(tab: AppTab, peladaId?: string) {
    if (peladaId) setSelectedPeladaId(peladaId);
    setActiveTab(tab);
    window.scrollTo(0, 0);
  }

  const isAuthenticated = Boolean(authToken && loggedUser);
  const needsMandatoryFicha = Boolean(loggedUser && !loggedUser.profileCompleted);

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-slate-900 flex flex-col">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-3 sm:gap-6">
          {/* Zone 1 */}
          <div className="flex items-center gap-2.5 min-w-0">
            {isAuthenticated && !needsMandatoryFicha && viewMode === 'workspace' ? (
              <button
                type="button"
                onClick={handleReturnToHub}
                className="min-h-[40px] px-2 -ml-1 rounded-lg active:bg-slate-100 text-slate-800 inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-emerald-700" />
                <span>Peladas</span>
              </button>
            ) : (
              <span className="text-lg font-display font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                QuadraLivre
              </span>
            )}

            {isAuthenticated && !needsMandatoryFicha && viewMode === 'workspace' && activeGroup && (
              <span className="hidden sm:inline text-sm font-display font-bold text-slate-900 truncate max-w-[200px]">
                {activeGroup.name}
              </span>
            )}
          </div>

          {/* Zone 2 */}
          {isAuthenticated && !needsMandatoryFicha && viewMode === 'workspace' && activeGroup ? (
            <nav
              aria-label="Navegação da pelada"
              className="hidden md:flex items-center gap-5"
            >
              {NAV_ITEMS.map((item) => {
                const active = activeTab === item.id;
                const badgeCount =
                  item.id === 'players' && isAdminOrOwner ? pendingMembers.length : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`min-h-[40px] px-1 text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-emerald-700 text-emerald-700'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{item.label}</span>
                    {badgeCount > 0 && (
                      <span className="text-xs font-mono text-amber-700">
                        ({badgeCount})
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          ) : (
            <p className="hidden md:block text-xs font-medium text-slate-500 whitespace-nowrap">
              Futsal · Society · Campo
            </p>
          )}

          {/* Zone 3 */}
          <div className="flex items-center gap-2 shrink-0">
            {isAuthenticated && !needsMandatoryFicha && (
              <button
                type="button"
                onClick={handleCopyHeaderLink}
                className="min-h-[38px] px-3 rounded-lg bg-slate-900 active:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {copiedLink
                    ? 'Copiado!'
                    : viewMode === 'workspace'
                      ? 'Copiar link'
                      : 'Compartilhar'}
                </span>
              </button>
            )}

            {isAuthenticated && (
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white active:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
                <span>Sair</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main
        className={`flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-3 sm:pt-6 ${
          isAuthenticated && !needsMandatoryFicha && viewMode === 'workspace'
            ? 'pb-20 md:pb-10'
            : 'pb-10'
        }`}
      >
        {globalError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {globalError}
          </div>
        )}

        {/* Gate 1: Simple Login / Create Account (Name + 6-character password) */}
        {!isAuthenticated ? (
          <AuthGateView
            pendingGroupLinkId={pendingGroupLinkId}
            onAuthenticated={handleAuthenticated}
          />
        ) : needsMandatoryFicha && loggedUser ? (
          /* Gate 2: Mandatory Registration Ficha after Login */
          <div className="max-w-2xl mx-auto py-2 sm:py-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-7 space-y-5">
              <div className="pb-4 border-b border-slate-200 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                  <ClipboardCheck className="w-4 h-4" />
                  <span>Etapa Obrigatória Pós-Login</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900">
                  Complete sua Ficha de Inscrição
                </h1>
                <p className="text-xs sm:text-sm text-slate-600">
                  Olá, <strong>{loggedUser.name}</strong>! Preencha os dados da sua ficha para liberar a escolha de peladas e enviar sua solicitação ao dono/administrador.
                </p>
              </div>

              <PlayerRegistrationForm
                mode="profile"
                sportType="futsal"
                initialProfile={loggedUser}
                submitLabel="Salvar Ficha e Escolher Pelada"
                submittingLabel="Salvando ficha..."
                onSubmit={handleCompleteMandatoryProfile}
              />
            </div>
          </div>
        ) : viewMode === 'hub' ? (
          loadingGroups && groups.length === 0 ? (
            <div className="space-y-3">
              <div className="h-32 rounded-xl bg-slate-200" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="h-44 rounded-xl bg-slate-200" />
                <div className="h-44 rounded-xl bg-slate-200" />
              </div>
            </div>
          ) : (
            <PeladaHubView
              currentUser={loggedUser!}
              groups={groups}
              onOpenGroup={(gid) => openGroupWorkspace(gid)}
              onRequestJoinGroup={handleRequestJoinFromHub}
              onCreateGroup={handleCreateGroup}
            />
          )
        ) : loadingWorkspace && !activeGroup ? (
          <div className="space-y-3">
            <div className="h-44 rounded-xl bg-slate-200" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="h-24 rounded-xl bg-slate-200" />
              <div className="h-24 rounded-xl bg-slate-200" />
              <div className="h-24 rounded-xl bg-slate-200" />
              <div className="h-24 rounded-xl bg-slate-200" />
            </div>
          </div>
        ) : activeGroup ? (
          <>
            {/* Compact Authenticated Workspace Identity Bar */}
            <div className="mb-4 space-y-2.5">
              <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
                  {isAdminOrOwner ? (
                    <Shield className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-900 truncate">
                    {loggedUser!.name}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-600 truncate">
                    {!workspaceUser.id
                      ? 'Ainda não inscrito nesta pelada'
                      : workspaceUser.approvalStatus === 'pending'
                        ? 'Inscrição aguardando aprovação'
                        : workspaceUser.role === 'owner'
                          ? 'Dono da pelada'
                          : workspaceUser.role === 'admin'
                            ? 'Admin delegado'
                            : 'Peladeiro aprovado'}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!workspaceUser.id ? (
                    <button
                      type="button"
                      onClick={openJoinCurrentGroupModal}
                      className="min-h-[38px] w-full sm:w-auto px-4 rounded-lg bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Solicitar Inscrição</span>
                    </button>
                  ) : workspaceUser.approvalStatus === 'approved' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenInviteOnPlayersTab(true);
                        navigateTo('players');
                      }}
                      className="min-h-[38px] px-3.5 rounded-lg border border-emerald-700 bg-emerald-50 active:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Convidar Peladeiro</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {workspaceUser.id && workspaceUser.approvalStatus === 'pending' && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      Sua solicitação foi enviada ao dono/administrador desta pelada. Você já pode ajustar suas características no Elenco.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('players')}
                    className="min-h-[36px] px-3 rounded-lg bg-amber-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Minha Ficha
                  </button>
                </div>
              )}

              {isAdminOrOwner && pendingMembers.length > 0 && activeTab !== 'players' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      <strong>
                        {pendingMembers.length}{' '}
                        {pendingMembers.length === 1
                          ? 'pedido/convite aguardando aprovação'
                          : 'pedidos/convites aguardando aprovação'}
                      </strong>{' '}
                      nesta pelada.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('players')}
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Aprovar
                  </button>
                </div>
              )}
            </div>

            {activeTab === 'home' && (
              <HomeDashboard
                activeGroup={activeGroup}
                currentUser={workspaceUser}
                players={members}
                peladas={peladas}
                finance={finance}
                stats={stats}
                onNavigate={navigateTo}
                onToggleAttendance={(pid) => handleToggleAttendance(pid)}
                onOpenRequestJoin={openJoinCurrentGroupModal}
                onOpenInviteGuest={() => {
                  setOpenInviteOnPlayersTab(true);
                  navigateTo('players');
                }}
                onUpdateGroup={handleUpdateGroup}
                onSetupPassword={handleSetupPassword}
                onDeleteGroup={handleDeleteGroup}
              />
            )}

            {activeTab === 'pelada' && (
              <PeladasView
                activeGroup={activeGroup}
                currentUser={workspaceUser}
                players={approvedMembers}
                peladas={peladas}
                selectedPeladaId={selectedPeladaId}
                onSelectPelada={setSelectedPeladaId}
                onCreatePelada={handleCreatePelada}
                onDeletePelada={handleDeletePelada}
                onCancelPelada={handleCancelPelada}
                onReactivatePelada={handleReactivatePelada}
                onToggleAttendance={handleToggleAttendance}
                onDrawTeams={handleDrawTeams}
                onUpdateTeams={handleUpdateTeams}
                onCastVote={handleCastVote}
                onOpenLive={(pid) => navigateTo('live', pid)}
              />
            )}

            {activeTab === 'live' && (
              <LiveMatchView
                currentUser={workspaceUser}
                players={approvedMembers}
                peladas={peladas}
                stats={stats}
                selectedPeladaId={selectedPeladaId}
                onSelectPelada={setSelectedPeladaId}
                onLiveControl={handleLiveControl}
                onAddEvent={handleAddLiveEvent}
                onDeleteEvent={handleDeleteLiveEvent}
                onFinishAndVote={(pid) => navigateTo('pelada', pid)}
              />
            )}

            {activeTab === 'players' && (
              <PlayersView
                activeGroup={activeGroup}
                currentUser={workspaceUser}
                players={members}
                availableUsers={availableUsers}
                stats={stats}
                onAddExistingMember={handleAddExistingMember}
                onCreatePlayer={handleCreatePlayer}
                onInviteGuest={handleInviteGuest}
                onApprovePending={handleApprovePendingPlayer}
                onRejectPending={handleRejectPendingPlayer}
                onUpdatePlayer={handleUpdatePlayer}
                onDeletePlayer={handleDeletePlayer}
                initialInviteModal={openInviteOnPlayersTab}
                onConsumeInitialInvite={() => setOpenInviteOnPlayersTab(false)}
              />
            )}

            {activeTab === 'finance' && (
              <FinanceView
                activeGroup={activeGroup}
                currentUser={workspaceUser}
                entries={finance}
                onCreateEntry={handleCreateFinance}
                onUpdateEntry={handleUpdateFinance}
                onDeleteEntry={handleDeleteFinance}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Mobile Fixed 5-Tab Bottom Bar */}
      {isAuthenticated && !needsMandatoryFicha && viewMode === 'workspace' && activeGroup && (
        <nav
          aria-label="Menu celular"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe"
        >
          <div className="grid grid-cols-5 h-14">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const hasPending =
                item.id === 'players' && isAdminOrOwner && pendingMembers.length > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                    active ? 'text-emerald-700' : 'text-slate-500 active:text-slate-900'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                  <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                  {hasPending && (
                    <span className="absolute top-1 right-2.5 text-[10px] font-mono font-bold text-amber-700">
                      +{pendingMembers.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Modal: Solicitar Inscrição na Pelada Atual */}
      {showJoinModal && activeGroup && loggedUser && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">
                  Solicitar Inscrição · {activeGroup.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Confirme suas características em {sportCfg.shortLabel} para o dono/admin aprovar sua entrada.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowJoinModal(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {joinError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                {joinError}
              </div>
            )}

            <form onSubmit={handleJoinCurrentGroupSubmit} className="space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                Solicitando como <strong>{loggedUser.name}</strong> (sua ficha já será enviada ao dono/admin).
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Posição ({sportCfg.shortLabel})
                  </label>
                  <select
                    value={joinPosition}
                    onChange={(e) => setJoinPosition(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                  >
                    {sportCfg.positions.map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pé dominante
                  </label>
                  <select
                    value={joinFoot}
                    onChange={(e) => setJoinFoot(e.target.value as DominantFoot)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                  >
                    {FEET.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Estilo / Característica principal ({sportCfg.shortLabel})
                </label>
                <select
                  value={joinPlayStyle}
                  onChange={(e) => setJoinPlayStyle(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                >
                  {sportCfg.playStyles.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Autoavaliação inicial para {sportCfg.label} (1 a 10):</span>
                </p>
                {(
                  Object.keys(sportCfg.skillLabels) as (keyof SkillRatings)[]
                ).map((key) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <label className="text-xs text-slate-700 flex-1">
                      {sportCfg.skillLabels[key]}
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={1}
                      value={joinSkills[key]}
                      onChange={(e) =>
                        setJoinSkills((prev) => ({
                          ...prev,
                          [key]: Number(e.target.value),
                        }))
                      }
                      className="w-28 accent-emerald-700"
                    />
                    <span className="w-6 text-right font-mono tabular-nums text-xs font-bold text-slate-900">
                      {joinSkills[key]}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowJoinModal(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={joining}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {joining ? 'Enviando...' : 'Solicitar Inscrição'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Senha de Alteração da Pelada */}
      {passwordPrompt && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-700" />
                <h2 className="text-base font-display font-bold text-slate-900">
                  {passwordPrompt.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setPasswordPrompt(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">{passwordPrompt.description}</p>

            {promptError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {promptError}
              </div>
            )}

            <form onSubmit={handlePasswordPromptSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Senha da pelada *
                </label>
                <input
                  type="password"
                  autoFocus
                  required
                  minLength={4}
                  autoComplete="off"
                  placeholder="Digite a senha de alterações"
                  value={promptPasswordValue}
                  onChange={(e) => setPromptPasswordValue(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasswordPrompt(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={promptBusy}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {promptBusy ? 'Confirmando...' : passwordPrompt.confirmLabel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
