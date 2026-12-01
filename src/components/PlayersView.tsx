import { useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  Clock,
  HeartPulse,
  Lock,
  Phone,
  Plus,
  Search,
  Shield,
  Sliders,
  Trash2,
  Upload,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AvailableUserOption,
  BloodType,
  DominantFoot,
  PeladaGroup,
  PlayerProfile,
  PlayerStatsSummary,
  SkillRatings,
  UserRole,
} from '../types';
import { compressImageFile } from '../utils/api';
import { formatPhoneBR, isValidPhone, maskPhoneInput, normalizePhone } from '../utils/phone';
import { getSportConfig } from '../utils/sportConfig';
import { PlayerAvatar } from './PlayerAvatar';
import {
  PlayerRegistrationForm,
  type FichaSubmitPayload,
} from './PlayerRegistrationForm';

const FEET: DominantFoot[] = ['Destro', 'Canhoto', 'Ambidestro'];

const BLOOD_TYPES: BloodType[] = [
  'O+',
  'O-',
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'Não informado',
];

function avgSkill(skills: SkillRatings): number {
  const sum =
    skills.habilidade +
    skills.preparoFisico +
    skills.chute +
    skills.defesa +
    skills.ataque;
  return Math.round((sum / 5) * 10) / 10;
}

interface PlayersViewProps {
  activeGroup: PeladaGroup;
  currentUser: PlayerProfile;
  players: PlayerProfile[];
  availableUsers: AvailableUserOption[];
  stats: Record<string, PlayerStatsSummary>;
  onAddExistingMember: (
    existingUserId: string,
    role: UserRole,
    actionPassword: string,
  ) => Promise<void>;
  onCreatePlayer: (
    payload: Record<string, unknown>,
    actionPassword: string,
  ) => Promise<void>;
  onInviteGuest: (payload: FichaSubmitPayload) => Promise<void>;
  onApprovePending: (player: PlayerProfile) => void;
  onRejectPending: (playerId: string) => Promise<void>;
  onUpdatePlayer: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeletePlayer: (id: string) => Promise<void>;
  initialInviteModal?: boolean;
  onConsumeInitialInvite?: () => void;
}

type ModalTab = 'geral' | 'saude' | 'habilidades';
type AddMode = 'new' | 'existing';

export function PlayersView({
  activeGroup,
  currentUser,
  players,
  availableUsers,
  stats,
  onAddExistingMember,
  onCreatePlayer,
  onInviteGuest,
  onApprovePending,
  onRejectPending,
  onUpdatePlayer,
  onDeletePlayer,
  initialInviteModal = false,
  onConsumeInitialInvite,
}: PlayersViewProps) {
  const sportCfg = getSportConfig(activeGroup.sportType);
  const skillFields: { key: keyof SkillRatings; label: string }[] = [
    { key: 'habilidade', label: sportCfg.skillLabels.habilidade },
    { key: 'preparoFisico', label: sportCfg.skillLabels.preparoFisico },
    { key: 'chute', label: sportCfg.skillLabels.chute },
    { key: 'defesa', label: sportCfg.skillLabels.defesa },
    { key: 'ataque', label: sportCfg.skillLabels.ataque },
  ];

  const isAdmin =
    (currentUser.role === 'owner' || currentUser.role === 'admin') &&
    currentUser.approvalStatus === 'approved';
  const isOwner =
    Boolean(currentUser.id) &&
    (currentUser.role === 'owner' || activeGroup.ownerId === currentUser.id);

  const isApprovedMember =
    Boolean(currentUser.id) &&
    currentUser.active &&
    currentUser.approvalStatus === 'approved';

  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all'>('active');
  const [roleQuickBusyId, setRoleQuickBusyId] = useState<string | null>(null);
  const [rejectBusyId, setRejectBusyId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(initialInviteModal);

  // Selected player or new player modal
  const [editingPlayer, setEditingPlayer] = useState<PlayerProfile | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('new');
  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [existingRole, setExistingRole] = useState<UserRole>('player');
  const [actionPassword, setActionPassword] = useState('');
  const [modalTab, setModalTab] = useState<ModalTab>('geral');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('player');
  const [active, setActive] = useState(true);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [address, setAddress] = useState('');
  const [dominantFoot, setDominantFoot] = useState<DominantFoot>('Destro');
  const [preferredPosition, setPreferredPosition] = useState<string>(
    sportCfg.defaultPosition,
  );
  const [playStyle, setPlayStyle] = useState<string>(sportCfg.defaultPlayStyle);

  const [emergencyContact, setEmergencyContact] = useState('');
  const [healthPlan, setHealthPlan] = useState('');
  const [bloodType, setBloodType] = useState<BloodType>('Não informado');
  const [healthIssues, setHealthIssues] = useState('Nenhum');
  const [continuousMedication, setContinuousMedication] = useState('Nenhum');

  const [selfSkills, setSelfSkills] = useState<SkillRatings>({
    habilidade: 7,
    preparoFisico: 7,
    chute: 7,
    defesa: 7,
    ataque: 7,
  });
  const [adminSkills, setAdminSkills] = useState<SkillRatings>({
    habilidade: 7,
    preparoFisico: 7,
    chute: 7,
    defesa: 7,
    ataque: 7,
  });

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const pendingPlayers = useMemo(
    () =>
      players.filter(
        (p) => p.active && p.approvalStatus === 'pending',
      ),
    [players],
  );

  const mySentPendingInvites = useMemo(
    () =>
      pendingPlayers.filter(
        (p) => p.isGuestInvite && p.invitedById === currentUser.id,
      ),
    [pendingPlayers, currentUser.id],
  );

  const admins = useMemo(
    () =>
      players.filter(
        (p) =>
          p.active &&
          p.approvalStatus === 'approved' &&
          (p.role === 'owner' || p.role === 'admin'),
      ),
    [players],
  );

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return players
      .filter((p) => {
        if (p.approvalStatus === 'pending' || p.approvalStatus === 'rejected') {
          return false;
        }
        if (statusFilter === 'active' && !p.active) return false;
        if (positionFilter !== 'all' && p.preferredPosition !== positionFilter) {
          return false;
        }
        if (q) {
          const matchesName = p.name.toLowerCase().includes(q);
          const matchesPhone = qDigits.length > 0 && normalizePhone(p.phone).includes(qDigits);
          if (!matchesName && !matchesPhone) return false;
        }
        return true;
      })
      .sort((a, b) => b.finalRating - a.finalRating);
  }, [players, search, positionFilter, statusFilter]);

  function openCreateModal() {
    setIsCreating(true);
    setEditingPlayer(null);
    setAddMode('new');
    setSelectedExistingId(availableUsers[0]?.id || '');
    setExistingRole('player');
    setActionPassword('');
    setModalTab('geral');
    setConfirmDelete(false);
    setFormError(null);

    setName('');
    setPhone('');
    setRole('player');
    setActive(true);
    setAvatarUrl('');
    setAddress('');
    setDominantFoot('Destro');
    setPreferredPosition(sportCfg.defaultPosition);
    setPlayStyle(sportCfg.defaultPlayStyle);
    setEmergencyContact('');
    setHealthPlan('');
    setBloodType('Não informado');
    setHealthIssues('Nenhum');
    setContinuousMedication('Nenhum');
    setSelfSkills({ habilidade: 7, preparoFisico: 7, chute: 7, defesa: 7, ataque: 7 });
    setAdminSkills({ habilidade: 7, preparoFisico: 7, chute: 7, defesa: 7, ataque: 7 });
  }

  function openPlayerModal(player: PlayerProfile) {
    setIsCreating(false);
    setEditingPlayer(player);
    setModalTab('geral');
    setConfirmDelete(false);
    setFormError(null);

    setName(player.name);
    setPhone(formatPhoneBR(player.phone));
    setRole(player.role);
    setActive(player.active);
    setAvatarUrl(player.avatarUrl);
    setAddress(player.address);
    setDominantFoot(player.dominantFoot);
    setPreferredPosition(player.preferredPosition || sportCfg.defaultPosition);
    setPlayStyle(player.playStyle || sportCfg.defaultPlayStyle);
    setEmergencyContact(player.health.emergencyContact);
    setHealthPlan(player.health.healthPlan);
    setBloodType(player.health.bloodType);
    setHealthIssues(player.health.healthIssues);
    setContinuousMedication(player.health.continuousMedication);
    setSelfSkills({ ...player.selfSkills });
    setAdminSkills({ ...player.adminSkills });
  }

  function closeModal() {
    setIsCreating(false);
    setEditingPlayer(null);
    setConfirmDelete(false);
    setFormError(null);
  }

  const canEditSelected =
    isCreating ||
    (editingPlayer ? isAdmin || editingPlayer.id === currentUser.id : false);

  async function handleQuickToggleRole(player: PlayerProfile) {
    if (!isOwner || player.role === 'owner') return;
    setPageError(null);
    setRoleQuickBusyId(player.id);
    try {
      const nextRole: UserRole = player.role === 'admin' ? 'player' : 'admin';
      await onUpdatePlayer(player.id, { role: nextRole });
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Erro ao alterar administrador.');
    } finally {
      setRoleQuickBusyId(null);
    }
  }

  async function handleReject(playerId: string) {
    setPageError(null);
    setRejectBusyId(playerId);
    try {
      await onRejectPending(playerId);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Erro ao recusar inscrição.');
    } finally {
      setRejectBusyId(null);
    }
  }

  async function handleAvatarUpload(file: File | undefined) {
    if (!file) return;
    setFormError(null);
    try {
      const dataUrl = await compressImageFile(file, 480);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  }

  async function handleAddExistingSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedExistingId) {
      setFormError('Selecione um peladeiro cadastrado.');
      return;
    }
    if (actionPassword.trim().length < 4) {
      setFormError('Informe a senha da pelada (mínimo 4 caracteres).');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onAddExistingMember(
        selectedExistingId,
        isOwner ? existingRole : 'player',
        actionPassword.trim(),
      );
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao adicionar peladeiro.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!canEditSelected) return;
    setFormError(null);

    if (name.trim().length < 2) {
      setFormError('Informe o nome completo do peladeiro.');
      setModalTab('geral');
      return;
    }

    const normalizedPhone = normalizePhone(phone);
    if (!isValidPhone(normalizedPhone)) {
      setFormError('Informe um número de telefone válido com DDD (10 ou 11 dígitos).');
      setModalTab('geral');
      return;
    }

    if (isCreating && actionPassword.trim().length < 4) {
      setFormError('Informe a senha da pelada para cadastrar o atleta.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        phone: normalizedPhone,
        avatarUrl: avatarUrl.trim(),
        address: address.trim(),
        dominantFoot,
        preferredPosition,
        playStyle,
        health: {
          emergencyContact: emergencyContact.trim(),
          healthPlan: healthPlan.trim(),
          bloodType,
          healthIssues: healthIssues.trim() || 'Nenhum',
          continuousMedication: continuousMedication.trim() || 'Nenhum',
        },
        selfSkills,
      };

      if (isAdmin) {
        if (isOwner && (!editingPlayer || editingPlayer.role !== 'owner')) {
          payload.role = role;
        }
        payload.active = active;
        payload.adminSkills = adminSkills;
      }

      if (isCreating) {
        await onCreatePlayer(payload, actionPassword.trim());
      } else if (editingPlayer) {
        await onUpdatePlayer(editingPlayer.id, payload);
      }
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar ficha.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editingPlayer || !isAdmin) return;
    setSaving(true);
    setFormError(null);
    try {
      await onDeletePlayer(editingPlayer.id);
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao remover peladeiro.');
    } finally {
      setSaving(false);
    }
  }

  const passwordLabel = activeGroup.hasActionPassword
    ? 'Senha da pelada (para confirmar alteração) *'
    : 'Defina a senha da pelada (1º uso, mín. 4 dígitos) *';

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900">
            Elenco · {activeGroup.name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            {sportCfg.label} · Identificação por telefone e notas exclusivas desta pelada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentUser.id && (
            <button
              type="button"
              onClick={() => openPlayerModal(currentUser)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white active:bg-slate-50 text-sm font-semibold text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Minha Ficha
            </button>
          )}
          {isApprovedMember && (
            <button
              type="button"
              onClick={() => {
                setInviteSuccess(null);
                setShowInviteModal(true);
              }}
              className="min-h-[44px] px-4 rounded-xl border border-emerald-700 bg-emerald-50 active:bg-emerald-100 text-emerald-800 text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Convidar Peladeiro</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Peladeiro</span>
            </button>
          )}
        </div>
      </div>

      {/* Admins Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:px-5 flex items-start gap-2.5 text-xs text-slate-700">
        <Shield className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <p>
          <strong className="text-slate-900">
            Dono & Admins ({admins.length}):
          </strong>{' '}
          {admins
            .map((a) => `${a.name}${a.role === 'owner' ? ' (Dono)' : ''}`)
            .join(', ')}
          {isOwner && ' · Como dono, você pode eleger ou remover administradores.'}
        </p>
      </div>

      {pageError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {pageError}
        </div>
      )}

      {inviteSuccess && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm text-emerald-900">
          {inviteSuccess}
        </div>
      )}

      {/* Sent Invites status for regular members */}
      {!isAdmin && mySentPendingInvites.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 sm:p-4 space-y-2 text-xs text-amber-950">
          <p className="font-semibold">
            Convites que você enviou aguardando aprovação do dono/administrador ({mySentPendingInvites.length}):
          </p>
          <div className="flex flex-wrap gap-2">
            {mySentPendingInvites.map((inv) => (
              <span
                key={inv.id}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 font-medium"
              >
                {inv.name} · {inv.preferredPosition}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Pending Approvals Section (Owner / Admin) */}
      {isAdmin && pendingPlayers.length > 0 && (
        <section className="bg-amber-50 border border-amber-300 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-700 shrink-0" />
              <h2 className="text-sm sm:text-base font-display font-bold text-amber-950">
                Solicitações &amp; Convites Pendentes ({pendingPlayers.length})
              </h2>
            </div>
            <span className="text-[11px] text-amber-800 hidden sm:inline">
              Aprovar exige a senha da pelada
            </span>
          </div>

          <div className="space-y-2.5">
            {pendingPlayers.map((p) => (
              <div
                key={p.id}
                className="bg-white border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-slate-900">{p.name}</p>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                        p.isGuestInvite
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {p.isGuestInvite
                        ? `Convite de ${p.invitedByName || 'Peladeiro'}`
                        : 'Solicitação direta'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="w-3 h-3 text-slate-400" />
                      {formatPhoneBR(p.phone)}
                    </span>
                    <span>· {p.preferredPosition}</span>
                    <span>· {p.dominantFoot}</span>
                    {p.playStyle && <span>· {p.playStyle}</span>}
                    <span className="font-mono font-semibold text-emerald-700">
                      · Autoavaliação {avgSkill(p.selfSkills).toFixed(1)}
                    </span>
                  </p>
                  {p.inviteNote && (
                    <p className="text-xs text-slate-600 italic">
                      Obs. do convite: &ldquo;{p.inviteNote}&rdquo;
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openPlayerModal(p)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Ver ficha
                  </button>
                  <button
                    type="button"
                    disabled={rejectBusyId === p.id}
                    onClick={() => handleReject(p.id)}
                    className="min-h-[40px] px-3 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 cursor-pointer disabled:opacity-60"
                  >
                    Recusar
                  </button>
                  <button
                    type="button"
                    onClick={() => onApprovePending(p)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Aprovar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            placeholder="Buscar por nome ou telefone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-200 text-base sm:text-sm text-slate-900"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por posição"
            value={positionFilter}
            onChange={(e) => setPositionFilter(e.target.value)}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
          >
            <option value="all">Todas as posições</option>
            {sportCfg.positions.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>

          {isAdmin && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-lg cursor-pointer ${
                  statusFilter === 'active'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                Ativos
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-lg cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                Todos
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Player Grid */}
      {filteredPlayers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Nenhum peladeiro aprovado encontrado com esses filtros.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
          {filteredPlayers.map((player) => {
            const st = stats[player.id];
            return (
              <div
                key={player.id}
                className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                  player.active ? 'border-slate-200' : 'border-slate-200 opacity-65'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openPlayerModal(player)}
                  className="text-left w-full cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar
                        name={player.name}
                        src={player.avatarUrl}
                        size="lg"
                      />
                      <div className="min-w-0">
                        <p className="text-base font-display font-bold text-slate-900 truncate">
                          {player.name}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          <span
                            className={
                              player.role === 'owner' || player.role === 'admin'
                                ? 'text-emerald-700 font-semibold'
                                : ''
                            }
                          >
                            {player.role === 'owner'
                              ? 'Dono da Pelada'
                              : player.role === 'admin'
                                ? 'Admin Delegado'
                                : 'Peladeiro'}
                          </span>
                          {!player.active && (
                            <span className="text-red-700 font-medium"> · Inativo</span>
                          )}
                        </p>
                        <p className="text-xs font-medium text-slate-700 mt-0.5 truncate">
                          {player.preferredPosition} · {player.dominantFoot}
                        </p>
                        {player.playStyle && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {player.playStyle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-2xl font-display font-bold font-mono tabular-nums text-emerald-700">
                        {player.finalRating.toFixed(1)}
                      </p>
                      <p className="text-[11px] text-slate-500">Nota</p>
                    </div>
                  </div>
                </button>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums">
                  <div className="space-y-0.5">
                    <p>
                      {st?.goals || 0}G · {st?.assists || 0}A · {st?.saves || 0}D
                    </p>
                    {player.phone && (
                      <p className="text-[11px] text-slate-500">
                        {formatPhoneBR(player.phone)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 font-sans">
                    <span className="text-slate-500">
                      {player.health.bloodType}
                    </span>
                    {isOwner &&
                      player.id !== currentUser.id &&
                      player.role !== 'owner' &&
                      player.active && (
                        <button
                          type="button"
                          disabled={roleQuickBusyId === player.id}
                          onClick={() => handleQuickToggleRole(player)}
                          className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            player.role === 'admin'
                              ? 'border-amber-200 bg-amber-50 text-amber-800'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {roleQuickBusyId === player.id
                            ? '...'
                            : player.role === 'admin'
                              ? 'Remover Admin'
                              : 'Eleger Admin'}
                        </button>
                      )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Adicionar Peladeiro (Novo por Telefone ou Existente) */}
      {isCreating && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">
                  Adicionar Peladeiro ({sportCfg.shortLabel})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Exige a senha de alterações de {activeGroup.name}.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={closeModal}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 sm:px-5 pt-3 shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAddMode('new');
                    setFormError(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    addMode === 'new'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>Novo por Telefone</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddMode('existing');
                    setFormError(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    addMode === 'existing'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Já no sistema ({availableUsers.length})</span>
                </button>
              </div>
            </div>

            {addMode === 'existing' ? (
              <form
                onSubmit={handleAddExistingSubmit}
                className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4"
              >
                {availableUsers.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">
                    Todos os atletas do sistema já estão nesta pelada. Use a aba &ldquo;Novo por Telefone&rdquo;.
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Selecionar atleta
                      </label>
                      <select
                        value={selectedExistingId}
                        onChange={(e) => setSelectedExistingId(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                      >
                        {availableUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} · {formatPhoneBR(u.phone)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {isOwner && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Papel nesta pelada
                        </label>
                        <select
                          value={existingRole}
                          onChange={(e) => setExistingRole(e.target.value as UserRole)}
                          className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                        >
                          <option value="player">Peladeiro</option>
                          <option value="admin">Admin Delegado</option>
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {passwordLabel}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="password"
                          required
                          minLength={4}
                          placeholder="Digite a senha da pelada"
                          value={actionPassword}
                          onChange={(e) => setActionPassword(e.target.value)}
                          className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                        />
                      </div>
                    </div>
                  </>
                )}

                {formError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                    {formError}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  {availableUsers.length > 0 && (
                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {saving ? 'Adicionando...' : 'Adicionar'}
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <form
                onSubmit={handleSave}
                className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Telefone com DDD *
                    </label>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      placeholder="(11) 99999-8888"
                      value={phone}
                      onChange={(e) => setPhone(maskPhoneInput(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 font-mono text-base sm:text-sm text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nome completo *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="ex: Carlos Eduardo"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Posição ({sportCfg.shortLabel})
                    </label>
                    <select
                      value={preferredPosition}
                      onChange={(e) => setPreferredPosition(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white"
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
                      value={dominantFoot}
                      onChange={(e) =>
                        setDominantFoot(e.target.value as DominantFoot)
                      }
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white"
                    >
                      {FEET.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Característica / Estilo de jogo
                    </label>
                    <select
                      value={playStyle}
                      onChange={(e) => setPlayStyle(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white"
                    >
                      {sportCfg.playStyles.map((ps) => (
                        <option key={ps} value={ps}>
                          {ps}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isOwner && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Papel nesta pelada
                      </label>
                      <select
                        value={role}
                        onChange={(e) => setRole(e.target.value as UserRole)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white"
                      >
                        <option value="player">Peladeiro</option>
                        <option value="admin">Admin Delegado</option>
                      </select>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {passwordLabel}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="password"
                      required
                      minLength={4}
                      placeholder="Digite a senha da pelada"
                      value={actionPassword}
                      onChange={(e) => setActionPassword(e.target.value)}
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                    />
                  </div>
                </div>

                {formError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                    {formError}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Salvando...' : 'Cadastrar na Pelada'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Ficha do Peladeiro Existente */}
      {!isCreating && editingPlayer && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <PlayerAvatar
                  name={name || 'Peladeiro'}
                  src={avatarUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <h2 className="text-lg font-display font-bold text-slate-900 truncate">
                    {editingPlayer.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {canEditSelected
                      ? 'Edição liberada (próprio perfil ou admin)'
                      : 'Visualização da ficha'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar ficha"
                onClick={closeModal}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="px-4 sm:px-5 pt-2 border-b border-slate-200 flex items-center gap-1 shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => setModalTab('geral')}
                className={`min-h-[42px] px-3 text-xs sm:text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === 'geral'
                    ? 'border-emerald-700 text-emerald-700'
                    : 'border-transparent text-slate-600'
                }`}
              >
                <User className="w-4 h-4" />
                <span>Geral ({sportCfg.shortLabel})</span>
              </button>
              <button
                type="button"
                onClick={() => setModalTab('saude')}
                className={`min-h-[42px] px-3 text-xs sm:text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === 'saude'
                    ? 'border-emerald-700 text-emerald-700'
                    : 'border-transparent text-slate-600'
                }`}
              >
                <HeartPulse className="w-4 h-4" />
                <span>Saúde</span>
              </button>
              <button
                type="button"
                onClick={() => setModalTab('habilidades')}
                className={`min-h-[42px] px-3 text-xs sm:text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  modalTab === 'habilidades'
                    ? 'border-emerald-700 text-emerald-700'
                    : 'border-transparent text-slate-600'
                }`}
              >
                <Sliders className="w-4 h-4" />
                <span>Notas</span>
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {modalTab === 'geral' && (
                <div className="space-y-3.5">
                  {canEditSelected && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pb-3 border-b border-slate-100">
                      <label className="min-h-[44px] px-3.5 rounded-xl border border-dashed border-slate-300 inline-flex items-center justify-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
                        <Upload className="w-4 h-4 text-emerald-700" />
                        <span>Enviar foto</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                        />
                      </label>
                      <input
                        type="url"
                        placeholder="Ou URL da foto (https://...)"
                        value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                        onChange={(e) => setAvatarUrl(e.target.value)}
                        className="flex-1 h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-xs text-slate-900"
                      />
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => setAvatarUrl('')}
                          className="text-xs text-red-600 font-medium px-2 min-h-[36px] cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nome completo
                      </label>
                      <input
                        type="text"
                        disabled={!canEditSelected}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Telefone (identificador)
                      </label>
                      <input
                        type="tel"
                        inputMode="tel"
                        disabled={!canEditSelected}
                        value={phone}
                        onChange={(e) => setPhone(maskPhoneInput(e.target.value))}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 font-mono text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  {canEditSelected && isAdmin && editingPlayer.role !== 'owner' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {isOwner && editingPlayer.approvalStatus === 'approved' && (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Papel nesta pelada
                          </label>
                          <select
                            value={role}
                            onChange={(e) => setRole(e.target.value as UserRole)}
                            className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white"
                          >
                            <option value="player">Peladeiro</option>
                            <option value="admin">Admin Delegado</option>
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Situação nesta pelada
                        </label>
                        <select
                          value={active ? 'active' : 'inactive'}
                          onChange={(e) => setActive(e.target.value === 'active')}
                          className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white"
                        >
                          <option value="active">Ativo</option>
                          <option value="inactive">Desativado</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Posição ({sportCfg.shortLabel})
                      </label>
                      <select
                        disabled={!canEditSelected}
                        value={preferredPosition}
                        onChange={(e) => setPreferredPosition(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white disabled:bg-slate-50"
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
                        disabled={!canEditSelected}
                        value={dominantFoot}
                        onChange={(e) =>
                          setDominantFoot(e.target.value as DominantFoot)
                        }
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white disabled:bg-slate-50"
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
                      Estilo / Característica em jogo
                    </label>
                    <select
                      disabled={!canEditSelected}
                      value={playStyle}
                      onChange={(e) => setPlayStyle(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white disabled:bg-slate-50"
                    >
                      {sportCfg.playStyles.map((ps) => (
                        <option key={ps} value={ps}>
                          {ps}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Endereço
                    </label>
                    <input
                      type="text"
                      disabled={!canEditSelected}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Rua, bairro, cidade"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                </div>
              )}

              {modalTab === 'saude' && (
                <div className="space-y-3.5">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-start gap-2 text-xs text-slate-700">
                    <Activity className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <p>Dados de emergência para consulta rápida dos organizadores.</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Contato de emergência
                      </label>
                      <input
                        type="text"
                        disabled={!canEditSelected}
                        value={emergencyContact}
                        onChange={(e) => setEmergencyContact(e.target.value)}
                        placeholder="ex: Maria · (11) 99999-0000"
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Tipo sanguíneo
                      </label>
                      <select
                        disabled={!canEditSelected}
                        value={bloodType}
                        onChange={(e) => setBloodType(e.target.value as BloodType)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 bg-white disabled:bg-slate-50"
                      >
                        {BLOOD_TYPES.map((bt) => (
                          <option key={bt} value={bt}>
                            {bt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Plano de Saúde
                    </label>
                    <input
                      type="text"
                      disabled={!canEditSelected}
                      value={healthPlan}
                      onChange={(e) => setHealthPlan(e.target.value)}
                      placeholder="ex: Unimed ou SUS"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Problemas de saúde / alergias
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEditSelected}
                      value={healthIssues}
                      onChange={(e) => setHealthIssues(e.target.value)}
                      className="w-full p-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Medicação contínua
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEditSelected}
                      value={continuousMedication}
                      onChange={(e) => setContinuousMedication(e.target.value)}
                      className="w-full p-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 disabled:bg-slate-50"
                    />
                  </div>
                </div>
              )}

              {modalTab === 'habilidades' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Nota Final em {activeGroup.name}
                      </p>
                      <p className="text-3xl font-display font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                        {avgSkill(adminSkills).toFixed(1)}{' '}
                        <span className="text-sm font-sans font-normal text-slate-500">
                          / 10
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Autoavaliação</p>
                      <p className="text-lg font-display font-bold font-mono tabular-nums text-slate-800">
                        {avgSkill(selfSkills).toFixed(1)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="text-sm font-bold text-slate-900">
                      Autoavaliação ({sportCfg.shortLabel})
                    </h3>
                    {skillFields.map(({ key, label }) => (
                      <div key={`self-${key}`} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700">{label}</span>
                          <span className="font-mono font-bold text-slate-900">
                            {selfSkills[key]}/10
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          step={1}
                          disabled={!canEditSelected}
                          value={selfSkills[key]}
                          onChange={(e) =>
                            setSelfSkills((prev) => ({
                              ...prev,
                              [key]: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-slate-800"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Shield className="w-4 h-4 text-emerald-700" />
                        <h3 className="text-sm font-bold text-slate-900">
                          Nota Oficial do Admin ({activeGroup.name})
                        </h3>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setAdminSkills({ ...selfSkills })}
                          className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                          Copiar autoavaliação
                        </button>
                      )}
                    </div>

                    {skillFields.map(({ key, label }) => (
                      <div key={`admin-${key}`} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700">{label}</span>
                          <span className="font-mono font-bold text-emerald-700">
                            {adminSkills[key]}/10
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1}
                          max={10}
                          step={1}
                          disabled={!isAdmin}
                          value={adminSkills[key]}
                          onChange={(e) =>
                            setAdminSkills((prev) => ({
                              ...prev,
                              [key]: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-emerald-700"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                  {formError}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {isAdmin &&
                    editingPlayer.role !== 'owner' &&
                    editingPlayer.id !== currentUser.id && (
                      confirmDelete ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleDelete}
                            disabled={saving}
                            className="min-h-[40px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirmar remoção
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs text-slate-700 cursor-pointer"
                          >
                            Voltar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-red-700 active:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Remover desta pelada</span>
                        </button>
                      )
                    )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                  >
                    {canEditSelected ? 'Cancelar' : 'Fechar'}
                  </button>
                  {canEditSelected && (
                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {saving ? 'Salvando...' : 'Salvar'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Convidar Peladeiro (Mesmo Formato da Ficha de Inscrição) */}
      {showInviteModal && isApprovedMember && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">
                  Convidar Peladeiro · {activeGroup.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Preencha a ficha completa do convidado. O dono ou administrador aprovará a ida dele.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar convite"
                onClick={() => {
                  setShowInviteModal(false);
                  onConsumeInitialInvite?.();
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              <PlayerRegistrationForm
                mode="invite"
                sportType={activeGroup.sportType}
                submitLabel="Enviar Convite para Aprovação"
                submittingLabel="Enviando convite..."
                onCancel={() => {
                  setShowInviteModal(false);
                  onConsumeInitialInvite?.();
                }}
                onSubmit={async (payload) => {
                  await onInviteGuest(payload);
                  setShowInviteModal(false);
                  onConsumeInitialInvite?.();
                  setInviteSuccess(
                    `Convite de ${payload.name} enviado! Aguardando aprovação do dono ou administrador da pelada.`,
                  );
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
