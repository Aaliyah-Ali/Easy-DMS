export interface PasswordRuleResult {
  id: 'minLength' | 'uppercase' | 'lowercase' | 'digit' | 'special';
  label: string;
  met: boolean;
}

export interface PasswordEvaluation {
  rules: PasswordRuleResult[];
  isValid: boolean;
}

const SPECIAL_CHAR_REGEX = /[^A-Za-z0-9\s]/;

export function evaluatePassword(password: string): PasswordEvaluation {
  const rules: PasswordRuleResult[] = [
    {
      id: 'minLength',
      label: 'Password must contain at least 8 characters.',
      met: password.length >= 8,
    },
    {
      id: 'uppercase',
      label: 'At least one uppercase letter is required.',
      met: /[A-Z]/.test(password),
    },
    {
      id: 'lowercase',
      label: 'At least one lowercase letter is required.',
      met: /[a-z]/.test(password),
    },
    {
      id: 'digit',
      label: 'At least one number is required.',
      met: /[0-9]/.test(password),
    },
    {
      id: 'special',
      label: 'At least one special character is required.',
      met: SPECIAL_CHAR_REGEX.test(password),
    },
  ];

  return {
    rules,
    isValid: rules.every((r) => r.met),
  };
}

export function isPasswordValid(password: string): boolean {
  return evaluatePassword(password).isValid;
}

export function getPasswordValidationError(password: string): string | null {
  if (!password) {
    return 'Please enter a password.';
  }
  const { rules } = evaluatePassword(password);
  const failed = rules.find((r) => !r.met);
  return failed ? failed.label : null;
}
