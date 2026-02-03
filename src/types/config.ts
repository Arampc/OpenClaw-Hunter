/**
 * Configuration types for the Nox OpenClaw Detector CLI.
 * Includes both CLI options and detection pattern configurations.
 */

// ============================================================================
// CLI Configuration Types
// ============================================================================

/**
 * Options for detection operations.
 */
export interface DetectOptions {
  /** Scan all user directories (requires root/admin) */
  allUsers?: boolean;
  /** Specific gateway port to check */
  port?: number;
}

/**
 * Options for webhook delivery.
 */
export interface WebhookOptions {
  /** Webhook URL to send results to */
  url?: string;
  /** Bearer token for authentication */
  token?: string;
  /** Timeout in milliseconds */
  timeout?: number;
}

// ============================================================================
// Detection Pattern Configuration Types
// ============================================================================

/**
 * Pattern for locating state directories.
 */
export interface StateDirPattern {
  /** Directory name relative to home (e.g., '.clawdbot') */
  name: string;
  /** Human-readable description */
  description?: string;
}

/**
 * Pattern for locating config files.
 */
export interface ConfigFilePattern {
  /** Directory name relative to home (e.g., '.clawdbot') */
  dir: string;
  /** Config filename (e.g., 'clawdbot.json') */
  file: string;
  /** Human-readable description */
  description?: string;
}

/**
 * Path pattern for extracting values from nested config objects.
 * Uses dot notation (e.g., 'agents.defaults.model.primary').
 */
export type ConfigPath = string;

/**
 * Configuration extraction patterns.
 * Defines where to look for various configuration values in the parsed config.
 */
export interface ConfigExtractionPatterns {
  /** Paths to check for model configuration (in order of priority) */
  model: ConfigPath[];
  /** Paths to check for API provider */
  apiProvider: ConfigPath[];
  /** Paths to check for autonomous mode setting */
  autonomousMode: ConfigPath[];
  /** Paths to check for workspace/workdir */
  workspace: ConfigPath[];
  /** Paths to check for communication channels object */
  channels: ConfigPath[];
  /** Paths to check for permissions/capabilities */
  permissions: ConfigPath[];
  /** Paths to check for max concurrent agents (indicates autonomous capability) */
  maxConcurrent: ConfigPath[];
}

/**
 * Patterns for detecting known AI providers from model names.
 */
export interface ProviderDetectionPattern {
  /** Provider identifier (e.g., 'anthropic', 'openai') */
  provider: string;
  /** Substrings to match in model name (case-insensitive) */
  modelPatterns: string[];
}

/**
 * Known communication channel identifiers.
 */
export interface ChannelPattern {
  /** Channel identifier (e.g., 'telegram') */
  id: string;
  /** Display name (e.g., 'Telegram') */
  displayName: string;
  /** Alternative identifiers to check */
  aliases?: string[];
}

/**
 * Sensitive field patterns for redaction.
 */
export interface SensitiveFieldPattern {
  /** Field name to redact */
  field: string;
  /** Optional parent path (e.g., 'gateway.auth' means redact 'auth' under 'gateway') */
  parent?: string;
}

/**
 * Complete detection configuration.
 */
export interface DetectionConfig {
  /** State directory patterns to check */
  stateDirs: StateDirPattern[];
  /** Config file patterns to check */
  configFiles: ConfigFilePattern[];
  /** Paths for extracting config values */
  extractionPatterns: ConfigExtractionPatterns;
  /** Patterns for inferring provider from model name */
  providerPatterns: ProviderDetectionPattern[];
  /** Known communication channels */
  channelPatterns: ChannelPattern[];
  /** Sensitive fields to redact from raw config */
  sensitiveFields: SensitiveFieldPattern[];
}
