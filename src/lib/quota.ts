/** Dispatches the global quota warning banner event when Google Maps quota is hit. */
export function notifyQuotaExceeded(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

/** Checks SDK errors or HTTP statuses for Google Maps quota/rate-limit signals. */
export function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object'
        ? JSON.stringify(err)
        : String(err);

  return (
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('OverQuotaMapError') ||
    text.includes('QuotaExceededError') ||
    /\b429\b/.test(text)
  );
}

/** Checks an error and emits the global quota event if it indicates quota exhaustion. */
export function handleMapsErrorForQuota(err: unknown): boolean {
  if (isQuotaError(err)) {
    notifyQuotaExceeded();
    return true;
  }
  return false;
}
