import React from 'react';
import { CheckCircle2, Circle, ShieldCheck } from 'lucide-react';
import { evaluatePasswordStrength } from '../lib/passwordPolicy.ts';

interface PasswordStrengthMeterProps {
  password: string;
}

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({ password }) => {
  const evalResult = evaluatePasswordStrength(password);
  const hasInput = password.length > 0;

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
    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3">
      <div className="space-y-2">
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
      </div>

      {/* Visual Password Requirements List */}
      <div className="border-t border-slate-200 pt-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            Password Requirements
          </span>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold ${
              evalResult.valid ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            {evalResult.valid && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
            <span>
              {evalResult.metCount}/{evalResult.rules.length} met
            </span>
          </span>
        </div>

        <ul
          aria-label="Password requirements list"
          className="grid grid-cols-1 sm:grid-cols-2 gap-1.5"
        >
          {evalResult.rules.map((rule) => {
            const itemClasses = rule.met
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-medium'
              : hasInput
                ? 'bg-white border-amber-200 text-slate-700'
                : 'bg-white border-slate-200 text-slate-500';

            return (
              <li
                key={rule.id}
                data-met={rule.met}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-[11px] transition-colors ${itemClasses}`}
              >
                {rule.met ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Circle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hasInput ? 'text-amber-400' : 'text-slate-300'
                    }`}
                  />
                )}
                <span className="leading-tight">
                  {rule.label}
                  <span className="sr-only">{rule.met ? ' (met)' : ' (required)'}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};
