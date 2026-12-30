import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, Lock } from 'lucide-react';
import { useDms } from '../context/DmsContext';
import { isPasswordValid } from '../utils/passwordValidation';
import { PasswordChecklist, PasswordMatchIndicator } from './PasswordChecklist';
import { Button, Field, inputCls, Modal } from './ui';

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ open, onClose }) => {
  const { changePassword } = useDms();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [newPasswordTouched, setNewPasswordTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setNewPasswordTouched(false);
    setSubmitAttempted(false);
    setErrorMsg(null);
    setIsSubmitting(false);
  };

  const handleClose = () => {
    if (isSubmitting) return;
    resetForm();
    onClose();
  };

  const sameAsCurrent = Boolean(currentPassword && newPassword && newPassword === currentPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitAttempted(true);

    if (!currentPassword) {
      setErrorMsg('Please enter your current password.');
      return;
    }
    if (!isPasswordValid(newPassword)) {
      setErrorMsg(null);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg(null);
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg('New password must be different from your current password.');
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      setIsSubmitting(false);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'Could not change password.');
        return;
      }
      resetForm();
      onClose();
    } catch {
      setIsSubmitting(false);
      setErrorMsg('Network error while changing password. Please try again.');
    }
  };

  return (
    <Modal open={open} title="Change Password" onClose={handleClose} maxWidthClass="sm:max-w-lg">
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-red-50 border-2 border-red-200 px-3 py-2 text-xs sm:text-sm font-semibold text-red-900"
          >
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <Field label="Current Password *">
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={showCurrent ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              disabled={isSubmitting}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Enter current password"
              className={`${inputCls} pl-9 pr-10`}
              required
            />
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setShowCurrent((v) => !v)}
              aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
            >
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </Field>

        <div>
          <Field label="New Password *">
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                disabled={isSubmitting}
                onChange={(e) => {
                  setNewPasswordTouched(true);
                  setNewPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Enter new password"
                className={`${inputCls} pl-9 pr-10`}
                required
              />
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? 'Hide new password' : 'Show new password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </Field>
          {sameAsCurrent && (
            <p className="mt-1 text-xs font-medium text-red-700">
              New password must be different from your current password.
            </p>
          )}
          <PasswordChecklist
            password={newPassword}
            showValidation={newPasswordTouched || submitAttempted}
          />
        </div>

        <div>
          <Field label="Confirm New Password *">
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmNewPassword}
                disabled={isSubmitting}
                onChange={(e) => {
                  setConfirmNewPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Re-enter new password"
                className={`${inputCls} pl-9 pr-10`}
                required
              />
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </Field>
          <PasswordMatchIndicator
            password={newPassword}
            confirmPassword={confirmNewPassword}
            showEmptyError={submitAttempted}
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={handleClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="success" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Updating...
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                Update Password
              </>
            )}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
