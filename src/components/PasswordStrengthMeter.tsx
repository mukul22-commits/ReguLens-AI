import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { evaluatePasswordStrength } from '../lib/passwordPolicy.ts';

interface PasswordStrengthMeterProps {
  password: string;
}

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({ password }) => {
  const evalResult = evaluatePasswordStrength(password);

  const segmentColors: Record<number, string> = {
    1: 'bg-red-500',
    2: 'bg-amber-500',
    3: 'bg-sky-600',
    4: 'bg-emerald-600',
  };

  const labelColors: Record<typeof evalResult.label, string> = {
    Empty: 'text-slate-400',
    Weak: 'text-red-700',
    Fair: 'text-amber-700',
    Good: 'text-sky-700',
    Strong: 'text-emerald-700',
  };

  return (
    <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-700">Password Strength</span>
        <span className={`font-semibold font-mono ${labelColors[evalResult.label]}`}>
          {evalResult.label === 'Empty' ? 'Not entered' : evalResult.label}
        </span>
      </div>

      {/* 4-segment visual strength bar */}
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => {
          const active = evalResult.score >= step;
          return (
            <div
              key={step}
              className={`h-1.5 rounded-full transition-colors ${
                active ? segmentColors[evalResult.score] : 'bg-slate-200'
              }`}
            />
          );
        })}
      </div>

      {/* Real-time requirements checklist */}
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
        {evalResult.rules.map((rule) => (
          <li
            key={rule.id}
            className={`flex items-center gap-1.5 text-[11px] ${
              rule.met ? 'text-emerald-700 font-medium' : 'text-slate-500'
            }`}
          >
            {rule.met ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <Circle className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
