import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Award,
  Ban,
  Calendar,
  Check,
  Clock,
  GripVertical,
  Info,
  MapPin,
  Plus,
  Radio,
  RotateCcw,
  Shuffle,
  Trash2,
  Users,
  Vote,
  X,
} from 'lucide-react';
import type {
  PeladaGroup,
  PeladaSession,
  PlayerProfile,
  TeamRoster,
} from '../types';
import { formatDateBR } from '../utils/api';
import {
  formatDeadlineCountdown,
  formatTimeFromMs,
  getAttendanceDeadlineMs,
} from '../utils/peladaTime';
import { getSportConfig } from '../utils/sportConfig';
import { PlayerAvatar } from './PlayerAvatar';

interface PeladasViewProps {
  activeGroup: PeladaGroup;
  currentUser: PlayerProfile;
  players: PlayerProfile[];
  peladas: PeladaSession[];
  selectedPeladaId: string | null;
  onSelectPelada: (id: string) => void;
  onCreatePelada: (payload: {
    title: string;
    date: string;
    time: string;
    scheduledAt?: string;
    location: string;
    teamCount: number;
    playersPerTeam: number;
    presentPlayerIds: string[];
  }) => Promise<PeladaSession>;
  onDeletePelada: (id: string) => Promise<void>;
  onCancelPelada: (id: string, reason?: string) => Promise<void>;
  onReactivatePelada: (id: string) => Promise<void>;
  onToggleAttendance: (peladaId: string, playerId?: string) => Promise<void>;
  onDrawTeams: (
    peladaId: string,
    teamCount: number,
    playersPerTeam: number,
  ) => Promise<void>;
  onUpdateTeams: (peladaId: string, teams: TeamRoster[]) => Promise<void>;
  onCastVote: (peladaId: string, targetPlayerId: string) => Promise<void>;
  onOpenLive: (peladaId: string) => void;
}

const TEAM_HEADER_STYLES: Record<TeamRoster['color'], string> = {
  emerald: 'bg-emerald-700 text-white',
  amber: 'bg-amber-600 text-white',
  slate: 'bg-slate-800 text-white',
  rose: 'bg-rose-700 text-white',
};

export function PeladasView({
  activeGroup,
  currentUser,
  players,
  peladas,
  selectedPeladaId,
  onSelectPelada,
  onCreatePelada,
  onDeletePelada,
  onCancelPelada,
  onReactivatePelada,
  onToggleAttendance,
  onDrawTeams,
  onUpdateTeams,
  onCastVote,
  onOpenLive,
}: PeladasViewProps) {
  const isAdmin =
    (currentUser.role === 'owner' || currentUser.role === 'admin') &&
    currentUser.approvalStatus === 'approved';
  const sportCfg = getSportConfig(activeGroup.sportType);

  const activePlayers = useMemo(
    () => players.filter((p) => p.active && p.approvalStatus === 'approved'),
    [players],
  );
  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players],
  );

  const selectedPelada =
    peladas.find((p) => p.id === selectedPeladaId) || peladas[0] || null;

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draggedPlayer, setDraggedPlayer] = useState<{
    playerId: string;
    fromTeamId: string;
  } | null>(null);
  const [dragOverTeamId, setDragOverTeamId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [title, setTitle] = useState(activeGroup.name);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState(activeGroup.time || '20:30');
  const [location, setLocation] = useState(activeGroup.location);
  const [teamCount, setTeamCount] = useState(activeGroup.teamCount || 2);
  const [playersPerTeam, setPlayersPerTeam] = useState(
    activeGroup.playersPerTeam || sportCfg.defaultPlayersPerTeam,
  );

  const [drawTeamCountInput, setDrawTeamCountInput] = useState(
    String(selectedPelada?.teamCount || 2),
  );
  const [drawPlayersPerTeamInput, setDrawPlayersPerTeamInput] = useState(
    String(selectedPelada?.playersPerTeam || sportCfg.defaultPlayersPerTeam),
  );

  useEffect(() => {
    setTitle(activeGroup.name);
    setTime(activeGroup.time || '20:30');
    setLocation(activeGroup.location);
    setTeamCount(activeGroup.teamCount || 2);
    setPlayersPerTeam(activeGroup.playersPerTeam || sportCfg.defaultPlayersPerTeam);
  }, [activeGroup.id, activeGroup.name, activeGroup.time, activeGroup.location, activeGroup.teamCount, activeGroup.playersPerTeam, sportCfg.defaultPlayersPerTeam]);

  useEffect(() => {
    if (!selectedPelada) return;
    setDrawTeamCountInput(String(selectedPelada.teamCount || 2));
    setDrawPlayersPerTeamInput(
      String(selectedPelada.playersPerTeam || sportCfg.defaultPlayersPerTeam),
    );
  }, [selectedPelada?.id, selectedPelada?.teamCount, selectedPelada?.playersPerTeam, sportCfg.defaultPlayersPerTeam]);

  const deadlineMs = selectedPelada
    ? getAttendanceDeadlineMs(selectedPelada)
    : 0;
  const deadlinePassed = selectedPelada ? Date.now() > deadlineMs : false;
  const canSelfToggle =
    Boolean(selectedPelada) &&
    selectedPelada?.status === 'scheduled' &&
    (!deadlinePassed || isAdmin);

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setBusyAction('create');
    try {
      const localDate = new Date(`${date}T${time}:00`);
      const scheduledAt = Number.isFinite(localDate.getTime())
        ? localDate.toISOString()
        : undefined;
      const created = await onCreatePelada({
        title: title.trim() || activeGroup.name,
        date,
        time,
        scheduledAt,
        location: location.trim() || activeGroup.location,
        teamCount,
        playersPerTeam,
        presentPlayerIds: [],
      });
      onSelectPelada(created.id);
      setShowCreateModal(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao criar pelada.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedPelada || !isAdmin) return;
    setActionError(null);
    setBusyAction('cancel');
    try {
      await onCancelPelada(selectedPelada.id, cancelReason.trim() || undefined);
      setCancelReason('');
      setShowCancelModal(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao cancelar pelada.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAttendanceToggle(peladaId: string, playerId?: string) {
    setActionError(null);
    try {
      await onToggleAttendance(peladaId, playerId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao atualizar presença.');
    }
  }

  async function movePlayerToTeam(
    playerId: string,
    fromTeamId: string,
    toTeamId: string,
  ) {
    if (!selectedPelada || !isAdmin || fromTeamId === toTeamId) return;
    setActionError(null);
    const updatedTeams = selectedPelada.teams.map((team) => {
      if (team.id === fromTeamId) {
        return {
          ...team,
          playerIds: team.playerIds.filter((pid) => pid !== playerId),
        };
      }
      if (team.id === toTeamId) {
        return {
          ...team,
          playerIds: [...team.playerIds, playerId],
        };
      }
      return team;
    });
    setBusyAction('move');
    try {
      await onUpdateTeams(selectedPelada.id, updatedTeams);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao mover atleta.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDraw(count: number, perTeam: number) {
    if (!selectedPelada || !isAdmin) return;
    setActionError(null);
    setBusyAction('draw');
    try {
      await onDrawTeams(selectedPelada.id, count, perTeam);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao sortear times.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVote(targetId: string) {
    if (!selectedPelada) return;
    setActionError(null);
    setBusyAction(`vote-${targetId}`);
    try {
      await onCastVote(selectedPelada.id, targetId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao registrar voto.');
    } finally {
      setBusyAction(null);
    }
  }

  const voteStats = useMemo(() => {
    if (!selectedPelada) {
      return {
        counts: new Map<string, number>(),
        topIds: new Set<string>(),
        myVote: null as string | null,
      };
    }
    const counts = new Map<string, number>();
    let myVote: string | null = null;
    for (const v of selectedPelada.votes) {
      counts.set(v.targetPlayerId, (counts.get(v.targetPlayerId) || 0) + 1);
      if (v.voterId === currentUser.id) {
        myVote = v.targetPlayerId;
      }
    }
    let max = 0;
    for (const c of counts.values()) {
      if (c > max) max = c;
    }
    const topIds = new Set<string>();
    if (max > 0) {
      for (const [pid, c] of counts.entries()) {
        if (c === max) topIds.add(pid);
      }
    }
    return { counts, topIds, myVote };
  }, [selectedPelada, currentUser.id]);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900">
            Peladas, Times & Votação
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Confirme presença até 1h antes do jogo, sorteie os times e vote no craque.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Agendar Jogo</span>
          </button>
        )}
      </div>

      {/* Pelada Selector Strip */}
      {peladas.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {peladas.map((pel) => {
            const selected = selectedPelada?.id === pel.id;
            const statusLabel =
              pel.status === 'live'
                ? 'Ao vivo'
                : pel.status === 'completed'
                  ? 'Concluída'
                  : pel.status === 'cancelled'
                    ? 'Cancelada'
                    : 'Agendada';
            return (
              <button
                key={pel.id}
                type="button"
                onClick={() => onSelectPelada(pel.id)}
                className={`min-h-[46px] px-3.5 py-2 rounded-xl border text-left shrink-0 cursor-pointer ${
                  selected
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : pel.status === 'cancelled'
                      ? 'bg-red-50 border-red-200 text-slate-700'
                      : 'bg-white border-slate-200 text-slate-800'
                }`}
              >
                <p className="text-xs font-semibold whitespace-nowrap">
                  {pel.title}
                </p>
                <p
                  className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                    selected
                      ? 'text-slate-300'
                      : pel.status === 'cancelled'
                        ? 'text-red-700'
                        : 'text-slate-500'
                  }`}
                >
                  {formatDateBR(pel.date)} · {pel.time} · {statusLabel}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError}
        </div>
      )}

      {!selectedPelada ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Nenhuma pelada cadastrada ainda.
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-6">
          {/* Selected Pelada Summary Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                <span
                  className={
                    selectedPelada.status === 'cancelled'
                      ? 'text-red-700'
                      : 'text-emerald-700'
                  }
                >
                  {selectedPelada.status === 'live'
                    ? 'Partida Ao Vivo'
                    : selectedPelada.status === 'completed'
                      ? 'Concluída · Votação Liberada'
                      : selectedPelada.status === 'cancelled'
                        ? 'Pelada Cancelada'
                        : 'Pelada Agendada'}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {formatDateBR(selectedPelada.date)} às {selectedPelada.time}
                </span>
              </div>
              <h2 className="text-lg sm:text-2xl font-display font-bold text-slate-900 mt-1">
                {selectedPelada.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-slate-400" />
                  {selectedPelada.location}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Users className="w-4 h-4 text-slate-400" />
                  {selectedPelada.presentPlayerIds.length} confirmados ·{' '}
                  {selectedPelada.teamCount}×
                  {selectedPelada.playersPerTeam || sportCfg.defaultPlayersPerTeam}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedPelada.status === 'scheduled' && (
                <button
                  type="button"
                  disabled={!canSelfToggle}
                  onClick={() => handleAttendanceToggle(selectedPelada.id)}
                  className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold border inline-flex items-center gap-1.5 ${
                    !canSelfToggle
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : selectedPelada.presentPlayerIds.includes(currentUser.id)
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 cursor-pointer'
                        : 'bg-white border-slate-300 text-slate-800 active:bg-slate-50 cursor-pointer'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {!canSelfToggle
                      ? 'Prazo encerrado'
                      : selectedPelada.presentPlayerIds.includes(currentUser.id)
                        ? 'Vou jogar'
                        : 'Confirmar presença'}
                  </span>
                </button>
              )}

              {selectedPelada.status !== 'cancelled' && (
                <button
                  type="button"
                  onClick={() => onOpenLive(selectedPelada.id)}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900 active:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Radio className="w-4 h-4 text-emerald-400" />
                  <span>Ao Vivo</span>
                </button>
              )}

              {isAdmin &&
                (selectedPelada.status === 'scheduled' ||
                  selectedPelada.status === 'live') && (
                  <button
                    type="button"
                    onClick={() => setShowCancelModal(true)}
                    className="min-h-[44px] px-3.5 rounded-xl border border-red-200 bg-red-50 active:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Cancelar</span>
                  </button>
                )}

              {isAdmin && selectedPelada.status === 'cancelled' && (
                <button
                  type="button"
                  onClick={() => onReactivatePelada(selectedPelada.id)}
                  className="min-h-[44px] px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Reativar</span>
                </button>
              )}

              {isAdmin && (
                confirmDeleteId === selectedPelada.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeletePelada(selectedPelada.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Excluir
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-xs text-slate-700 cursor-pointer"
                    >
                      Voltar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label="Excluir pelada"
                    onClick={() => setConfirmDeleteId(selectedPelada.id)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-500 active:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )
              )}
            </div>
          </div>

          {selectedPelada.status === 'cancelled' && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
              <Ban className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-display font-bold text-red-900">
                  Pelada cancelada pela administração
                </h3>
                <p className="text-xs text-red-800 mt-1">
                  Motivo: {selectedPelada.cancellationReason || 'Cancelada pela administração'}
                </p>
              </div>
            </div>
          )}

          {/* Lista de Presença */}
          {selectedPelada.status !== 'completed' &&
            selectedPelada.status !== 'cancelled' && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <h3 className="text-base font-display font-bold text-slate-900">
                      Lista de Presença ({selectedPelada.presentPlayerIds.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {isAdmin
                        ? 'Atletas confirmam até 1h antes; admins podem ajustar a qualquer momento.'
                        : 'Confirme até 1h antes do início para entrar no sorteio.'}
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 shrink-0">
                    <Clock className="w-4 h-4 text-emerald-700" />
                    <span className="font-mono tabular-nums">
                      {deadlinePassed
                        ? 'Prazo encerrado (1h antes)'
                        : `Até ${formatTimeFromMs(deadlineMs)} · ${formatDeadlineCountdown(deadlineMs)}`}
                    </span>
                  </div>
                </div>

                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                    deadlinePassed
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <p>
                    {deadlinePassed
                      ? 'O prazo encerrou 1 hora antes do jogo. Lista fechada para o sorteio dos times.'
                      : `Confirme presença até 1h antes do jogo (${formatTimeFromMs(deadlineMs)} de ${formatDateBR(selectedPelada.date)}) para o sorteio dos times.`}
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {activePlayers.map((player) => {
                    const present = selectedPelada.presentPlayerIds.includes(player.id);
                    const canToggle =
                      isAdmin || (player.id === currentUser.id && !deadlinePassed);
                    return (
                      <button
                        key={player.id}
                        type="button"
                        disabled={!canToggle}
                        onClick={() => handleAttendanceToggle(selectedPelada.id, player.id)}
                        className={`min-h-[48px] px-2.5 py-2 rounded-xl border text-left flex items-center gap-2 ${
                          present
                            ? 'bg-emerald-50 border-emerald-600 text-slate-900'
                            : 'bg-white border-slate-200 text-slate-500 opacity-75'
                        } ${canToggle ? 'cursor-pointer' : 'cursor-default'}`}
                      >
                        <PlayerAvatar name={player.name} src={player.avatarUrl} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">
                            {player.name.split(' ')[0]}
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                            {player.preferredPosition === 'Goleiro'
                              ? 'GOL'
                              : player.preferredPosition.split(' ')[0]}{' '}
                            · {player.finalRating.toFixed(1)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

          {/* Times Formados */}
          {selectedPelada.status !== 'cancelled' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h3 className="text-base sm:text-lg font-display font-bold text-slate-900">
                    Times Equilibrados
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Configuração:{' '}
                    <span className="font-mono tabular-nums font-medium text-slate-700">
                      {selectedPelada.teamCount} times ×{' '}
                      {selectedPelada.playersPerTeam || sportCfg.defaultPlayersPerTeam} atletas
                    </span>{' '}
                    ({selectedPelada.presentPlayerIds.length} confirmados).
                  </p>
                </div>

                {isAdmin && selectedPelada.status !== 'completed' && (
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <label
                        htmlFor="draw-team-count"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Qtd. times
                      </label>
                      <input
                        id="draw-team-count"
                        type="number"
                        inputMode="numeric"
                        min={2}
                        max={6}
                        aria-label="Quantidade de times"
                        value={drawTeamCountInput}
                        onChange={(e) =>
                          setDrawTeamCountInput(e.target.value.replace(/\D/g, '').slice(0, 2))
                        }
                        onBlur={() => {
                          const parsed = Number(drawTeamCountInput);
                          const clamped = Number.isFinite(parsed) && parsed > 0
                            ? Math.max(2, Math.min(6, Math.round(parsed)))
                            : selectedPelada.teamCount || 2;
                          setDrawTeamCountInput(String(clamped));
                        }}
                        className="h-11 w-20 px-3 rounded-xl border border-slate-300 bg-white text-center font-mono tabular-nums text-base sm:text-sm font-semibold text-slate-800"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="draw-players-per-team"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Atletas / time
                      </label>
                      <input
                        id="draw-players-per-team"
                        type="number"
                        inputMode="numeric"
                        min={3}
                        max={11}
                        aria-label="Atletas por time"
                        value={drawPlayersPerTeamInput}
                        onChange={(e) =>
                          setDrawPlayersPerTeamInput(e.target.value.replace(/\D/g, '').slice(0, 2))
                        }
                        onBlur={() => {
                          const parsed = Number(drawPlayersPerTeamInput);
                          const clamped = Number.isFinite(parsed) && parsed > 0
                            ? Math.max(3, Math.min(11, Math.round(parsed)))
                            : selectedPelada.playersPerTeam || sportCfg.defaultPlayersPerTeam;
                          setDrawPlayersPerTeamInput(String(clamped));
                        }}
                        className="h-11 w-20 px-3 rounded-xl border border-slate-300 bg-white text-center font-mono tabular-nums text-base sm:text-sm font-semibold text-slate-800"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const parsedTeams = Number(drawTeamCountInput);
                        const parsedPlayers = Number(drawPlayersPerTeamInput);
                        const clampedTeams =
                          Number.isFinite(parsedTeams) && parsedTeams > 0
                            ? Math.max(2, Math.min(6, Math.round(parsedTeams)))
                            : selectedPelada.teamCount || 2;
                        const clampedPlayers =
                          Number.isFinite(parsedPlayers) && parsedPlayers > 0
                            ? Math.max(3, Math.min(11, Math.round(parsedPlayers)))
                            : selectedPelada.playersPerTeam || sportCfg.defaultPlayersPerTeam;
                        setDrawTeamCountInput(String(clampedTeams));
                        setDrawPlayersPerTeamInput(String(clampedPlayers));
                        handleDraw(clampedTeams, clampedPlayers);
                      }}
                      disabled={busyAction === 'draw'}
                      className="min-h-[44px] px-4 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Shuffle className="w-4 h-4" />
                      <span>
                        {busyAction === 'draw' ? 'Sorteando...' : 'Sortear Times'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {selectedPelada.adjustmentNote && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <p>{selectedPelada.adjustmentNote}</p>
                </div>
              )}

              <div
                className={`grid grid-cols-1 gap-3 sm:gap-4 ${
                  selectedPelada.teams.length === 2
                    ? 'md:grid-cols-2'
                    : selectedPelada.teams.length === 3
                      ? 'md:grid-cols-3'
                      : selectedPelada.teams.length === 4
                        ? 'md:grid-cols-2 xl:grid-cols-4'
                        : 'md:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {selectedPelada.teams.map((team) => {
                  const members = team.playerIds
                    .map((id) => playerMap.get(id))
                    .filter((p): p is PlayerProfile => Boolean(p));
                  const avg =
                    members.length > 0
                      ? members.reduce((s, m) => s + m.finalRating, 0) / members.length
                      : 0;

                  return (
                    <div
                      key={team.id}
                      onDragOver={(e) => {
                        if (!isAdmin) return;
                        e.preventDefault();
                        setDragOverTeamId(team.id);
                      }}
                      onDragLeave={() => setDragOverTeamId(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverTeamId(null);
                        if (draggedPlayer && isAdmin) {
                          movePlayerToTeam(
                            draggedPlayer.playerId,
                            draggedPlayer.fromTeamId,
                            team.id,
                          );
                          setDraggedPlayer(null);
                        }
                      }}
                      className={`rounded-xl border overflow-hidden ${
                        dragOverTeamId === team.id
                          ? 'border-emerald-600 bg-emerald-50/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div
                        className={`px-4 py-2.5 flex items-center justify-between ${TEAM_HEADER_STYLES[team.color]}`}
                      >
                        <span className="font-display font-bold text-sm sm:text-base">
                          {team.name}
                        </span>
                        <span className="text-xs font-mono tabular-nums opacity-95">
                          {members.length} atl · {avg.toFixed(1)}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {members.length === 0 ? (
                          <p className="p-4 text-xs text-slate-400 text-center">
                            Aguardando confirmação / sorteio
                          </p>
                        ) : (
                          members.map((member) => (
                            <div
                              key={member.id}
                              draggable={isAdmin && selectedPelada.status !== 'completed'}
                              onDragStart={() =>
                                setDraggedPlayer({
                                  playerId: member.id,
                                  fromTeamId: team.id,
                                })
                              }
                              onDragEnd={() => {
                                setDraggedPlayer(null);
                                setDragOverTeamId(null);
                              }}
                              className="p-2.5 sm:p-3 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isAdmin && selectedPelada.status !== 'completed' && (
                                  <GripVertical className="w-4 h-4 text-slate-300 shrink-0 hidden sm:block cursor-grab" />
                                )}
                                <PlayerAvatar
                                  name={member.name}
                                  src={member.avatarUrl}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-900 truncate">
                                    {member.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {member.preferredPosition} ·{' '}
                                    <span className="font-mono tabular-nums font-medium text-slate-700">
                                      {member.finalRating.toFixed(1)}
                                    </span>
                                  </p>
                                </div>
                              </div>

                              {isAdmin && selectedPelada.status !== 'completed' && (
                                <div className="flex items-center gap-1 shrink-0">
                                  {selectedPelada.teams
                                    .filter((other) => other.id !== team.id)
                                    .map((other) => (
                                      <button
                                        key={other.id}
                                        type="button"
                                        title={`Mover para ${other.name}`}
                                        onClick={() =>
                                          movePlayerToTeam(member.id, team.id, other.id)
                                        }
                                        className="min-w-[34px] min-h-[36px] px-2 rounded-lg border border-slate-200 active:border-emerald-600 text-[11px] font-mono font-semibold text-slate-600 cursor-pointer"
                                      >
                                        →{other.name.replace('Time ', '')}
                                      </button>
                                    ))}
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Votação Pós-Jogo */}
          {selectedPelada.status !== 'cancelled' && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="flex items-start gap-2.5">
                  <Vote className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-base sm:text-lg font-display font-bold text-slate-900">
                      Votação · Craque da Pelada
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedPelada.status === 'completed'
                        ? '1 voto por peladeiro presente (proibido votar em si mesmo).'
                        : 'Liberada após o admin encerrar o jogo no Ao Vivo.'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-700 shrink-0">
                  {selectedPelada.votes.length} / {selectedPelada.presentPlayerIds.length} votos
                </span>
              </div>

              {selectedPelada.status !== 'completed' ? (
                <div className="py-5 text-center text-sm text-slate-500">
                  Partida não concluída. Acompanhe pelo{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLive(selectedPelada.id)}
                    className="text-emerald-700 font-semibold underline cursor-pointer"
                  >
                    Painel Ao Vivo
                  </button>
                  .
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {selectedPelada.presentPlayerIds
                    .map((id) => playerMap.get(id))
                    .filter((p): p is PlayerProfile => Boolean(p))
                    .sort(
                      (a, b) =>
                        (voteStats.counts.get(b.id) || 0) -
                        (voteStats.counts.get(a.id) || 0),
                    )
                    .map((candidate) => {
                      const count = voteStats.counts.get(candidate.id) || 0;
                      const isSelf = candidate.id === currentUser.id;
                      const isMyChoice = voteStats.myVote === candidate.id;
                      const isLeader = voteStats.topIds.has(candidate.id);
                      const presentVoter = selectedPelada.presentPlayerIds.includes(
                        currentUser.id,
                      );
                      const totalVotes = Math.max(1, selectedPelada.votes.length);
                      const pct = Math.round((count / totalVotes) * 100);

                      return (
                        <div
                          key={candidate.id}
                          className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${
                            isMyChoice
                              ? 'border-emerald-700 bg-emerald-50/40'
                              : isLeader
                                ? 'border-amber-400 bg-amber-50/30'
                                : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <PlayerAvatar
                              name={candidate.name}
                              src={candidate.avatarUrl}
                              size="md"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
                                <span>{candidate.name}</span>
                                {isLeader && (
                                  <Award className="w-4 h-4 text-amber-600 shrink-0" />
                                )}
                              </p>
                              <p className="text-xs text-slate-500">
                                {candidate.preferredPosition} ·{' '}
                                <span className="font-mono tabular-nums">
                                  {count} {count === 1 ? 'voto' : 'votos'} ({pct}%)
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                isLeader ? 'bg-amber-500' : 'bg-emerald-600'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          {isSelf ? (
                            <p className="text-xs text-slate-500 italic py-1">
                              Você não pode votar em si mesmo
                            </p>
                          ) : !presentVoter ? (
                            <p className="text-xs text-slate-500 py-1">
                              Apenas atletas presentes votam
                            </p>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction === `vote-${candidate.id}`}
                              onClick={() => handleVote(candidate.id)}
                              className={`min-h-[42px] w-full rounded-xl text-xs font-semibold cursor-pointer ${
                                isMyChoice
                                  ? 'bg-emerald-700 text-white'
                                  : 'border border-slate-300 bg-white text-slate-800'
                              }`}
                            >
                              {isMyChoice
                                ? 'Seu voto (Craque)'
                                : 'Votar em ' + candidate.name.split(' ')[0]}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: Agendar Nova Pelada */}
      {showCreateModal && isAdmin && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-lg font-display font-bold text-slate-900">
                Agendar Nova Pelada
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowCreateModal(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Título da pelada
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Data
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horário
                  </label>
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {sportCfg.venueLabel} / Local
                </label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantidade de times
                  </label>
                  <select
                    value={teamCount}
                    onChange={(e) => setTeamCount(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900 cursor-pointer"
                  >
                    {[2, 3, 4, 5, 6].map((cnt) => (
                      <option key={cnt} value={cnt}>
                        {cnt} Times
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Atletas por time
                  </label>
                  <select
                    value={playersPerTeam}
                    onChange={(e) => setPlayersPerTeam(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900 cursor-pointer"
                  >
                    {[3, 4, 5, 6, 7, 8, 9, 10, 11].map((num) => (
                      <option key={num} value={num}>
                        {num} atletas
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="text-xs text-slate-600">
                Capacidade prevista:{' '}
                <strong className="font-mono">{teamCount * playersPerTeam}</strong>{' '}
                atletas ({teamCount}×{playersPerTeam}). Confirmação até 1h antes do jogo.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'create'}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  {busyAction === 'create' ? 'Agendando...' : 'Agendar Jogo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Cancelar Pelada (Admin) */}
      {showCancelModal && isAdmin && selectedPelada && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-lg font-display font-bold text-slate-900">
                Cancelar Pelada
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowCancelModal(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCancelSubmit} className="mt-4 space-y-4">
              <p className="text-sm text-slate-700">
                Cancelar <strong>{selectedPelada.title}</strong> ({formatDateBR(selectedPelada.date)})?
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motivo (opcional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="ex: Manutenção no local / Chuva"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCancelModal(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'cancel'}
                  className="min-h-[44px] px-5 rounded-xl bg-red-600 active:bg-red-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {busyAction === 'cancel' ? 'Cancelando...' : 'Confirmar Cancelamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
