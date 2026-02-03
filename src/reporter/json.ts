/**
 * JSON output formatting for detection, enforcement, and isolation results.
 */

import type {
  DetectionResult,
  EnforcementResult,
  IsolationResult,
  QuarantineManifest,
} from '../types/index.js';
import { VERSION, TOOL_NAME } from '../branding.js';

export interface JsonDetectionOutput {
  nox: {
    version: string;
    tool: string;
  };
  detection: DetectionResult;
  quarantine?: {
    count: number;
    items: {
      id: string;
      timestamp: string;
      artifacts: number;
    }[];
  };
}

export interface JsonEnforcementOutput {
  nox: {
    version: string;
    tool: string;
  };
  detection: DetectionResult;
  enforcement: EnforcementResult;
}

export interface JsonIsolationOutput {
  nox: {
    version: string;
    tool: string;
  };
  detection: DetectionResult;
  enforcement?: EnforcementResult;
  isolation: IsolationResult;
}

/**
 * Format detection result as JSON string.
 */
export function formatDetectionJson(
  result: DetectionResult,
  quarantined: QuarantineManifest[] = [],
  pretty = true
): string {
  const output: JsonDetectionOutput = {
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection: result,
    ...(quarantined.length > 0 && {
      quarantine: {
        count: quarantined.length,
        items: quarantined.map(q => ({
          id: q.id,
          timestamp: q.timestamp,
          artifacts: q.artifacts.length,
        })),
      },
    }),
  };

  return pretty ? JSON.stringify(output, null, 2) : JSON.stringify(output);
}

/**
 * Format enforcement result as JSON string.
 */
export function formatEnforcementJson(
  detection: DetectionResult,
  enforcement: EnforcementResult,
  pretty = true
): string {
  const output: JsonEnforcementOutput = {
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection,
    enforcement,
  };

  return pretty ? JSON.stringify(output, null, 2) : JSON.stringify(output);
}

/**
 * Format isolation result as JSON string.
 */
export function formatIsolationJson(
  detection: DetectionResult,
  isolation: IsolationResult,
  enforcement?: EnforcementResult,
  pretty = true
): string {
  const output: JsonIsolationOutput = {
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection,
    ...(enforcement && { enforcement }),
    isolation,
  };

  return pretty ? JSON.stringify(output, null, 2) : JSON.stringify(output);
}

/**
 * Print detection result as JSON to stdout.
 */
export function printDetectionJson(
  result: DetectionResult,
  quarantined: QuarantineManifest[] = [],
  pretty = true
): void {
  console.log(formatDetectionJson(result, quarantined, pretty));
}

/**
 * Print enforcement result as JSON to stdout.
 */
export function printEnforcementJson(
  detection: DetectionResult,
  enforcement: EnforcementResult,
  pretty = true
): void {
  console.log(formatEnforcementJson(detection, enforcement, pretty));
}

/**
 * Print isolation result as JSON to stdout.
 */
export function printIsolationJson(
  detection: DetectionResult,
  isolation: IsolationResult,
  enforcement?: EnforcementResult,
  pretty = true
): void {
  console.log(formatIsolationJson(detection, isolation, enforcement, pretty));
}
