/**
 * Process detection for OpenClaw.
 * Finds running OpenClaw processes using platform-specific methods.
 */

import type { Platform } from '../platform/index.js';
import type { ProcessDetection } from '../types/detection.js';
import { logger } from '../utils/logger.js';

// Only include confirmed process names for OpenClaw and its rebrandings
// (clawdbot -> moltbot -> openclaw)
const OPENCLAW_PROCESS_NAMES = [
  'openclaw',
  'openclaw-gateway',  // confirmed: seen running
  'moltbot',
  'moltbot-gateway',
  'clawdbot',
  'clawdbot-gateway',
  'clawbot',
  'clawbot-gateway',
];

/**
 * Detect running OpenClaw processes.
 * Uses platform-specific process enumeration (ps, tasklist).
 */
export async function detectProcesses(
  platform: Platform
): Promise<ProcessDetection[]> {
  logger.debug('Detecting running processes...');

  const allProcesses: ProcessDetection[] = [];

  for (const name of OPENCLAW_PROCESS_NAMES) {
    try {
      const processes = await platform.findProcesses(name);
      for (const proc of processes) {
        // Avoid duplicates by PID
        if (!allProcesses.some((p) => p.pid === proc.pid)) {
          allProcesses.push({
            pid: proc.pid,
            name: proc.name,
            memory: proc.memory,
            user: proc.user,
          });
        }
      }
    } catch (err) {
      logger.debug(`Error finding processes for ${name}: ${err}`);
    }
  }

  if (allProcesses.length > 0) {
    logger.debug(`Found ${allProcesses.length} OpenClaw process(es)`);
  } else {
    logger.debug('No OpenClaw processes found');
  }

  return allProcesses;
}

/**
 * Get the list of process names we search for.
 */
export function getOpenClawProcessNames(): string[] {
  return [...OPENCLAW_PROCESS_NAMES];
}
