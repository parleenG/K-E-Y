import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { normalizeToast } from '../lib/toast.js';

const ToastContext = createContext(null);
const MAX_VISIBLE_TOASTS = 4;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const visibleToasts = useRef([]);
  const nextId = useRef(0);
  const timers = useRef(new Map());

  const removeToast = useCallback((id) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    const next = visibleToasts.current.filter((toast) => toast.id !== id);
    visibleToasts.current = next;
    setToasts(next);
  }, []);

  const addToast = useCallback((message, type = 'info', duration = 4000) => {
    const normalized = normalizeToast(message, type, duration);
    const toast = { id: ++nextId.current, ...normalized };
    const next = [...visibleToasts.current, toast].slice(-MAX_VISIBLE_TOASTS);
    const retainedIds = new Set(next.map((item) => item.id));

    for (const previous of visibleToasts.current) {
      if (!retainedIds.has(previous.id)) {
        const timer = timers.current.get(previous.id);
        if (timer) clearTimeout(timer);
        timers.current.delete(previous.id);
      }
    }

    visibleToasts.current = next;
    setToasts(next);

    if (toast.duration > 0) {
      const timer = setTimeout(() => removeToast(toast.id), toast.duration);
      timers.current.set(toast.id, timer);
    }

    return toast.id;
  }, [removeToast]);

  useEffect(() => () => {
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
    visibleToasts.current = [];
  }, []);

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      <div
        className="key-toast-viewport pointer-events-none fixed bottom-4 left-4 right-4 z-50 mx-auto flex w-auto max-w-sm flex-col gap-2 sm:left-auto sm:right-4 sm:mx-0 sm:w-96"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
            className={`pointer-events-auto flex min-w-0 items-start justify-between gap-3 rounded-lg border p-4 text-sm shadow-lg ${
              toast.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : toast.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : toast.type === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-slate-700 bg-slate-900 text-white'
            }`}
          >
            <span className="min-w-0 break-words">{toast.message}</span>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded px-1 font-semibold opacity-70 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
