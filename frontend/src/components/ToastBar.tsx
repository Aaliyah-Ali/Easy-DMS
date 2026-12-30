import React from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { useDms } from '../context/DmsContext';

export const ToastBar: React.FC = () => {
  const { toast } = useDms();
  if (!toast) return null;

  const isOk = toast.type === 'ok';
  return (
    <div className="fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-md pointer-events-none no-print">
      <div
        className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl border-2 shadow-xl text-sm sm:text-base font-bold ${
          isOk
            ? 'bg-emerald-700 border-emerald-800 text-white'
            : 'bg-red-700 border-red-800 text-white'
        }`}
      >
        {isOk ? (
          <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
        ) : (
          <AlertCircle className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
        )}
        <span className="leading-snug">{toast.text}</span>
      </div>
    </div>
  );
};
