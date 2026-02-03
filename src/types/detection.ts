/**
 * Detection result types for OpenClaw detection.
 */

export type DetectionSummary =
  | 'not-installed'
  | 'installed-not-running'
  | 'installed-and-running';

export type PlatformName = 'darwin' | 'linux' | 'windows';

export interface CliBinaryDetection {
  found: boolean;
  path?: string;
  version?: string;
}

export interface AppBundleDetection {
  found: boolean;
  path?: string;
}

export interface StateDirDetection {
  found: boolean;
  path?: string;
}

export interface OpenClawConfigDetails {
  /** AI model being used (e.g., claude-3-opus, gpt-4, etc.) */
  model?: string;
  /** Communication channels configured */
  channels?: {
    telegram?: boolean;
    whatsapp?: boolean;
    slack?: boolean;
    discord?: boolean;
    email?: boolean;
    sms?: boolean;
    other?: string[];
  };
  /** Whether autonomous mode is enabled */
  autonomousMode?: boolean;
  /** API provider (anthropic, openai, etc.) */
  apiProvider?: string;
  /** Permissions granted */
  permissions?: string[];
  /** Raw config for additional inspection */
  raw?: Record<string, unknown>;
}

export interface ConfigDetection {
  found: boolean;
  path?: string;
  /** Parsed configuration details */
  details?: OpenClawConfigDetails;
}

export interface ServiceDetection {
  found: boolean;
  name?: string;
  running?: boolean;
}

export interface GatewayDetection {
  found: boolean;
  port?: number;
  listening?: boolean;
}

/** Platform-level process info (e.g. from ps/tasklist). */
export interface ProcessInfo {
  pid: number;
  name: string;
  memory?: number;
  user?: string;
}

export interface ProcessDetection extends ProcessInfo {}

export interface DockerDetection {
  found: boolean;
  containers?: string[];
  images?: string[];
}

export interface DetectionResult {
  summary: DetectionSummary;
  platform: PlatformName;
  hostname: string;
  timestamp: string;
  cli: CliBinaryDetection;
  app: AppBundleDetection;
  stateDir: StateDirDetection;
  config: ConfigDetection;
  service: ServiceDetection;
  gateway: GatewayDetection;
  processes: ProcessDetection[];
  docker: DockerDetection;
}
