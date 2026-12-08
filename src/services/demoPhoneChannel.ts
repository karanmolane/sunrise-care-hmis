/**
 * Demo-only in-memory simulated Supervisor Phone SMS inbox.
 *
 * Security boundary:
 * - Held strictly in JS memory (never written to localStorage, sessionStorage, URLs, API responses, or audit logs).
 * - Cleared on demo reset.
 * - UI route /demo-phone is restricted strictly to the ADMIN role.
 */

export interface DemoSupervisorSms {
  id: string;
  challengeId: string;
  code: string;
  requestedBy: string;
  reason: string;
  receivedAt: string;
  expiresAt: string;
}

const inbox: DemoSupervisorSms[] = [];

export function pushDemoSupervisorSms(msg: DemoSupervisorSms): void {
  inbox.unshift(msg);
  if (inbox.length > 20) inbox.length = 20;
}

export function listDemoSupervisorSms(isAdmin: boolean): DemoSupervisorSms[] {
  if (!isAdmin) {
    throw new Error('403 Forbidden: Demo supervisor phone is accessible to ADMIN only.');
  }
  return inbox.map((m) => ({ ...m }));
}

export function clearDemoSupervisorSms(): void {
  inbox.length = 0;
}

/** Used strictly by automated Vitest tests to read the out-of-band simulated SMS */
export function _getLatestCodeForTests(challengeId: string): string | undefined {
  return inbox.find((m) => m.challengeId === challengeId)?.code;
}
