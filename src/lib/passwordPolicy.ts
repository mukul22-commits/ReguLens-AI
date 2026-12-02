export interface PasswordRuleResult {
  id: 'min_length' | 'uppercase' | 'lowercase' | 'number' | 'special';
  label: string;
  met: boolean;
}

export interface PasswordStrengthEvaluation {
  rules: PasswordRuleResult[];
  metCount: number;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  valid: boolean;
  error: string | null;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthEvaluation {
  const rules: PasswordRuleResult[] = [
    { id: 'min_length', label: 'At least 8 characters', met: password.length >= 8 },
    { id: 'uppercase', label: 'At least 1 uppercase letter (A-Z)', met: /[A-Z]/.test(password) },
    { id: 'lowercase', label: 'At least 1 lowercase letter (a-z)', met: /[a-z]/.test(password) },
    { id: 'number', label: 'At least 1 number (0-9)', met: /[0-9]/.test(password) },
    { id: 'special', label: 'At least 1 special character (!@#$%^&*)', met: /[^A-Za-z0-9]/.test(password) },
  ];

  const metCount = rules.filter((r) => r.met).length;
  const valid = metCount === rules.length;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  let label: PasswordStrengthEvaluation['label'] = 'Empty';

  if (password.length > 0) {
    if (metCount <= 2) {
      score = 1;
      label = 'Weak';
    } else if (metCount === 3) {
      score = 2;
      label = 'Fair';
    } else if (metCount === 4) {
      score = 3;
      label = 'Good';
    } else {
      score = 4;
      label = 'Strong';
    }
  }

  const missing = rules.filter((r) => !r.met).map((r) => r.label.toLowerCase());
  const error = valid
    ? null
    : `Password must include: ${missing.join(', ')}.`;

  return { rules, metCount, score, label, valid, error };
}
