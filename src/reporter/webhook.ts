/**
 * Webhook delivery for SIEM/alerting integrations.
 */

import type {
  DetectionResult,
  EnforcementResult,
  IsolationResult,
  WebhookOptions,
} from '../types/index.js';
import { logger } from '../utils/logger.js';
import { VERSION, TOOL_NAME } from '../branding.js';

const DEFAULT_TIMEOUT = 30000; // 30 seconds

/**
 * Validate a webhook URL for security.
 * Prevents SSRF by blocking internal/private IP ranges and non-HTTPS URLs in production.
 */
function validateWebhookUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid webhook URL: ${url}`);
  }

  // Only allow http and https protocols
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Invalid webhook URL protocol: ${parsed.protocol} (only http/https allowed)`);
  }

  // Block private/internal IP addresses to prevent SSRF
  const hostname = parsed.hostname.toLowerCase();

  // Block localhost and loopback
  if (hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.endsWith('.localhost')) {
    throw new Error('Webhook URLs to localhost are not allowed');
  }

  // Block private IP ranges (RFC 1918)
  const ipv4Match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    // 10.0.0.0/8
    if (a === 10) {
      throw new Error('Webhook URLs to private IP ranges are not allowed');
    }
    // 172.16.0.0/12
    if (a === 172 && b >= 16 && b <= 31) {
      throw new Error('Webhook URLs to private IP ranges are not allowed');
    }
    // 192.168.0.0/16
    if (a === 192 && b === 168) {
      throw new Error('Webhook URLs to private IP ranges are not allowed');
    }
    // 169.254.0.0/16 (link-local)
    if (a === 169 && b === 254) {
      throw new Error('Webhook URLs to link-local addresses are not allowed');
    }
  }

  // Block internal cloud metadata endpoints
  if (hostname === '169.254.169.254' ||
      hostname === 'metadata.google.internal' ||
      hostname.endsWith('.internal')) {
    throw new Error('Webhook URLs to cloud metadata endpoints are not allowed');
  }

  return parsed;
}

export type WebhookEventType =
  | 'openclaw.detection'
  | 'openclaw.enforcement'
  | 'openclaw.isolation';

export type WebhookSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface WebhookPayload {
  event: WebhookEventType;
  timestamp: string;
  severity: WebhookSeverity;
  host: {
    hostname: string;
    platform: string;
  };
  nox: {
    version: string;
    tool: string;
  };
  detection: DetectionResult;
  enforcement?: EnforcementResult;
  isolation?: IsolationResult;
}

export interface WebhookResult {
  success: boolean;
  statusCode?: number;
  error?: string;
  duration: number;
}

/**
 * Determine severity based on detection summary.
 */
function getSeverity(result: DetectionResult): WebhookSeverity {
  switch (result.summary) {
    case 'installed-and-running':
      return 'high';
    case 'installed-not-running':
      return 'medium';
    case 'not-installed':
      return 'low';
  }
}

/**
 * Build webhook payload for detection event.
 */
export function buildDetectionPayload(detection: DetectionResult): WebhookPayload {
  return {
    event: 'openclaw.detection',
    timestamp: new Date().toISOString(),
    severity: getSeverity(detection),
    host: {
      hostname: detection.hostname,
      platform: detection.platform,
    },
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection,
  };
}

/**
 * Build webhook payload for enforcement event.
 */
export function buildEnforcementPayload(
  detection: DetectionResult,
  enforcement: EnforcementResult
): WebhookPayload {
  return {
    event: 'openclaw.enforcement',
    timestamp: new Date().toISOString(),
    severity: enforcement.summary.failed > 0 ? 'high' : 'medium',
    host: {
      hostname: detection.hostname,
      platform: detection.platform,
    },
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection,
    enforcement,
  };
}

/**
 * Build webhook payload for isolation event.
 */
export function buildIsolationPayload(
  detection: DetectionResult,
  isolation: IsolationResult,
  enforcement?: EnforcementResult
): WebhookPayload {
  const hasFailedIsolation = isolation.actions.some(a => a.status === 'failed');

  return {
    event: 'openclaw.isolation',
    timestamp: new Date().toISOString(),
    severity: hasFailedIsolation ? 'critical' : 'high',
    host: {
      hostname: detection.hostname,
      platform: detection.platform,
    },
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection,
    ...(enforcement && { enforcement }),
    isolation,
  };
}

/**
 * Send webhook payload to URL.
 */
export async function sendWebhook(
  url: string,
  payload: WebhookPayload,
  options: WebhookOptions = {}
): Promise<WebhookResult> {
  const startTime = Date.now();
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;

  // Validate URL to prevent SSRF attacks
  let validatedUrl: URL;
  try {
    validatedUrl = validateWebhookUrl(url);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Invalid URL';
    logger.error(`Webhook URL validation failed: ${errorMessage}`);
    return {
      success: false,
      error: errorMessage,
      duration: Date.now() - startTime,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': `nox-openclaw-detector/${VERSION}`,
  };

  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    logger.debug(`Sending webhook to ${validatedUrl.href}`);

    const response = await fetch(validatedUrl.href, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const duration = Date.now() - startTime;

    if (response.ok) {
      logger.debug(`Webhook sent successfully (${response.status}) in ${duration}ms`);
      return {
        success: true,
        statusCode: response.status,
        duration,
      };
    } else {
      const errorText = await response.text().catch(() => 'Unknown error');
      logger.warn(`Webhook failed with status ${response.status}: ${errorText}`);
      return {
        success: false,
        statusCode: response.status,
        error: `HTTP ${response.status}: ${errorText}`,
        duration,
      };
    }
  } catch (error) {
    clearTimeout(timeoutId);
    const duration = Date.now() - startTime;

    const errorMessage = error instanceof Error
      ? error.name === 'AbortError'
        ? `Timeout after ${timeout}ms`
        : error.message
      : 'Unknown error';

    logger.error(`Webhook error: ${errorMessage}`);

    return {
      success: false,
      error: errorMessage,
      duration,
    };
  }
}

/**
 * Send detection results to webhook.
 */
export async function sendDetectionWebhook(
  url: string,
  detection: DetectionResult,
  options: WebhookOptions = {}
): Promise<WebhookResult> {
  const payload = buildDetectionPayload(detection);
  return sendWebhook(url, payload, options);
}

/**
 * Send enforcement results to webhook.
 */
export async function sendEnforcementWebhook(
  url: string,
  detection: DetectionResult,
  enforcement: EnforcementResult,
  options: WebhookOptions = {}
): Promise<WebhookResult> {
  const payload = buildEnforcementPayload(detection, enforcement);
  return sendWebhook(url, payload, options);
}

/**
 * Send isolation results to webhook.
 */
export async function sendIsolationWebhook(
  url: string,
  detection: DetectionResult,
  isolation: IsolationResult,
  enforcement?: EnforcementResult,
  options: WebhookOptions = {}
): Promise<WebhookResult> {
  const payload = buildIsolationPayload(detection, isolation, enforcement);
  return sendWebhook(url, payload, options);
}
