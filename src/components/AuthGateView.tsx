import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, LogIn, ShieldCheck, UserPlus } from 'lucide-react';
import type { PlayerProfile } from '../types';
import { ApiError, apiFetch } from '../utils/api';
import { getPasswordCharCount, isValidSixCharPassword } from '../utils/password';

interface AuthGateViewProps {
  pendingGroupLinkId?: string | null;
  onAuthenticated: (token: string, user: PlayerProfile) => void;
}

type AuthMode = 'login' | 'register';

export function AuthGateView({
  pendingGroupLinkId,
  onAuthenticated,
}: AuthGateViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimUserName, setClaimUserName] = useState<string | null>(null);

  const charCount = getPasswordCharCount(password);
  const passwordValid = isValidSixCharPassword(password);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setClaimUserName(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      setError('Informe seu nome (mínimo 2 caracteres).');
      return;
    }

    if (!passwordValid) {
      setError(
        `Sua senha precisa ter exatamente 6 caracteres (atualmente tem ${charCount}). Pode usar letras, números, acentos ou símbolos.`,
      );
      return;
    }

    setBusy(true);
    try {
      const endpoint =
        mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await apiFetch<{ token: string; user: PlayerProfile }>(
        endpoint,
        {
          method: 'POST',
          body: JSON.stringify({ name: cleanName, password }),
        },
      );
      onAuthenticated(res.token, res.user);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CLAIM_PASSWORD_REQUIRED') {
        setClaimUserName(cleanName);
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Não foi possível entrar.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleClaimPassword() {
    if (!claimUserName || !passwordValid) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: PlayerProfile }>(
        '/api/auth/claim-password',
        {
          method: 'POST',
          body: JSON.stringify({ name: claimUserName, password }),
        },
      );
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao ativar senha do primeiro acesso.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md mx-auto py-4 sm:py-10">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-emerald-700">
            QuadraLivre · Acesso ao Clube
          </p>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900">
            {mode === 'login' ? 'Entrar na Pelada' : 'Criar Novo Acesso'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            {pendingGroupLinkId
              ? 'Entre ou crie sua conta para preencher sua ficha e solicitar entrada nesta pelada.'
              : 'Use seu nome e uma senha livre de exatamente 6 caracteres (letras, números, acentos ou símbolos).'}
          </p>
        </div>

        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`min-h-[42px] rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            <LogIn className="w-4 h-4" />
            <span>Já tenho conta</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`min-h-[42px] rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mode === 'register'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Criar conta</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="auth-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Nome de acesso *
            </label>
            <input
              id="auth-name"
              type="text"
              required
              autoComplete="username"
              placeholder="ex: didi, mario ou seu nome"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setClaimUserName(null);
              }}
              className="w-full h-12 px-3.5 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="auth-password"
                className="text-xs font-medium text-slate-700"
              >
                Senha de 6 caracteres *
              </label>
              <span
                className={`text-[11px] font-mono font-bold tabular-nums ${
                  passwordValid
                    ? 'text-emerald-700'
                    : charCount > 6
                      ? 'text-red-700'
                      : 'text-slate-500'
                }`}
              >
                {charCount}/6 caracteres
              </span>
            </div>

            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                placeholder="Exatamente 6 caracteres livres"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-12 pl-10 pr-11 rounded-xl border border-slate-300 text-base sm:text-sm text-slate-900 font-mono"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="min-w-[44px] min-h-[44px] absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Aceita qualquer elemento: letras, números, acentos, símbolos e caracteres especiais.
            </p>
          </div>

          {claimUserName && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <p>
                  <strong>Primeiro acesso de {claimUserName}:</strong> este cadastro ainda não tem senha definida. Confirme para definir os 6 caracteres digitados como sua senha pessoal.
                </p>
              </div>
              <button
                type="button"
                disabled={busy || !passwordValid}
                onClick={handleClaimPassword}
                className="w-full min-h-[42px] rounded-xl bg-amber-700 active:bg-amber-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Ativando...' : 'Ativar esta senha e Entrar'}
              </button>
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

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-xl bg-emerald-700 active:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {busy
              ? 'Verificando...'
              : mode === 'register'
                ? 'Criar Conta e Preencher Ficha'
                : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}
