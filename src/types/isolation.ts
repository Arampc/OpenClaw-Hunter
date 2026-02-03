/**
 * Isolation action types for firewall, quarantine, and lockdown.
 */

export type IsolationActionType = 'block-port' | 'quarantine' | 'lockdown';

export type IsolationActionStatus = 'pending' | 'success' | 'failed';

export interface IsolationAction {
  type: IsolationActionType;
  target: string;
  status: IsolationActionStatus;
  quarantinePath?: string;
  error?: string;
}

export interface QuarantineArtifact {
  type: 'binary' | 'config' | 'app';
  original: string;
  quarantined: string;
}

export interface QuarantineManifest {
  id: string;
  timestamp: string;
  hostname: string;
  artifacts: QuarantineArtifact[];
  /** Detection details captured at quarantine time */
  detection?: {
    /** AI model configured */
    model?: string;
    /** API provider (anthropic, openai, google, etc.) */
    provider?: string;
    /** Communication channels enabled */
    channels?: string[];
    /** Whether autonomous mode was enabled */
    autonomous?: boolean;
    /** Gateway port if detected */
    gatewayPort?: number;
    /** Running process count at quarantine time */
    processCount?: number;
  };
}

export interface QuarantineResult {
  id: string;
  path: string;
  manifest: QuarantineManifest;
}

export interface IsolationResult {
  actions: IsolationAction[];
  quarantine?: QuarantineResult;
}

export interface IsolateOptions {
  blockPort?: boolean;
  quarantine?: boolean;
  lockdown?: boolean;
  all?: boolean;
  webhook?: string;
}
