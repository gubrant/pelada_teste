import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Link2,
  Lock,
  MapPin,
  Plus,
  Repeat,
  Shield,
  Sliders,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  DominantFoot,
  GroupSummary,
  PlayerProfile,
  SkillRatings,
  SportType,
} from '../types';
import { formatBRL, formatDateBR, getPeladaShareUrl } from '../utils/api';
import { WEEKDAY_NAMES } from '../utils/peladaTime';
import {
  SPORT_CONFIGS,
  SPORT_TYPES,
  getSportConfig,
} from '../utils/sportConfig';

const FEET: DominantFoot[] = ['Destro', 'Canhoto', 'Ambidestro'];

interface PeladaHubViewProps {
  currentUser: PlayerProfile;
  groups: GroupSummary[];
  onOpenGroup: (groupId: string) => void;
  onRequestJoinGroup: (
    groupId: string,
    payload: {
      preferredPosition: string;
      dominantFoot: DominantFoot;
      playStyle: string;
      selfSkills: SkillRatings;
    },
  ) => Promise<void>;
  onCreateGroup: (payload: {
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
  }) => Promise<void>;
}

export function PeladaHubView({
  currentUser,
  groups,
  onOpenGroup,
  onRequestJoinGroup,
  onCreateGroup,
}: PeladaHubViewProps) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);

  // Request join modal state
  const [joinTargetGroup, setJoinTargetGroup] = useState<GroupSummary | null>(null);
  const [joinPosition, setJoinPosition] = useState('');
  const [joinFoot, setJoinFoot] = useState<DominantFoot>(
    currentUser.dominantFoot || 'Destro',
  );
  const [joinPlayStyle, setJoinPlayStyle] = useState('');
  const [joinSkills, setJoinSkills] = useState<SkillRatings>({
    ...currentUser.selfSkills,
  });
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Create new pelada state
  const [sportType, setSportType] = useState<SportType>('futsal');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState(3);
  const [time, setTime] = useState('20:30');
  const [location, setLocation] = useState('');
  const [teamCount, setTeamCount] = useState(2);
  const [playersPerTeam, setPlayersPerTeam] = useState(5);
  const [autoSchedule, setAutoSchedule] = useState(true);
  const [actionPassword, setActionPassword] = useState('');

  const sportCfg = getSportConfig(sportType);

  function handleSelectSport(nextSport: SportType) {
    setSportType(nextSport);
    const cfg = getSportConfig(nextSport);
    setPlayersPerTeam(cfg.defaultPlayersPerTeam);
  }

  function openJoinModal(group: GroupSummary) {
    const cfg = getSportConfig(group.sportType);
    setJoinTargetGroup(group);
    setJoinPosition(
      cfg.positions.includes(currentUser.preferredPosition)
        ? currentUser.preferredPosition
        : cfg.defaultPosition,
    );
    setJoinFoot(currentUser.dominantFoot || 'Destro');
    setJoinPlayStyle(
      cfg.playStyles.includes(currentUser.playStyle)
        ? currentUser.playStyle
        : cfg.defaultPlayStyle,
    );
    setJoinSkills({ ...currentUser.selfSkills });
    setJoinError(null);
  }

  async function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    if (!joinTargetGroup) return;
    setJoinError(null);
    setJoining(true);
    try {
      await onRequestJoinGroup(joinTargetGroup.id, {
        preferredPosition: joinPosition,
        dominantFoot: joinFoot,
        playStyle: joinPlayStyle,
        selfSkills: joinSkills,
      });
      setJoinTargetGroup(null);
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Erro ao solicitar inscrição.',
      );
    } finally {
      setJoining(false);
    }
  }

  async function handleCopyLink(groupId: string) {
    const shareUrl = getPeladaShareUrl(groupId);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedGroupId(groupId);
      window.setTimeout(() => {
        setCopiedGroupId((curr) => (curr === groupId ? null : curr));
      }, 2000);
    } catch {
      setCopiedGroupId(null);
    }
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Informe o nome da pelada.');
      return;
    }

    if (actionPassword.trim().length < 4) {
      setError('Crie uma senha de alteração com pelo menos 4 caracteres.');
      return;
    }

    setCreating(true);
    try {
      await onCreateGroup({
        name: name.trim(),
        sportType,
        description: description.trim(),
        dayOfWeek,
        time,
        location: location.trim() || sportCfg.venueLabel,
        teamCount,
        playersPerTeam,
        autoSchedule,
        actionPassword: actionPassword.trim(),
      });
      setName('');
      setDescription('');
      setLocation('');
      setActionPassword('');
      setShowCreateModal(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao criar pelada.',
      );
    } finally {
      setCreating(false);
    }
  }

  const joinSportCfg = getSportConfig(joinTargetGroup?.sportType);

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-emerald-700">
            Futsal · Futebol Society · Futebol de Campo
          </p>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 mt-0.5">
            Peladas Fixas
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl">
            Escolha uma pelada para solicitar sua inscrição ao dono/administrador, acompanhe suas aprovações ou crie sua própria pelada.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setError(null);
            setShowCreateModal(true);
          }}
          className="min-h-[48px] w-full sm:w-auto px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Criar Nova Pelada</span>
        </button>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Lista de Peladas */}
      <section className="space-y-3">
        <h2 className="text-base sm:text-lg font-display font-bold text-slate-900">
          Peladas Disponíveis ({groups.length})
        </h2>

        {groups.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <p className="text-sm text-slate-700 font-medium">
              Nenhuma pelada cadastrada ainda.
            </p>
            <p className="text-xs text-slate-500">
              Toque em &ldquo;Criar Nova Pelada&rdquo; para começar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {groups.map((group) => {
              const isCopied = copiedGroupId === group.id;
              const cfg = getSportConfig(group.sportType);
              const isApproved = group.myApprovalStatus === 'approved';
              const isPending = group.myApprovalStatus === 'pending';

              return (
                <div
                  key={group.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-600">
                      <span className="font-semibold text-emerald-700">
                        {cfg.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {WEEKDAY_NAMES[group.dayOfWeek] || 'Semanal'} às{' '}
                        <span className="font-mono tabular-nums">{group.time}</span>
                      </span>
                      {group.autoSchedule && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Repeat className="w-3 h-3" />
                            Fixa
                          </span>
                        </>
                      )}
                      {isApproved && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                            <Shield className="w-3.5 h-3.5" />
                            {group.myRole === 'owner'
                              ? 'Dono'
                              : group.myRole === 'admin'
                                ? 'Admin'
                                : 'Inscrito'}
                          </span>
                        </>
                      )}
                      {isPending && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            Aguardando aprovação
                          </span>
                        </>
                      )}
                    </div>

                    <div>
                      <h3 className="text-lg sm:text-xl font-display font-bold text-slate-900">
                        {group.name}
                      </h3>
                      {group.description && (
                        <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                          {group.description}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1 text-xs text-slate-600">
                      <p className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{group.location}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {group.memberCount} ativos · {group.teamCount}×{group.playersPerTeam}
                        </span>
                        {group.balance !== undefined && (
                          <span className="inline-flex items-center gap-1.5">
                            <Wallet className="w-3.5 h-3.5 text-emerald-700" />
                            {formatBRL(group.balance)}
                          </span>
                        )}
                      </div>
                      {group.nextMatchDate && (
                        <p className="inline-flex items-center gap-1.5 text-slate-500">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Próximo: {formatDateBR(group.nextMatchDate)} às {group.nextMatchTime}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isApproved && !isPending && (
                      <button
                        type="button"
                        onClick={() => openJoinModal(group)}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Solicitar Inscrição</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenGroup(group.id)}
                      className={`${
                        isApproved || isPending ? 'flex-1' : ''
                      } min-h-[44px] px-4 rounded-xl bg-slate-900 active:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer`}
                    >
                      <span>Abrir Pelada</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      title="Copiar link direto da pelada"
                      onClick={() => handleCopyLink(group.id)}
                      className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white active:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="w-4 h-4 text-emerald-700" />
                      ) : (
                        <Link2 className="w-4 h-4 text-emerald-700" />
                      )}
                      <span>{isCopied ? 'Copiado' : 'Link'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal: Solicitar Inscrição na Pelada */}
      {joinTargetGroup && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">
                  Solicitar Inscrição · {joinTargetGroup.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sua ficha será enviada para aprovação do dono ou administrador ({joinSportCfg.shortLabel}).
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setJoinTargetGroup(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleJoinSubmit} className="space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                Solicitando como <strong>{currentUser.name}</strong> (ficha completa já vinculada). Ajuste suas características para esta modalidade:
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Posição ({joinSportCfg.shortLabel})
                  </label>
                  <select
                    value={joinPosition}
                    onChange={(e) => setJoinPosition(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                  >
                    {joinSportCfg.positions.map((pos) => (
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
                  Estilo de jogo ({joinSportCfg.shortLabel})
                </label>
                <select
                  value={joinPlayStyle}
                  onChange={(e) => setJoinPlayStyle(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
                >
                  {joinSportCfg.playStyles.map((ps) => (
                    <option key={ps} value={ps}>
                      {ps}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Autoavaliação para {joinSportCfg.label} (1 a 10):</span>
                </p>
                {(
                  Object.keys(joinSportCfg.skillLabels) as (keyof SkillRatings)[]
                ).map((key) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <label className="text-xs text-slate-700 flex-1">
                      {joinSportCfg.skillLabels[key]}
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

              {joinError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                  {joinError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setJoinTargetGroup(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={joining}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {joining ? 'Enviando...' : 'Enviar Solicitação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Criar Nova Pelada */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 sm:p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900">
                  Criar Nova Pelada
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Você ({currentUser.name}) será o dono e definirá a senha para alterações.
                </p>
              </div>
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
              {/* Tipo de Jogo */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Modalidade da pelada *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {SPORT_TYPES.map((st) => {
                    const cfg = SPORT_CONFIGS[st];
                    const selected = sportType === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleSelectSport(st)}
                        className={`min-h-[44px] px-2 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer ${
                          selected
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {cfg.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Define posições e critérios de avaliação dos atletas ({sportCfg.positions.slice(0, 4).join(', ')}...).
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome da pelada *
                </label>
                <input
                  type="text"
                  required
                  placeholder={`ex: ${sportCfg.shortLabel} de Quarta · Amigos`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Senha de alterações (atletas e caixa) *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    minLength={4}
                    autoComplete="new-password"
                    placeholder="Mínimo 4 caracteres"
                    value={actionPassword}
                    onChange={(e) => setActionPassword(e.target.value)}
                    className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Será exigida sempre ao adicionar/aprovar atletas ou alterar o financeiro.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Dia da semana
                  </label>
                  <select
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(Number(e.target.value))}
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
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {sportCfg.venueLabel} / Local *
                </label>
                <input
                  type="text"
                  required
                  placeholder={sportCfg.venuePlaceholder}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Qtd. de times
                  </label>
                  <select
                    value={teamCount}
                    onChange={(e) => setTeamCount(Number(e.target.value))}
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
                    value={playersPerTeam}
                    onChange={(e) => setPlayersPerTeam(Number(e.target.value))}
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

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Descrição curta (opcional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="Regras rápidas, nível da turma..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
                />
              </div>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSchedule}
                  onChange={(e) => setAutoSchedule(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-emerald-700"
                />
                <span className="text-xs text-slate-700">
                  <strong className="text-slate-900 block">
                    Agendar automaticamente toda semana
                  </strong>
                  Cria a próxima partida no dia e horário fixos (presença até 1h antes).
                </span>
              </label>

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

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
                  disabled={creating}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {creating ? 'Criando...' : 'Criar Pelada'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
