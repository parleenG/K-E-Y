import React from 'react';

/**
 * Toast - A single toast notification display component.
 * Uses Tailwind CSS for styling with a professional light slate/blue palette.
 */
export function Toast({ message, type = 'info', duration = 4000, onClose }) {
  return (
    <div
      className={`pointer-events-auto p-4 rounded-lg shadow-lg border text-sm flex items-center justify-between transition-all transform translate-y-0 opacity-100 ${
        type === 'success'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : type === 'error'
          ? 'bg-rose-50 border-rose-200 text-rose-800'
          : type === 'warning'
          ? 'bg-amber-50 border-amber-200 text-amber-800'
          : 'bg-slate-900 border-slate-800 text-white'
      }`}
    >
      <span>{message}</span>
      {onClose && (
        <button
          onClick={onClose}
          className="ml-4 opacity-60 hover:opacity-100 font-bold"
        >
          ×
        </button>
      )}
    </div>
  );
}

/**
 * ToastList - Renders a list of toasts from context.
 * Uses fixed positioning at bottom-right with proper z-index.
 */
export function ToastList({ toasts }) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col space-y-2 max-w-sm w-full pointer-events-none">
      {toasts.map((toast) => (
        <Toast
          key={toast.id}
          message={toast.message}
          type={toast.type}
          onClose={() => toast.onClose?.()}
        />
      ))}
    </div>
  );
}