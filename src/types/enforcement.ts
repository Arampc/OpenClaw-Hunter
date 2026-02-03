/**
 * Enforcement action types for OpenClaw removal.
 */

export type EnforcementActionType =
  | 'kill-process'
  | 'stop-service'
  | 'remove-file'
  | 'remove-dir'
  | 'docker-rm';

export type EnforcementActionStatus =
  | 'pending'
  | 'success'
  | 'failed'
  | 'skipped';

export interface EnforcementAction {
  type: EnforcementActionType;
  target: string;
  status: EnforcementActionStatus;
  error?: string;
  dryRun: boolean;
}

export interface EnforcementResult {
  actions: EnforcementAction[];
  summary: EnforcementSummary;
}

export interface EnforcementSummary {
  total: number;
  success: number;
  failed: number;
  skipped: number;
}

export interface EnforceOptions {
  kill?: boolean;
  stopService?: boolean;
  removeCli?: boolean;
  removeApp?: boolean;
  removeConfig?: boolean;
  all?: boolean;
  dryRun?: boolean;
  force?: boolean;
}
