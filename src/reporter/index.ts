/**
 * Reporter module - output formatting and webhook delivery.
 *
 * Provides console, JSON, and webhook output for detection,
 * enforcement, and isolation results.
 */

// Console output
export {
  printBanner,
  printDetectionResult,
  printEnforcementResult,
  printIsolationResult,
  printStatus,
  printQuarantineNotice,
} from './console.js';

// JSON output
export {
  formatDetectionJson,
  formatEnforcementJson,
  formatIsolationJson,
  printDetectionJson,
  printEnforcementJson,
  printIsolationJson,
  type JsonDetectionOutput,
  type JsonEnforcementOutput,
  type JsonIsolationOutput,
} from './json.js';

// Webhook delivery
export {
  buildDetectionPayload,
  buildEnforcementPayload,
  buildIsolationPayload,
  sendWebhook,
  sendDetectionWebhook,
  sendEnforcementWebhook,
  sendIsolationWebhook,
  type WebhookEventType,
  type WebhookPayload,
  type WebhookResult,
  type WebhookSeverity,
} from './webhook.js';

// Re-export WebhookOptions from types for convenience
export type { WebhookOptions } from '../types/index.js';
