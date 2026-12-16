export const TOAST_TYPES = Object.freeze(['success', 'error', 'warning', 'info']);
export const DEFAULT_TOAST_DURATION = 4000;
export const MAX_TOAST_DURATION = 15000;

export function normalizeToast(message, type = 'info', duration = DEFAULT_TOAST_DURATION) {
  const normalizedMessage = message == null ? '' : String(message).trim();
  const normalizedType = TOAST_TYPES.includes(type) ? type : 'info';
  const requestedDuration = Number(duration);
  const normalizedDuration = Number.isFinite(requestedDuration)
    ? Math.min(MAX_TOAST_DURATION, Math.max(0, requestedDuration))
    : DEFAULT_TOAST_DURATION;

  return {
    message: normalizedMessage || 'Something went wrong.',
    type: normalizedType,
    duration: normalizedDuration
  };
}
