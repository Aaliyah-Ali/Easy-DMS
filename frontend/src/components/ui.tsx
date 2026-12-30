import React from 'react';
import { CheckCircle2, Clock, Truck, XCircle, AlertTriangle, X } from 'lucide-react';

/**
 * Simple, high-contrast, layman-friendly UI building blocks.
 * Mobile-first: minimum 16px text, big 44-54px buttons, bottom-sheet modals on phone.
 */

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4 mb-4">
    <div className="min-w-0">
      <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
        {title}
      </h1>
      {subtitle && <p className="text-sm text-slate-600 mt-0.5 leading-snug">{subtitle}</p>}
    </div>
    {action && <div className="w-full sm:w-auto shrink-0 [&>button]:w-full sm:[&>button]:w-auto">{action}</div>}
  </div>
);

export const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div className={`bg-white border-2 border-slate-200 rounded-xl p-3.5 sm:p-4 ${className}`}>
    {children}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'slate' | 'blue' | 'green' | 'amber' | 'red';
  icon?: React.ReactNode;
}> = ({ label, value, hint, tone = 'slate', icon }) => {
  const tones = {
    slate: 'bg-white border-slate-200 text-slate-900',
    blue: 'bg-blue-50 border-blue-200 text-blue-950',
    green: 'bg-emerald-50 border-emerald-200 text-emerald-950',
    amber: 'bg-amber-50 border-amber-200 text-amber-950',
    red: 'bg-red-50 border-red-200 text-red-950',
  };
  return (
    <div className={`rounded-xl border-2 p-3 sm:p-4 ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold opacity-80 leading-snug">{label}</p>
        {icon && <div className="opacity-75 shrink-0">{icon}</div>}
      </div>
      <p className="text-xl sm:text-2xl font-bold mt-1 tabular-nums leading-tight break-words">
        {value}
      </p>
      {hint && <p className="text-xs sm:text-sm opacity-75 mt-0.5 leading-snug">{hint}</p>}
    </div>
  );
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'success' | 'danger' | 'outline' | 'warning';
    size?: 'md' | 'lg';
  }
> = ({ variant = 'primary', size = 'md', className = '', children, ...props }) => {
  const styles = {
    primary: 'bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white border-blue-700',
    success: 'bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white border-emerald-700',
    danger: 'bg-red-600 hover:bg-red-700 active:bg-red-800 text-white border-red-600',
    warning: 'bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-slate-950 border-amber-500',
    outline: 'bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-900 border-slate-300',
  };
  const sizes = {
    md: 'min-h-[40px] px-4 py-2 text-sm',
    lg: 'min-h-[46px] px-5 py-2.5 text-sm sm:text-base',
  };
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold rounded-xl border-2 transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ${styles[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = status.toLowerCase();
  let cls = 'bg-slate-100 text-slate-800 border-slate-300';
  let Icon = Clock;

  if (['active', 'paid', 'approved', 'received', 'delivered', 'connected'].includes(s)) {
    cls = 'bg-emerald-100 text-emerald-900 border-emerald-300';
    Icon = CheckCircle2;
  } else if (['dispatched', 'out for delivery', 'ready'].includes(s)) {
    cls = 'bg-blue-100 text-blue-900 border-blue-300';
    Icon = Truck;
  } else if (['pending', 'submitted', 'partial', 'draft', 'planned'].includes(s)) {
    cls = 'bg-amber-100 text-amber-900 border-amber-300';
    Icon = Clock;
  } else if (['rejected', 'blocked', 'failed', 'unpaid', 'cancelled', 'inactive', 'suspended'].includes(s)) {
    cls = 'bg-red-100 text-red-900 border-red-300';
    Icon = XCircle;
  } else if (['low stock', 'near expiry'].includes(s)) {
    cls = 'bg-orange-100 text-orange-900 border-orange-300';
    Icon = AlertTriangle;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs sm:text-sm font-semibold whitespace-nowrap ${cls}`}
    >
      <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
      {status}
    </span>
  );
};

/** Visual 1-2-3-4 stepper so even non-technical users see where an order is */
export const OrderSteps: React.FC<{ type: 'P' | 'S'; status: string }> = ({ type, status }) => {
  const steps =
    type === 'P'
      ? ['1. Sent', '2. Approved', '3. On Way', '4. Received']
      : ['1. Ordered', '2. Billed', '3. On Way', '4. Delivered'];

  let current = 0;
  if (status === 'Submitted' || status === 'Draft') current = 1;
  else if (status === 'Approved') current = 2;
  else if (status === 'Dispatched') current = 3;
  else if (status === 'Received' || status === 'Delivered') current = 4;
  else if (status === 'Rejected' || status === 'Cancelled') {
    return (
      <p className="text-sm font-semibold text-red-700 mt-2">
        This order was stopped ({status}).
      </p>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
      {steps.map((label, idx) => {
        const done = idx + 1 <= current;
        return (
          <div
            key={label}
            className={`px-2 py-1.5 rounded-lg text-center text-xs sm:text-sm font-semibold border ${
              done
                ? 'bg-emerald-100 border-emerald-300 text-emerald-900'
                : 'bg-slate-50 border-slate-200 text-slate-400'
            }`}
          >
            {label}
          </div>
        );
      })}
    </div>
  );
};

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="block text-sm font-semibold text-slate-800 mb-1">{label}</span>
    {children}
  </label>
);

export const inputCls =
  'w-full min-h-[42px] px-3.5 py-2 text-sm sm:text-base bg-white border-2 border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100';

export const EmptyState: React.FC<{ message: string }> = ({ message }) => (
  <div className="bg-slate-50 border-2 border-dashed border-slate-300 rounded-xl p-5 sm:p-6 text-center text-sm font-medium text-slate-600">
    {message}
  </div>
);

/** Bottom-sheet on phone, centered dialog on laptop/tablet */
export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, title, onClose, maxWidthClass = 'sm:max-w-xl', children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`bg-white rounded-t-3xl sm:rounded-2xl border-t-2 sm:border-2 border-slate-200 w-full ${maxWidthClass} max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 shrink-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl border-2 border-slate-200 hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-700 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto scroll-touch p-4 pb-6 sm:pb-5 pb-safe">{children}</div>
      </div>
    </div>
  );
};
