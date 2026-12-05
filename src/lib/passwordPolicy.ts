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

function secureRandomIndex(max: number): number {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Cryptographic random number generator is unavailable.');
  }
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  while (true) {
    cryptoObj.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % max;
    }
  }
}

export function generateClientSecurePassword(length = 16): string {
  const effectiveLength = Math.max(12, length);
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[secureRandomIndex(upper.length)],
    lower[secureRandomIndex(lower.length)],
    digits[secureRandomIndex(digits.length)],
    symbols[secureRandomIndex(symbols.length)],
  ];

  for (let i = chars.length; i < effectiveLength; i++) {
    chars.push(all[secureRandomIndex(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}
