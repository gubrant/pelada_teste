import { useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  HeartPulse,
  Sliders,
  Upload,
  User,
} from 'lucide-react';
import type {
  BloodType,
  DominantFoot,
  PlayerProfile,
  SkillRatings,
  SportType,
} from '../types';
import { compressImageFile } from '../utils/api';
import { formatPhoneBR, isValidPhone, maskPhoneInput, normalizePhone } from '../utils/phone';
import { getSportConfig } from '../utils/sportConfig';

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

export interface FichaSubmitPayload {
  name: string;
  phone: string;
  address: string;
  avatarUrl: string;
  dominantFoot: DominantFoot;
  preferredPosition: string;
  playStyle: string;
  health: {
    emergencyContact: string;
    healthPlan: string;
    bloodType: BloodType;
    healthIssues: string;
    continuousMedication: string;
  };
  selfSkills: SkillRatings;
  inviteNote?: string;
}

interface PlayerRegistrationFormProps {
  mode: 'profile' | 'invite';
  sportType?: SportType;
  initialProfile?: Partial<PlayerProfile> | null;
  submitLabel: string;
  submittingLabel?: string;
  onSubmit: (payload: FichaSubmitPayload) => Promise<void>;
  onCancel?: () => void;
}

export function PlayerRegistrationForm({
  mode,
  sportType = 'futsal',
  initialProfile,
  submitLabel,
  submittingLabel = 'Salvando...',
  onSubmit,
  onCancel,
}: PlayerRegistrationFormProps) {
  const sportCfg = getSportConfig(sportType);

  const [name, setName] = useState(initialProfile?.name || '');
  const [phone, setPhone] = useState(
    initialProfile?.phone ? formatPhoneBR(initialProfile.phone) : '',
  );
  const [address, setAddress] = useState(initialProfile?.address || '');
  const [avatarUrl, setAvatarUrl] = useState(initialProfile?.avatarUrl || '');
  const [dominantFoot, setDominantFoot] = useState<DominantFoot>(
    initialProfile?.dominantFoot || 'Destro',
  );
  const [preferredPosition, setPreferredPosition] = useState<string>(
    initialProfile?.preferredPosition &&
      sportCfg.positions.includes(initialProfile.preferredPosition)
      ? initialProfile.preferredPosition
      : sportCfg.defaultPosition,
  );
  const [playStyle, setPlayStyle] = useState<string>(
    initialProfile?.playStyle || sportCfg.defaultPlayStyle,
  );

  const [emergencyContact, setEmergencyContact] = useState(
    initialProfile?.health?.emergencyContact || '',
  );
  const [bloodType, setBloodType] = useState<BloodType>(
    initialProfile?.health?.bloodType || 'Não informado',
  );
  const [healthPlan, setHealthPlan] = useState(
    initialProfile?.health?.healthPlan || '',
  );
  const [healthIssues, setHealthIssues] = useState(
    initialProfile?.health?.healthIssues || 'Nenhum',
  );
  const [continuousMedication, setContinuousMedication] = useState(
    initialProfile?.health?.continuousMedication || 'Nenhum',
  );

  const [selfSkills, setSelfSkills] = useState<SkillRatings>(
    initialProfile?.selfSkills
      ? { ...initialProfile.selfSkills }
      : { habilidade: 7, preparoFisico: 7, chute: 7, defesa: 7, ataque: 7 },
  );

  const [inviteNote, setInviteNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const skillFields: { key: keyof SkillRatings; label: string }[] = [
    { key: 'habilidade', label: sportCfg.skillLabels.habilidade },
    { key: 'preparoFisico', label: sportCfg.skillLabels.preparoFisico },
    { key: 'chute', label: sportCfg.skillLabels.chute },
    { key: 'defesa', label: sportCfg.skillLabels.defesa },
    { key: 'ataque', label: sportCfg.skillLabels.ataque },
  ];

  async function handleAvatarUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageFile(file, 480);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar foto.');
    }
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      setError('Informe o nome completo (mínimo 2 caracteres).');
      return;
    }

    const normalizedPhone = normalizePhone(phone);
    if (!isValidPhone(normalizedPhone)) {
      setError('Informe um telefone válido com DDD (10 ou 11 dígitos).');
      return;
    }

    if (address.trim().length < 3) {
      setError('Informe o endereço completo na ficha de inscrição.');
      return;
    }

    if (emergencyContact.trim().length < 3) {
      setError('Informe um contato de emergência válido na ficha.');
      return;
    }

    setBusy(true);
    try {
      await onSubmit({
        name: cleanName,
        phone: normalizedPhone,
        address: address.trim(),
        avatarUrl: avatarUrl.trim(),
        dominantFoot,
        preferredPosition,
        playStyle,
        health: {
          emergencyContact: emergencyContact.trim(),
          healthPlan: healthPlan.trim() || 'Não informado',
          bloodType,
          healthIssues: healthIssues.trim() || 'Nenhum',
          continuousMedication: continuousMedication.trim() || 'Nenhum',
        },
        selfSkills,
        inviteNote: mode === 'invite' ? inviteNote.trim() || undefined : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar ficha.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleFormSubmit} className="space-y-5">
      {/* Seção 1: Dados Pessoais & Jogo */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <User className="w-4 h-4" />
          <span>1. Dados do Peladeiro</span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pb-2 border-b border-slate-100">
          <label className="min-h-[42px] px-3.5 rounded-xl border border-dashed border-slate-300 inline-flex items-center justify-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
            <Upload className="w-4 h-4 text-emerald-700" />
            <span>Enviar foto (opcional)</span>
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
              Remover foto
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nome completo *
            </label>
            <input
              type="text"
              required
              placeholder="ex: Lucas Ferreira"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Celular com DDD *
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
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Endereço *
          </label>
          <input
            type="text"
            required
            placeholder="Rua, número, bairro, cidade"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Posição ({sportCfg.shortLabel})
            </label>
            <select
              value={preferredPosition}
              onChange={(e) => setPreferredPosition(e.target.value)}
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
              value={dominantFoot}
              onChange={(e) => setDominantFoot(e.target.value as DominantFoot)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
            >
              {FEET.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Estilo de jogo
            </label>
            <select
              value={playStyle}
              onChange={(e) => setPlayStyle(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
            >
              {sportCfg.playStyles.map((ps) => (
                <option key={ps} value={ps}>
                  {ps}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Seção 2: Saúde & Emergência */}
      <div className="pt-4 border-t border-slate-200 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <HeartPulse className="w-4 h-4" />
          <span>2. Saúde e Emergência</span>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex items-start gap-2 text-xs text-slate-600">
          <Activity className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            Informações usadas apenas pelos organizadores em caso de emergência em quadra.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Contato de emergência *
            </label>
            <input
              type="text"
              required
              placeholder="ex: Maria · (11) 99999-0000"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tipo sanguíneo
            </label>
            <select
              value={bloodType}
              onChange={(e) => setBloodType(e.target.value as BloodType)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900"
            >
              {BLOOD_TYPES.map((bt) => (
                <option key={bt} value={bt}>
                  {bt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Plano de saúde
            </label>
            <input
              type="text"
              placeholder="ex: Unimed ou SUS"
              value={healthPlan}
              onChange={(e) => setHealthPlan(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Alergias / saúde
            </label>
            <input
              type="text"
              placeholder="Nenhum"
              value={healthIssues}
              onChange={(e) => setHealthIssues(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Medicação contínua
            </label>
            <input
              type="text"
              placeholder="Nenhum"
              value={continuousMedication}
              onChange={(e) => setContinuousMedication(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Seção 3: Autoavaliação */}
      <div className="pt-4 border-t border-slate-200 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <Sliders className="w-4 h-4" />
          <span>3. Autoavaliação Técnica (1 a 10)</span>
        </div>

        <div className="space-y-2">
          {skillFields.map(({ key, label }) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <label className="text-xs text-slate-700 flex-1">{label}</label>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={selfSkills[key]}
                onChange={(e) =>
                  setSelfSkills((prev) => ({
                    ...prev,
                    [key]: Number(e.target.value),
                  }))
                }
                className="w-28 sm:w-36 accent-emerald-700"
              />
              <span className="w-7 text-right font-mono tabular-nums text-xs font-bold text-slate-900">
                {selfSkills[key]}
              </span>
            </div>
          ))}
        </div>
      </div>

      {mode === 'invite' && (
        <div className="pt-3 border-t border-slate-200">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Observação do convite (opcional)
          </label>
          <input
            type="text"
            maxLength={160}
            placeholder="ex: Amigo do trabalho, joga bem no gol"
            value={inviteNote}
            onChange={(e) => setInviteNote(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
          />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
        >
          {error}
        </div>
      )}

      <div className="pt-2 flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
          >
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={busy}
          className="min-h-[46px] flex-1 sm:flex-initial px-6 rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <Check className="w-4 h-4" />
          <span>{busy ? submittingLabel : submitLabel}</span>
        </button>
      </div>
    </form>
  );
}
