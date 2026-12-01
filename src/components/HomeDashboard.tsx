import { useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Calendar,
  Check,
  Clock,
  Link2,
  Lock,
  MapPin,
  Radio,
  Settings,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Vote,
  Wallet,
  X,
} from 'lucide-react';
import type {
  FinanceEntry,
  PeladaGroup,
  PeladaSession,
  PlayerProfile,
  PlayerStatsSummary,
  SportType,
} from '../types';
import { formatBRL, formatDateBR, getPeladaShareUrl } from '../utils/api';
import {
  WEEKDAY_NAMES,
  formatDeadlineCountdown,
  formatTimeFromMs,
  getAttendanceDeadlineMs,
} from '../utils/peladaTime';
import { SPORT_CONFIGS, SPORT_TYPES, getSportConfig } from '../utils/sportConfig';
import { PlayerAvatar } from './PlayerAvatar';

export type AppTab = 'home' | 'pelada' | 'live' | 'players' | 'finance';

interface HomeDashboardProps {
  activeGroup: PeladaGroup;
  currentUser: PlayerProfile;
  players: PlayerProfile[];
  peladas: PeladaSession[];
  finance: FinanceEntry[];
  stats: Record<string, PlayerStatsSummary>;
  onNavigate: (tab: AppTab, peladaId?: string) => void;
  onToggleAttendance: (peladaId: string) => Promise<void>;
  onOpenRequestJoin: () => void;
  onOpenInviteGuest: () => void;
  onUpdateGroup: (payload: Record<string, unknown>) => Promise<void>;
  onSetupPassword: (payload: {
    currentPassword?: string;
    newPassword: string;
  }) => Promise<void>;
  onDeleteGroup: () => Promise<void>;
}

export function HomeDashboard({
  activeGroup,
  currentUser,
  players,
  peladas,
  finance,
  stats,
  onNavigate,
  onToggleAttendance,
  onOpenRequestJoin,
  onOpenInviteGuest,
  onUpdateGroup,
  onSetupPassword,
  onDeleteGroup,
}: HomeDashboardProps) {
  const isAdminOrOwner =
    (currentUser.role === 'owner' || currentUser.role === 'admin') &&
    currentUser.approvalStatus === 'approved';
  const isOwner =
    Boolean(currentUser.id) &&
    (currentUser.role === 'owner' || activeGroup.ownerId === currentUser.id);
  const sportCfg = getSportConfig(activeGroup.sportType);

  const [copiedLink, setCopiedLink] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [togglingAttendance, setTogglingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);

  // Settings modal for fixed pelada
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [groupName, setGroupName] = useState(activeGroup.name);
  const [groupDesc, setGroupDesc] = useState(activeGroup.description);
  const [groupSportType, setGroupSportType] = useState<SportType>(
    activeGroup.sportType || 'futsal',
  );
  const [groupDow, setGroupDow] = useState(activeGroup.dayOfWeek);
  const [groupTime, setGroupTime] = useState(activeGroup.time);
  const [groupLocation, setGroupLocation] = useState(activeGroup.location);
  const [groupTeamCount, setGroupTeamCount] = useState(activeGroup.teamCount);
  const [groupPlayersPerTeam, setGroupPlayersPerTeam] = useState(
    activeGroup.playersPerTeam || sportCfg.defaultPlayersPerTeam,
  );
  const [groupAutoSchedule, setGroupAutoSchedule] = useState(
    activeGroup.autoSchedule,
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Action password setup/update (Owner)
  const [currentActionPwd, setCurrentActionPwd] = useState('');
  const [newActionPwd, setNewActionPwd] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const approvedPlayers = players.filter(
    (p) => p.active && p.approvalStatus === 'approved',
  );
  const pendingCount = players.filter(
    (p) => p.active && p.approvalStatus === 'pending',
  ).length;

  const nextPelada =
    peladas.find((p) => p.status === 'live') ||
    peladas.find((p) => p.status === 'scheduled') ||
    peladas.find((p) => p.status !== 'cancelled') ||
    peladas[0];

  const completedWithVoting = peladas.find((p) => p.status === 'completed');

  const totalBalance = finance.reduce(
    (acc, entry) => (entry.type === 'income' ? acc + entry.amount : acc - entry.amount),
    0,
  );

  const currentMonth = new Date().toISOString().slice(0, 7);
  const monthEntries = finance.filter((f) => f.date.startsWith(currentMonth));
  const monthIncome = monthEntries
    .filter((f) => f.type === 'income')
    .reduce((acc, f) => acc + f.amount, 0);
  const monthExpense = monthEntries
    .filter((f) => f.type === 'expense')
    .reduce((acc, f) => acc + f.amount, 0);

  const rankedScorers = [...approvedPlayers]
    .sort((a, b) => {
      const sa = stats[a.id];
      const sb = stats[b.id];
      const scoreA = (sa?.goals || 0) * 2 + (sa?.assists || 0);
      const scoreB = (sb?.goals || 0) * 2 + (sb?.assists || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.finalRating - a.finalRating;
    })
    .slice(0, 5);

  const topScorer = rankedScorers[0];
  const topScorerGoals = topScorer ? stats[topScorer.id]?.goals || 0 : 0;

  const isAttendingNext = nextPelada
    ? nextPelada.presentPlayerIds.includes(currentUser.id)
    : false;

  const deadlineMs = nextPelada ? getAttendanceDeadlineMs(nextPelada) : 0;
  const deadlinePassed = nextPelada ? Date.now() > deadlineMs : false;
  const canSelfToggle =
    Boolean(nextPelada) &&
    nextPelada?.status === 'scheduled' &&
    (!deadlinePassed || isAdminOrOwner);

  function openSettings() {
    setGroupName(activeGroup.name);
    setGroupDesc(activeGroup.description);
    setGroupSportType(activeGroup.sportType || 'futsal');
    setGroupDow(activeGroup.dayOfWeek);
    setGroupTime(activeGroup.time);
    setGroupLocation(activeGroup.location);
    setGroupTeamCount(activeGroup.teamCount);
    setGroupPlayersPerTeam(
      activeGroup.playersPerTeam || sportCfg.defaultPlayersPerTeam,
    );
    setGroupAutoSchedule(activeGroup.autoSchedule);
    setConfirmDeleteGroup(false);
    setSettingsError(null);
    setCurrentActionPwd('');
    setNewActionPwd('');
    setPwdFeedback(null);
    setPwdError(null);
    setShowSettingsModal(true);
  }

  function handleChangeSportInSettings(nextSport: SportType) {
    setGroupSportType(nextSport);
    setGroupPlayersPerTeam(getSportConfig(nextSport).defaultPlayersPerTeam);
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSettingsError(null);
    setSavingSettings(true);
    try {
      await onUpdateGroup({
        name: groupName.trim(),
        description: groupDesc.trim(),
        sportType: groupSportType,
        dayOfWeek: groupDow,
        time: groupTime,
        location: groupLocation.trim(),
        teamCount: groupTeamCount,
        playersPerTeam: groupPlayersPerTeam,
        autoSchedule: groupAutoSchedule,
      });
      setShowSettingsModal(false);
    } catch (err) {
      setSettingsError(
        err instanceof Error ? err.message : 'Erro ao atualizar pelada fixa.',
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveActionPassword() {
    setPwdError(null);
    setPwdFeedback(null);
    if (newActionPwd.trim().length < 4) {
      setPwdError('A nova senha deve ter pelo menos 4 caracteres.');
      return;
    }
    setSavingPwd(true);
    try {
      await onSetupPassword({
        currentPassword: activeGroup.hasActionPassword
          ? currentActionPwd.trim()
          : undefined,
        newPassword: newActionPwd.trim(),
      });
      setCurrentActionPwd('');
      setNewActionPwd('');
      setPwdFeedback('Senha de alterações salva com sucesso.');
    } catch (err) {
      setPwdError(
        err instanceof Error ? err.message : 'Erro ao salvar senha da pelada.',
      );
    } finally {
      setSavingPwd(false);
    }
  }

  async function handleToggleSelfAttendance() {
    if (!nextPelada || togglingAttendance || !canSelfToggle) return;
    setTogglingAttendance(true);
    setAttendanceError(null);
    try {
      await onToggleAttendance(nextPelada.id);
    } catch (err) {
      setAttendanceError(
        err instanceof Error ? err.message : 'Não foi possível confirmar presença.',
      );
    } finally {
      setTogglingAttendance(false);
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(getPeladaShareUrl(activeGroup.id));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  const modalSportCfg = getSportConfig(groupSportType);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Group Info Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-emerald-700">
            {sportCfg.label} · {WEEKDAY_NAMES[activeGroup.dayOfWeek]} às{' '}
            <span className="font-mono tabular-nums">{activeGroup.time}</span> ·{' '}
            <span className="font-mono tabular-nums">
              {activeGroup.teamCount}×
              {activeGroup.playersPerTeam || sportCfg.defaultPlayersPerTeam}
            </span>
          </p>
          <p className="text-base font-display font-bold text-slate-900 mt-0.5">
            {activeGroup.name}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 active:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedLink ? (
              <Check className="w-4 h-4 text-emerald-700" />
            ) : (
              <Link2 className="w-4 h-4 text-emerald-700" />
            )}
            <span>{copiedLink ? 'Link copiado!' : 'Copiar link'}</span>
          </button>

          {isAdminOrOwner && (
            <button
              type="button"
              onClick={openSettings}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 active:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-4 h-4 text-slate-500" />
              <span>Configurar</span>
            </button>
          )}
        </div>
      </div>

      {/* Focal Hero Banner */}
      <section className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-200 min-h-[210px] flex flex-col justify-end">
        {!heroImgFailed && (
          <img
            src="/src/assets/images/futsal_court_hero_1795567439483.jpg"
            alt="Local da pelada"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/65 to-slate-950/35" />

        <div className="relative z-10 p-4 sm:p-7 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-emerald-300 mb-1.5">
              <span>
                {nextPelada?.status === 'live'
                  ? 'Partida em andamento'
                  : nextPelada?.status === 'scheduled'
                    ? 'Próxima pelada agendada'
                    : nextPelada?.status === 'cancelled'
                      ? 'Pelada cancelada'
                      : 'Resumo da última pelada'}
              </span>
              {nextPelada && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatDateBR(nextPelada.date)} às {nextPelada.time}
                  </span>
                </>
              )}
            </div>

            <h1 className="text-xl sm:text-3xl font-display font-bold text-white tracking-tight">
              {nextPelada ? nextPelada.title : activeGroup.name}
            </h1>

            {nextPelada && (
              <div className="mt-2 space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-200">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{nextPelada.location}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Users className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{nextPelada.presentPlayerIds.length} confirmados</span>
                  </span>
                </div>

                {nextPelada.status === 'scheduled' && (
                  <p className="text-xs text-amber-200 flex items-start gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {deadlinePassed
                        ? 'Prazo encerrado (1h antes do jogo) — lista pronta para o sorteio.'
                        : `Confirme até 1h antes (${formatTimeFromMs(deadlineMs)} · ${formatDeadlineCountdown(deadlineMs)}) para entrar no sorteio.`}
                    </span>
                  </p>
                )}

                {attendanceError && (
                  <p className="text-xs text-red-300">{attendanceError}</p>
                )}
              </div>
            )}
          </div>

          {nextPelada && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {nextPelada.status === 'scheduled' && (
                <button
                  type="button"
                  onClick={handleToggleSelfAttendance}
                  disabled={togglingAttendance || !canSelfToggle}
                  className={`min-h-[44px] flex-1 sm:flex-initial px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    !canSelfToggle
                      ? 'bg-slate-800 text-slate-400 cursor-not-allowed'
                      : isAttendingNext
                        ? 'bg-white text-slate-900 active:bg-slate-100 cursor-pointer'
                        : 'bg-emerald-600 text-white active:bg-emerald-700 cursor-pointer'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {!canSelfToggle
                      ? 'Encerrado'
                      : isAttendingNext
                        ? 'Presença OK'
                        : 'Confirmar presença'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onNavigate(
                    nextPelada.status === 'live' ? 'live' : 'pelada',
                    nextPelada.id,
                  )
                }
                className="min-h-[44px] flex-1 sm:flex-initial px-4 rounded-xl bg-emerald-600 active:bg-emerald-700 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {nextPelada.status === 'live' ? (
                  <>
                    <Radio className="w-4 h-4" />
                    <span>Abrir Ao Vivo</span>
                  </>
                ) : (
                  <>
                    <span>Times e lista</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('finance')}
          className="text-left bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 active:bg-slate-50 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Saldo Caixa</span>
            <Wallet className="w-4 h-4 text-emerald-700" />
          </div>
          <p
            className={`mt-1.5 text-lg sm:text-2xl font-display font-bold font-mono tabular-nums ${
              totalBalance >= 0 ? 'text-slate-900' : 'text-red-700'
            }`}
          >
            {formatBRL(totalBalance)}
          </p>
          <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 font-mono tabular-nums">
            +{formatBRL(monthIncome)} este mês
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('players')}
          className="text-left bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 active:bg-slate-50 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Elenco Ativo</span>
            <Users className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 text-lg sm:text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {approvedPlayers.length} atletas
          </p>
          <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 font-mono tabular-nums">
            {isAdminOrOwner && pendingCount > 0
              ? `${pendingCount} aguardando aprovação`
              : `${approvedPlayers.filter((p) => p.preferredPosition === 'Goleiro').length} goleiros`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('players')}
          className="text-left bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 active:bg-slate-50 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Artilheiro</span>
            <Trophy className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-1.5 text-lg sm:text-2xl font-display font-bold text-slate-900 truncate">
            {topScorer ? topScorer.name.split(' ')[0] : '—'}
          </p>
          <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 font-mono tabular-nums">
            {topScorerGoals} {topScorerGoals === 1 ? 'gol' : 'gols'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('pelada', completedWithVoting?.id)}
          className="text-left bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 active:bg-slate-50 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Votação Craque</span>
            <Vote className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 text-lg sm:text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {completedWithVoting ? `${completedWithVoting.votes.length} votos` : 'Aguardando'}
          </p>
          <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 truncate">
            {completedWithVoting ? completedWithVoting.title : 'Sem jogo concluído'}
          </p>
        </button>
      </section>

      {/* Two-column body: Artilharia & Finanças */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base sm:text-lg font-display font-bold text-slate-900">
                Destaques da Pelada
              </h2>
              <p className="text-xs text-slate-500">
                Ranking individual em {activeGroup.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('players')}
              className="min-h-[40px] px-3 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver elenco
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {rankedScorers.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Nenhum peladeiro aprovado ainda nesta pelada.
              </p>
            ) : (
              rankedScorers.map((player, index) => {
                const st = stats[player.id];
                return (
                  <div
                    key={player.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 text-xs font-mono tabular-nums font-semibold text-slate-400">
                        0{index + 1}
                      </span>
                      <PlayerAvatar
                        name={player.name}
                        src={player.avatarUrl}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {player.name}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {player.preferredPosition} · Nota{' '}
                          <span className="font-mono tabular-nums font-medium text-slate-700">
                            {player.finalRating.toFixed(1)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 sm:gap-4 shrink-0 text-right font-mono tabular-nums text-xs">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {st?.goals || 0}
                        </p>
                        <p className="text-[11px] text-slate-500">Gols</p>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {st?.assists || 0}
                        </p>
                        <p className="text-[11px] text-slate-500">Assist.</p>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {st?.saves || 0}
                        </p>
                        <p className="text-[11px] text-slate-500">Def.</p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {/* Balanço Mensal Rápido */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-base sm:text-lg font-display font-bold text-slate-900">
                Resumo do Mês
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="min-h-[40px] px-3 text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Abrir caixa
              </button>
            </div>

            <div className="mt-3 space-y-2.5 font-mono tabular-nums text-sm">
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-600">Entradas do mês</span>
                <span className="font-semibold text-emerald-700">
                  +{formatBRL(monthIncome)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-sans text-slate-600">Saídas do mês</span>
                <span className="font-semibold text-red-700">
                  -{formatBRL(monthExpense)}
                </span>
              </div>
              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between">
                <span className="font-sans font-semibold text-slate-900">
                  Resultado mensal
                </span>
                <span
                  className={`font-bold ${
                    monthIncome - monthExpense >= 0 ? 'text-slate-900' : 'text-red-700'
                  }`}
                >
                  {formatBRL(monthIncome - monthExpense)}
                </span>
              </div>
            </div>
          </div>

          {/* Sua Ficha Rápida */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
            {currentUser.id ? (
              <>
                <div className="flex items-center gap-3">
                  <PlayerAvatar
                    name={currentUser.name}
                    src={currentUser.avatarUrl}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-display font-bold text-slate-900 truncate">
                      {currentUser.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {currentUser.role === 'owner'
                        ? 'Dono da pelada'
                        : currentUser.role === 'admin'
                          ? 'Admin delegado'
                          : 'Peladeiro'}{' '}
                      · {currentUser.preferredPosition}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xl font-display font-bold font-mono tabular-nums text-emerald-700">
                      {currentUser.finalRating.toFixed(1)}
                    </p>
                    <p className="text-[11px] text-slate-500">Nota aqui</p>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <span>Sangue: {currentUser.health.bloodType}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {currentUser.approvalStatus === 'approved' && (
                      <button
                        type="button"
                        onClick={onOpenInviteGuest}
                        className="font-semibold text-slate-800 border border-slate-200 rounded-lg min-h-[36px] px-2.5 inline-flex items-center gap-1 cursor-pointer active:bg-slate-50"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Convidar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('players')}
                      className="font-semibold text-emerald-700 min-h-[36px] px-2 cursor-pointer"
                    >
                      Editar minha ficha
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <p className="text-base font-display font-bold text-slate-900">
                    Participar desta Pelada
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Envie sua solicitação de inscrição com suas características para o dono ou administrador desta pelada aprovar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenRequestJoin}
                  className="min-h-[44px] w-full rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Solicitar Inscrição nesta Pelada</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Modal: Configurar Pelada Fixa */}
      {showSettingsModal && isAdminOrOwner && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-lg font-display font-bold text-slate-900">
                Configurações da Pelada
              </h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowSettingsModal(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Modalidade
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {SPORT_TYPES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => handleChangeSportInSettings(st)}
                      className={`min-h-[42px] px-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        groupSportType === st
                          ? 'bg-emerald-700 border-emerald-700 text-white'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      {SPORT_CONFIGS[st].shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome da pelada
                </label>
                <input
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Descrição
                </label>
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dia da semana
                  </label>
                  <select
                    value={groupDow}
                    onChange={(e) => setGroupDow(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                  >
                    {WEEKDAY_NAMES.map((label, idx) => (
                      <option key={label} value={idx}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horário
                  </label>
                  <input
                    type="time"
                    required
                    value={groupTime}
                    onChange={(e) => setGroupTime(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {modalSportCfg.venueLabel} / Local
                </label>
                <input
                  type="text"
                  required
                  value={groupLocation}
                  onChange={(e) => setGroupLocation(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantidade de times
                  </label>
                  <select
                    value={groupTeamCount}
                    onChange={(e) => setGroupTeamCount(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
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
                    value={groupPlayersPerTeam}
                    onChange={(e) => setGroupPlayersPerTeam(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                  >
                    {[3, 4, 5, 6, 7, 8, 9, 10, 11].map((num) => (
                      <option key={num} value={num}>
                        {num} atletas
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={groupAutoSchedule}
                  onChange={(e) => setGroupAutoSchedule(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-emerald-700"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Agendamento automático semanal
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Gera automaticamente a próxima partida no dia e horário fixos.
                  </p>
                </div>
              </label>

              {settingsError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                  {settingsError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingSettings ? 'Salvando...' : 'Salvar Dados'}
                </button>
              </div>
            </form>

            {/* Owner-only Action Password Configuration */}
            {isOwner && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {activeGroup.hasActionPassword
                      ? 'Alterar senha de alterações (Dono)'
                      : 'Definir senha de alterações (Dono)'}
                  </h3>
                </div>
                <p className="text-xs text-slate-500">
                  Exigida sempre ao inserir/aprovar atletas ou alterar o caixa financeiro.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeGroup.hasActionPassword && (
                    <input
                      type="password"
                      autoComplete="current-password"
                      placeholder="Senha atual"
                      value={currentActionPwd}
                      onChange={(e) => setCurrentActionPwd(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                    />
                  )}
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="Nova senha (mín. 4 dígitos)"
                    value={newActionPwd}
                    onChange={(e) => setNewActionPwd(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                  />
                </div>

                {pwdError && (
                  <p className="text-xs text-red-700">{pwdError}</p>
                )}
                {pwdFeedback && (
                  <p className="text-xs text-emerald-700 font-medium">{pwdFeedback}</p>
                )}

                <button
                  type="button"
                  disabled={savingPwd}
                  onClick={handleSaveActionPassword}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 active:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingPwd ? 'Salvando senha...' : 'Atualizar Senha da Pelada'}
                </button>
              </div>
            )}

            {/* Owner-only Delete Group */}
            {isOwner && (
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                {confirmDeleteGroup ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onDeleteGroup}
                      className="min-h-[40px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirmar exclusão
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGroup(false)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs text-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGroup(true)}
                    className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-red-700 active:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Excluir pelada fixa (Dono)</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
