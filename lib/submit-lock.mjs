/** Client double-submit guard. The second click is ignored until the in-flight request finishes. */
export function acquireSubmitLock(lock) {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function releaseSubmitLock(lock) {
  lock.current = false;
}
