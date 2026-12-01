import { Minus, Plus } from 'lucide-react';
import type { SkillRatings } from '../types';
import { PLAYER_SKILL_FIELDS } from '../utils/sportConfig';

interface SkillSlidersInputProps {
  values: SkillRatings;
  onChange: (next: SkillRatings) => void;
  disabled?: boolean;
  accent?: 'emerald' | 'slate';
}

export function SkillSlidersInput({
  values,
  onChange,
  disabled = false,
  accent = 'emerald',
}: SkillSlidersInputProps) {
  function updateSkill(key: keyof SkillRatings, rawValue: number) {
    if (disabled) return;
    const clamped = Math.max(1, Math.min(10, Math.round(rawValue)));
    onChange({
      ...values,
      [key]: clamped,
    });
  }

  return (
    <div className="space-y-3">
      {PLAYER_SKILL_FIELDS.map(({ key, label }) => {
        const val = values[key];
        return (
          <div key={key} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">{label}</span>
              <span
                className={`font-mono tabular-nums font-bold ${
                  accent === 'emerald' ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {val}/10
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={`Diminuir ${label}`}
                disabled={disabled || val <= 1}
                onClick={() => updateSkill(key, val - 1)}
                className="min-w-[42px] min-h-[42px] rounded-lg border border-slate-300 bg-white active:bg-slate-100 text-slate-800 inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Minus className="w-4 h-4" />
              </button>

              <input
                type="range"
                min={1}
                max={10}
                step={1}
                disabled={disabled}
                aria-label={label}
                value={val}
                onChange={(e) => updateSkill(key, Number(e.target.value))}
                className={`flex-1 h-2 cursor-pointer disabled:cursor-not-allowed ${
                  accent === 'emerald' ? 'accent-emerald-700' : 'accent-slate-800'
                }`}
              />

              <button
                type="button"
                aria-label={`Aumentar ${label}`}
                disabled={disabled || val >= 10}
                onClick={() => updateSkill(key, val + 1)}
                className="min-w-[42px] min-h-[42px] rounded-lg border border-slate-300 bg-white active:bg-slate-100 text-slate-800 inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
