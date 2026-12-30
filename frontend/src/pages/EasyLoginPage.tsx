import React, { useEffect, useRef, useState } from 'react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  ShieldCheck,
  Briefcase,
  Building2,
  UserRound,
  Store,
  Calculator,
  Truck,
  Boxes,
  CheckCircle2,
  Loader2,
  ArrowLeft,
  Sparkles,
  UserPlus,
  UserRoundCheck,
  Phone,
  MapPin,
  Info,
  KeyRound,
} from 'lucide-react';
import { useDms } from '../context/DmsContext';
import { isPasswordValid } from '../utils/passwordValidation';
import { PasswordChecklist, PasswordMatchIndicator } from '../components/PasswordChecklist';
import { Button, inputCls } from '../components/ui';

const OPERATIONAL_ROLES_OVERVIEW: {
  num: string;
  name: string;
  description: string;
  icon: React.ElementType;
  iconWrap: string;
}[] = [
  {
    num: '01',
    name: 'Company Manager',
    description: 'Company operations.',
    icon: Briefcase,
    iconWrap: 'bg-blue-100 text-blue-800',
  },
  {
    num: '02',
    name: 'Distributor',
    description: 'Stock and orders.',
    icon: Building2,
    iconWrap: 'bg-emerald-100 text-emerald-800',
  },
  {
    num: '03',
    name: 'Salesman',
    description: 'Retailer order collection.',
    icon: UserRound,
    iconWrap: 'bg-amber-100 text-amber-800',
  },
  {
    num: '04',
    name: 'Retailer',
    description: 'Shop orders.',
    icon: Store,
    iconWrap: 'bg-purple-100 text-purple-800',
  },
  {
    num: '05',
    name: 'Accountant',
    description: 'Payments and accounts.',
    icon: Calculator,
    iconWrap: 'bg-teal-100 text-teal-800',
  },
  {
    num: '06',
    name: 'Delivery Staff',
    description: 'Delivery management.',
    icon: Truck,
    iconWrap: 'bg-orange-100 text-orange-800',
  },
];

export const EasyLoginPage: React.FC = () => {
  const {
    db,
    isRemoteApi,
    hasSuperAdmin,
    authView,
    openAuthView,
    isResetPasswordView,
    resetPasswordParams,
    openResetPasswordView,
    closeResetPasswordView,
    setupSuccessNotice,
    clearSetupSuccessNotice,
    registerInitialSuperAdmin,
    loginWithCredentials,
    requestPasswordReset,
    confirmPasswordReset,
  } = useDms();

  // Sign In form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Forgot Password UI state
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSubmittedEmail, setForgotSubmittedEmail] = useState<string | null>(null);
  const [isSendingForgot, setIsSendingForgot] = useState(false);

  // Reset Password UI state (/reset-password?uid=...&token=...)
  const [resetUid, setResetUid] = useState(() => resetPasswordParams?.uidb64 ?? '');
  const [resetToken, setResetToken] = useState(() => resetPasswordParams?.token ?? '');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showResetConfirmPassword, setShowResetConfirmPassword] = useState(false);
  const [resetPasswordTouched, setResetPasswordTouched] = useState(false);
  const [resetSubmitAttempted, setResetSubmitAttempted] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  // One-Time Super Admin Registration form state
  const [regName, setRegName] = useState('');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regContactNumber, setRegContactNumber] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [regPasswordTouched, setRegPasswordTouched] = useState(false);
  const [regSubmitAttempted, setRegSubmitAttempted] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);

  const timerRef = useRef<number | null>(null);
  const showingSetup = !isResetPasswordView && authView === 'setup' && !hasSuperAdmin;
  const hasUrlResetParams = Boolean(resetPasswordParams?.uidb64 && resetPasswordParams?.token);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const runLogin = async (targetEmail: string, targetPassword: string) => {
    if (isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const res = await loginWithCredentials(targetEmail, targetPassword, rememberMe);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'Unable to sign in. Please check your credentials.');
        setIsSubmitting(false);
      }
    } catch {
      setErrorMsg('Network error while signing in. Please try again.');
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearSetupSuccessNotice();
    runLogin(email, password);
  };

  const handleOpenForgotPassword = () => {
    setErrorMsg(null);
    clearSetupSuccessNotice();
    setForgotEmail(email.trim());
    setForgotError(null);
    setForgotSubmittedEmail(null);
    setShowForgotPassword(true);
  };

  const handleBackToSignIn = () => {
    setForgotError(null);
    setForgotSubmittedEmail(null);
    setShowForgotPassword(false);
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSendingForgot) return;
    const trimmed = forgotEmail.trim();
    if (!trimmed) {
      setForgotSubmittedEmail(null);
      setForgotError('Please enter your registered email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setForgotSubmittedEmail(null);
      setForgotError('Please enter a valid email address.');
      return;
    }
    setForgotError(null);
    setIsSendingForgot(true);
    try {
      const res = await requestPasswordReset(trimmed);
      setIsSendingForgot(false);
      if (!res.ok) {
        setForgotSubmittedEmail(null);
        setForgotError(res.error ?? 'Could not request password reset.');
        return;
      }
      setForgotSubmittedEmail(trimmed);
    } catch {
      setIsSendingForgot(false);
      setForgotSubmittedEmail(null);
      setForgotError('Network error while requesting password reset. Please try again.');
    }
  };

  const handleOpenResetTokenView = () => {
    setShowForgotPassword(false);
    setForgotError(null);
    setResetError(null);
    setResetPassword('');
    setResetConfirmPassword('');
    setResetPasswordTouched(false);
    setResetSubmitAttempted(false);
    openResetPasswordView();
  };

  const handleResetConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isResetting) return;
    setResetSubmitAttempted(true);
    const effectiveUid = (hasUrlResetParams ? resetPasswordParams?.uidb64 : resetUid) ?? '';
    const effectiveToken = (hasUrlResetParams ? resetPasswordParams?.token : resetToken) ?? '';
    if (!effectiveUid.trim() || !effectiveToken.trim()) {
      setResetError('Reset UID and token are required.');
      return;
    }
    if (!isPasswordValid(resetPassword) || resetPassword !== resetConfirmPassword) {
      setResetError(null);
      return;
    }

    setResetError(null);
    setIsResetting(true);
    try {
      const res = await confirmPasswordReset(effectiveUid, effectiveToken, resetPassword);
      setIsResetting(false);
      if (!res.ok) {
        setResetError(res.error ?? 'Could not reset password.');
        return;
      }
      setResetUid('');
      setResetToken('');
      setResetPassword('');
      setResetConfirmPassword('');
      setShowResetPassword(false);
      setShowResetConfirmPassword(false);
      setResetPasswordTouched(false);
      setResetSubmitAttempted(false);
    } catch {
      setIsResetting(false);
      setResetError('Network error while resetting password. Please try again.');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegistering) return;
    setRegSubmitAttempted(true);

    if (!isPasswordValid(regPassword) || regPassword !== regConfirmPassword) {
      setRegError(null);
      return;
    }

    setRegError(null);
    setIsRegistering(true);

    try {
      const res = await registerInitialSuperAdmin({
        name: regName,
        businessName: regBusinessName,
        email: regEmail,
        contactNumber: regContactNumber,
        password: regPassword,
        address: regAddress,
      });
      setIsRegistering(false);
      if (!res.ok) {
        setRegError(res.error ?? 'Could not create Super Admin account.');
        return;
      }
      setRegName('');
      setRegBusinessName('');
      setRegEmail('');
      setRegContactNumber('');
      setRegPassword('');
      setRegConfirmPassword('');
      setRegAddress('');
      setShowRegPassword(false);
      setShowRegConfirmPassword(false);
      setRegPasswordTouched(false);
      setRegSubmitAttempted(false);
      setErrorMsg(null);
    } catch {
      setIsRegistering(false);
      setRegError('Network error while creating company workspace. Please try again.');
    }
  };

  const authInputCls = `${inputCls} min-h-[38px] px-3 py-1.5 text-sm placeholder:text-sm`;
  const fieldLabelCls = 'block text-xs sm:text-[13px] font-semibold text-slate-800 mb-1';

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 flex flex-col justify-center pt-4 pb-6 sm:pt-6 sm:pb-8 lg:pt-9 lg:pb-10 px-3 sm:px-5">
      <div className="w-full lg:w-[92%] max-w-[1440px] mx-auto space-y-3.5 sm:space-y-4">
        {/* Main Split Rectangular Login Card (45:55 on Desktop, Compact & Identical Height Across Modes) */}
        <div className="bg-white border-2 border-slate-200 rounded-2xl shadow-card overflow-hidden grid grid-cols-1 lg:grid-cols-[45fr_55fr]">
          {/* Left Section — Green DMS Branding Panel */}
          <div className="bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 text-white p-5 sm:p-6 lg:p-7 lg:border-r lg:border-emerald-900/20 flex flex-col justify-between gap-4 relative overflow-hidden">
            {/* Subtle decorative elements */}
            <div
              aria-hidden="true"
              className="absolute -top-14 -right-14 w-40 h-40 rounded-full bg-white/10 pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="absolute -bottom-14 -left-14 w-44 h-44 rounded-full bg-white/5 pointer-events-none"
            />

            <div className="relative z-10 flex flex-wrap items-start justify-between gap-2.5">
              <div className="inline-flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 shadow-sm">
                  <Boxes className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-base sm:text-lg font-extrabold tracking-tight leading-snug">
                    Easy Distributor System (DMS)
                  </p>
                  <p className="text-xs text-emerald-100 mt-0.5 truncate max-w-[260px]">
                    {db.settings.company_name}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold tracking-wide uppercase">
                <Sparkles className="w-3 h-3" />
                {isRemoteApi ? 'Multi-Company SaaS' : 'Demo Environment'}
              </span>
            </div>

            <div className="relative z-10 space-y-2 my-auto py-1">
              <h1 className="text-xl sm:text-2xl font-extrabold leading-tight">
                Welcome to Distributor Management System
              </h1>
              <p className="text-xs sm:text-sm text-emerald-50/95 leading-relaxed max-w-lg">
                A unified platform to manage distribution, inventory, orders, sales and deliveries.
              </p>
            </div>

            <div className="relative z-10 grid grid-cols-2 gap-2 text-xs font-semibold">
              <div className="flex items-center gap-1.5 rounded-lg bg-white/10 border border-white/15 px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                <span>Orders &amp; Approvals</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg bg-white/10 border border-white/15 px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                <span>Batch &amp; FEFO Stock</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg bg-white/10 border border-white/15 px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                <span>GST Bills &amp; Payments</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg bg-white/10 border border-white/15 px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                <span>Barcode &amp; POD</span>
              </div>
            </div>
          </div>

          {/* Right Section — Fixed Top Alignment, Compact Identical Height & Standardized Typography Across Modes */}
          <div
            className={`bg-white p-5 sm:p-6 lg:px-8 lg:py-4 flex flex-col justify-start ${
              !hasSuperAdmin ? 'lg:min-h-[520px]' : 'lg:min-h-[410px]'
            }`}
          >
            {!hasSuperAdmin && !isResetPasswordView && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-slate-200 shrink-0 mb-3.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={showingSetup}
                  onClick={() => {
                    setErrorMsg(null);
                    setShowForgotPassword(false);
                    setForgotError(null);
                    setForgotSubmittedEmail(null);
                    openAuthView('setup');
                  }}
                  className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition ${
                    showingSetup
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                  Create Account
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!showingSetup}
                  onClick={() => {
                    setRegError(null);
                    setShowForgotPassword(false);
                    setForgotError(null);
                    setForgotSubmittedEmail(null);
                    clearSetupSuccessNotice();
                    openAuthView('login');
                  }}
                  className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition ${
                    !showingSetup
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LogIn className="w-4 h-4" />
                  Sign In
                </button>
              </div>
            )}

            {showingSetup ? (
              <div className="flex flex-col space-y-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-h-[28px]">
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight leading-tight">
                      Create Super Admin Account
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 whitespace-nowrap">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      One-Time Setup
                    </span>
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-600">
                    Register the initial Super Admin to configure roles, users, and system access.
                  </p>
                </div>

                {regError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl bg-red-50 border-2 border-red-200 px-3 py-2 text-xs sm:text-sm font-semibold text-red-900 shrink-0"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <span>{regError}</span>
                  </div>
                )}

                <form onSubmit={handleRegisterSubmit} noValidate className="flex flex-col gap-2.5">
                  {/* 1. Full Name (Full Width) */}
                  <label className="block">
                    <span className={fieldLabelCls}>
                      Full Name <span className="text-red-600">*</span>
                    </span>
                    <div className="relative">
                      <UserRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={regName}
                        disabled={isRegistering}
                        onChange={(e) => {
                          setRegName(e.target.value);
                          if (regError) setRegError(null);
                        }}
                        placeholder="e.g. Rajesh Kulkarni"
                        className={`${authInputCls} pl-9`}
                        required
                      />
                    </div>
                  </label>

                  {/* 2. Business Name + Email Address (Two Columns) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block">
                      <span className={fieldLabelCls}>
                        Business Name{' '}
                        {isRemoteApi ? (
                          <span className="text-red-600">*</span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-500">(Optional)</span>
                        )}
                      </span>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={regBusinessName}
                          disabled={isRegistering}
                          onChange={(e) => {
                            setRegBusinessName(e.target.value);
                            if (regError) setRegError(null);
                          }}
                          placeholder="e.g. BharatCare Distribution"
                          className={`${authInputCls} pl-9`}
                          required={isRemoteApi}
                        />
                      </div>
                    </label>

                    <label className="block">
                      <span className={fieldLabelCls}>
                        Email Address <span className="text-red-600">*</span>
                      </span>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="email"
                          value={regEmail}
                          disabled={isRegistering}
                          onChange={(e) => {
                            setRegEmail(e.target.value);
                            if (regError) setRegError(null);
                          }}
                          placeholder="admin@company.com"
                          className={`${authInputCls} pl-9`}
                          required
                        />
                      </div>
                    </label>
                  </div>

                  {/* 3. Contact Number + Location / Address (Two Columns) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block">
                      <span className={fieldLabelCls}>
                        Contact Number <span className="text-red-600">*</span>
                      </span>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="tel"
                          value={regContactNumber}
                          disabled={isRegistering}
                          onChange={(e) => {
                            setRegContactNumber(e.target.value);
                            if (regError) setRegError(null);
                          }}
                          placeholder="e.g. 9820000001"
                          className={`${authInputCls} pl-9`}
                          required
                        />
                      </div>
                    </label>

                    <label className="block">
                      <span className={fieldLabelCls}>
                        Location / Address <span className="text-[11px] font-medium text-slate-500">(Optional)</span>
                      </span>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={regAddress}
                          disabled={isRegistering}
                          onChange={(e) => setRegAddress(e.target.value)}
                          placeholder="e.g. Plot 12, MIDC, Pune"
                          className={`${authInputCls} pl-9`}
                        />
                      </div>
                    </label>
                  </div>

                  {/* 4. Password + Confirm Password (Two Columns) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                    <div>
                      <label className="block">
                        <span className={fieldLabelCls}>
                          Password <span className="text-red-600">*</span>
                        </span>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type={showRegPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={regPassword}
                            disabled={isRegistering}
                            onChange={(e) => {
                              setRegPasswordTouched(true);
                              setRegPassword(e.target.value);
                              if (regError) setRegError(null);
                            }}
                            placeholder="Enter password"
                            className={`${authInputCls} pl-9 pr-9`}
                            required
                          />
                          <button
                            type="button"
                            disabled={isRegistering}
                            onClick={() => setShowRegPassword((v) => !v)}
                            aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                          >
                            {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </label>
                      <PasswordChecklist
                        password={regPassword}
                        showValidation={regPasswordTouched || regSubmitAttempted}
                        compact
                      />
                    </div>

                    <div>
                      <label className="block">
                        <span className={fieldLabelCls}>
                          Confirm Password <span className="text-red-600">*</span>
                        </span>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type={showRegConfirmPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={regConfirmPassword}
                            disabled={isRegistering}
                            onChange={(e) => {
                              setRegConfirmPassword(e.target.value);
                              if (regError) setRegError(null);
                            }}
                            placeholder="Re-enter password"
                            className={`${authInputCls} pl-9 pr-9`}
                            required
                          />
                          <button
                            type="button"
                            disabled={isRegistering}
                            onClick={() => setShowRegConfirmPassword((v) => !v)}
                            aria-label={showRegConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                          >
                            {showRegConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </label>
                      <PasswordMatchIndicator
                        password={regPassword}
                        confirmPassword={regConfirmPassword}
                        showEmptyError={regSubmitAttempted}
                      />
                    </div>
                  </div>

                  {/* 5. Create Super Admin Account Button */}
                  <Button
                    type="submit"
                    variant="success"
                    className="w-full min-h-[42px] py-2 text-sm sm:text-base font-bold shadow-sm mt-0.5"
                    disabled={isRegistering}
                  >
                    {isRegistering ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Creating Account...
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" />
                        Create Super Admin Account
                      </>
                    )}
                  </Button>
                </form>
              </div>
            ) : isResetPasswordView ? (
              <div className="flex flex-col space-y-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-h-[28px]">
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight leading-tight">
                      Reset Password
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setResetError(null);
                        setResetPassword('');
                        setResetConfirmPassword('');
                        closeResetPasswordView();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      Back to Sign In
                    </button>
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-600">
                    Choose a strong new password for your Easy DMS account.
                  </p>
                </div>

                {!isRemoteApi && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-xl bg-amber-50 border-2 border-amber-300 px-3 py-2 text-xs text-amber-950"
                  >
                    <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      Password reset token confirmation requires backend server mode. Password validation rules are active below.
                    </span>
                  </div>
                )}

                {hasUrlResetParams && (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Reset link parameters detected from URL.</span>
                  </div>
                )}

                {resetError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl bg-red-50 border-2 border-red-200 px-3 py-2 text-xs sm:text-sm font-semibold text-red-900"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}

                <form onSubmit={handleResetConfirmSubmit} noValidate className="flex flex-col gap-2.5">
                  {!hasUrlResetParams && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className={fieldLabelCls}>
                          Reset UID <span className="text-red-600">*</span>
                        </span>
                        <input
                          type="text"
                          value={resetUid}
                          disabled={isResetting}
                          onChange={(e) => {
                            setResetUid(e.target.value);
                            if (resetError) setResetError(null);
                          }}
                          placeholder="Paste UID from reset link"
                          className={authInputCls}
                          required
                        />
                      </label>
                      <label className="block">
                        <span className={fieldLabelCls}>
                          Reset Token <span className="text-red-600">*</span>
                        </span>
                        <input
                          type="text"
                          value={resetToken}
                          disabled={isResetting}
                          onChange={(e) => {
                            setResetToken(e.target.value);
                            if (resetError) setResetError(null);
                          }}
                          placeholder="Paste token from reset link"
                          className={authInputCls}
                          required
                        />
                      </label>
                    </div>
                  )}

                  <div>
                    <label className="block">
                      <span className={fieldLabelCls}>
                        New Password <span className="text-red-600">*</span>
                      </span>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showResetPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetPassword}
                          disabled={isResetting}
                          onChange={(e) => {
                            setResetPasswordTouched(true);
                            setResetPassword(e.target.value);
                            if (resetError) setResetError(null);
                          }}
                          placeholder="Enter new password"
                          className={`${authInputCls} pl-9 pr-9`}
                          required
                        />
                        <button
                          type="button"
                          disabled={isResetting}
                          onClick={() => setShowResetPassword((v) => !v)}
                          aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                        >
                          {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </label>
                    <PasswordChecklist
                      password={resetPassword}
                      showValidation={resetPasswordTouched || resetSubmitAttempted}
                    />
                  </div>

                  <div>
                    <label className="block">
                      <span className={fieldLabelCls}>
                        Confirm New Password <span className="text-red-600">*</span>
                      </span>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showResetConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetConfirmPassword}
                          disabled={isResetting}
                          onChange={(e) => {
                            setResetConfirmPassword(e.target.value);
                            if (resetError) setResetError(null);
                          }}
                          placeholder="Re-enter new password"
                          className={`${authInputCls} pl-9 pr-9`}
                          required
                        />
                        <button
                          type="button"
                          disabled={isResetting}
                          onClick={() => setShowResetConfirmPassword((v) => !v)}
                          aria-label={showResetConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                        >
                          {showResetConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </label>
                    <PasswordMatchIndicator
                      password={resetPassword}
                      confirmPassword={resetConfirmPassword}
                      showEmptyError={resetSubmitAttempted}
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="success"
                    className="w-full min-h-[42px] py-2 text-sm sm:text-base font-bold shadow-sm mt-0.5"
                    disabled={isResetting}
                  >
                    {isResetting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Resetting Password...
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        Reset Password
                      </>
                    )}
                  </Button>
                </form>
              </div>
            ) : showForgotPassword ? (
              <div className="flex flex-col space-y-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-h-[28px]">
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight leading-tight">
                      Forgot Password
                    </h2>
                    <button
                      type="button"
                      onClick={handleBackToSignIn}
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      Back to Sign In
                    </button>
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-600">
                    Enter your registered email address to request a password reset.
                  </p>
                </div>

                {forgotError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl bg-red-50 border-2 border-red-200 px-3 py-2 text-xs sm:text-sm font-semibold text-red-900"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <span>{forgotError}</span>
                  </div>
                )}

                {forgotSubmittedEmail && (
                  isRemoteApi ? (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl bg-emerald-50 border-2 border-emerald-300 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-950"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">Reset Instructions Requested</p>
                        <p className="text-xs leading-relaxed text-emerald-900">
                          If an active account exists for <span className="font-semibold">{forgotSubmittedEmail}</span>, password reset instructions have been sent. Reset links expire in 15 minutes.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl bg-amber-50 border-2 border-amber-300 px-3.5 py-2.5 text-xs sm:text-sm text-amber-950"
                    >
                      <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">Backend &amp; Email Integration Required</p>
                        <p className="text-xs leading-relaxed text-amber-900">
                          No reset email was sent for <span className="font-semibold">{forgotSubmittedEmail}</span>.
                          Password reset requires backend authentication and email delivery integration, which is not connected in this frontend-only demo.
                        </p>
                      </div>
                    </div>
                  )
                )}

                <form onSubmit={handleForgotSubmit} noValidate className="flex flex-col gap-3">
                  <label className="block">
                    <span className={fieldLabelCls}>
                      Registered Email Address <span className="text-red-600">*</span>
                    </span>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        autoComplete="email"
                        value={forgotEmail}
                        disabled={isSendingForgot}
                        onChange={(e) => {
                          setForgotEmail(e.target.value);
                          if (forgotError) setForgotError(null);
                          if (forgotSubmittedEmail) setForgotSubmittedEmail(null);
                        }}
                        placeholder="Enter your registered email address"
                        className={`${authInputCls} pl-9`}
                        required
                      />
                    </div>
                  </label>

                  <Button
                    type="submit"
                    variant="success"
                    disabled={isSendingForgot}
                    className="w-full min-h-[42px] py-2 text-sm sm:text-base font-bold shadow-sm"
                  >
                    {isSendingForgot ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Sending Reset Link...
                      </>
                    ) : (
                      'Request Password Reset'
                    )}
                  </Button>

                  <div className="pt-0.5 flex flex-wrap items-center justify-center gap-4">
                    <button
                      type="button"
                      onClick={handleOpenResetTokenView}
                      className="text-xs sm:text-sm font-semibold text-emerald-700 hover:text-emerald-800 hover:underline"
                    >
                      Already have a reset token?
                    </button>
                    <button
                      type="button"
                      onClick={handleBackToSignIn}
                      className="inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      Return to Sign In
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <div className="flex flex-col space-y-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 min-h-[28px]">
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight leading-tight">
                      Sign In
                    </h2>
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-600">
                    Enter your email address and password to open your assigned dashboard.
                  </p>
                </div>

                {setupSuccessNotice && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl bg-emerald-50 border-2 border-emerald-300 px-3 py-2 text-xs sm:text-sm font-semibold text-emerald-900"
                  >
                    <UserRoundCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{setupSuccessNotice}</span>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl bg-red-50 border-2 border-red-200 px-3 py-2 text-xs sm:text-sm font-semibold text-red-900"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
                  <label className="block">
                    <span className={fieldLabelCls}>Email Address</span>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        autoComplete="email"
                        value={email}
                        disabled={isSubmitting}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="Enter your email address"
                        className={`${authInputCls} pl-9`}
                        required
                      />
                    </div>
                  </label>

                  <div>
                    <label className="block">
                      <span className={fieldLabelCls}>Password</span>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          disabled={isSubmitting}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (errorMsg) setErrorMsg(null);
                          }}
                          placeholder="Enter your password"
                          className={`${authInputCls} pl-9 pr-20`}
                          required
                        />
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                        >
                          {showPassword ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" />
                              Hide
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5" />
                              Show
                            </>
                          )}
                        </button>
                      </div>
                    </label>
                    <div className="flex justify-end mt-1">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={handleOpenForgotPassword}
                        className="text-xs sm:text-[13px] font-semibold text-emerald-700 hover:text-emerald-800 hover:underline disabled:opacity-50"
                      >
                        Forgot Password?
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 font-medium cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        disabled={isSubmitting}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded accent-emerald-700"
                      />
                      Remember Me
                    </label>
                    <span className="text-xs text-slate-500">Auto-redirects by assigned role</span>
                  </div>

                  <Button
                    type="submit"
                    variant="success"
                    className="w-full min-h-[42px] py-2 text-sm sm:text-base font-bold shadow-sm"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      <>
                        <LogIn className="w-4 h-4" />
                        Login
                      </>
                    )}
                  </Button>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* Super Admin Identity + Direct Six Operational Roles Grid (Visible Before Setup Completes) */}
        {!hasSuperAdmin && (
          <section
            aria-labelledby="super-admin-identity-heading"
            className="bg-white border-2 border-slate-200 rounded-2xl p-3.5 sm:p-4 pb-4 sm:pb-5 space-y-2.5 mb-2"
          >
            {/* Super Admin Highlighted Identity Section */}
            <div className="rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50/70 border border-emerald-300 px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="super-admin-identity-heading" className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                      Super Admin
                    </h2>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-700 text-white text-[10px] font-bold tracking-wide uppercase">
                      Administrator
                    </span>
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-700 leading-snug">
                    Manages all six operational roles from the administrator dashboard.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-emerald-800 bg-white/90 border border-emerald-200 rounded-lg px-2.5 py-0.5 self-start sm:self-center shrink-0">
                Top-Level System Control
              </span>
            </div>

            {/* Direct Six Operational Roles Responsive Grid (3 cols Desktop, 2 cols Tablet, 1 col Mobile) */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {OPERATIONAL_ROLES_OVERVIEW.map((role) => {
                const Icon = role.icon;
                return (
                  <div
                    key={role.num}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 flex items-center gap-2.5 h-full"
                  >
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${role.iconWrap}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900 leading-tight">
                        {role.name}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                        {role.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

      </div>
    </div>
  );
};
