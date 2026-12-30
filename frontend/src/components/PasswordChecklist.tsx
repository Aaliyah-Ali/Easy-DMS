import React from 'react';
import { XCircle } from 'lucide-react';
import { evaluatePassword } from '../utils/passwordValidation';

interface PasswordChecklistProps {
  password: string;
  showValidation?: boolean;
  compact?: boolean;
}

export const PasswordChecklist: React.FC<PasswordChecklistProps> = ({
  password,
  showValidation = false,
  compact = false,
}) => {
  if (!showValidation && password.length === 0) {
    return null;
  }

  const { rules } = evaluatePassword(password);
  const missingRules = rules.filter((rule) => !rule.met);

  if (missingRules.length === 0) {
    return null;
  }

  return (
    <ul
      aria-live="polite"
      className={`mt-1.5 ${compact ? 'space-y-0.5' : 'space-y-1'}`}
    >
      {missingRules.map((rule) => (
        <li
          key={rule.id}
          className="flex items-start gap-1.5 text-[11px] sm:text-xs font-medium text-red-700 leading-snug"
        >
          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{rule.label}</span>
        </li>
      ))}
    </ul>
  );
};

interface PasswordMatchIndicatorProps {
  password: string;
  confirmPassword: string;
  showEmptyError?: boolean;
}

export const PasswordMatchIndicator: React.FC<PasswordMatchIndicatorProps> = ({
  password,
  confirmPassword,
  showEmptyError = false,
}) => {
  if (confirmPassword === password) {
    return null;
  }

  if (confirmPassword.length === 0 && !showEmptyError) {
    return null;
  }

  const message =
    confirmPassword.length === 0
      ? 'Please confirm your password.'
      : 'Passwords do not match.';

  return (
    <p
      aria-live="polite"
      className="mt-1.5 flex items-start gap-1.5 text-[11px] sm:text-xs font-medium text-red-700 leading-snug"
    >
      <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
};
