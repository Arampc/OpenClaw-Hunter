/**
 * Isolator module - orchestrates firewall, quarantine, and lockdown operations.
 */

import type { DetectionResult } from '../types/detection.js';
import type {
  IsolationAction,
  IsolationResult,
  IsolateOptions,
  QuarantineManifest,
  QuarantineResult,
} from '../types/isolation.js';
import { getPlatform, type Platform } from '../platform/index.js';
import { logger } from '../utils/logger.js';
import { blockGatewayPort, unblockGatewayPort, isPortBlocked } from './firewall.js';
import {
  quarantineArtifacts,
  listQuarantined,
  restoreQuarantined,
  deleteQuarantined,
} from './quarantine.js';
import { applyLockdown, removeLockdown, isLockdownActive } from './lockdown.js';

// Re-export sub-modules for direct access
export * from './firewall.js';
export * from './quarantine.js';
export * from './lockdown.js';

const DEFAULT_GATEWAY_PORT = 18789;

export interface IsolatorOptions extends IsolateOptions {
  dryRun?: boolean;
  port?: number;
}

/**
 * Apply isolation actions based on detection results and options.
 */
export async function isolate(
  detection: DetectionResult,
  options: IsolatorOptions = {}
): Promise<IsolationResult> {
  const platform = getPlatform();
  const actions: IsolationAction[] = [];
  let quarantineResult: QuarantineResult | undefined;

  const shouldBlockPort = options.blockPort || options.all;
  const shouldQuarantine = options.quarantine || options.all;
  const shouldLockdown = options.lockdown || options.all;

  logger.info('Starting isolation procedures...');

  // 1. Block gateway port
  if (shouldBlockPort) {
    // Only block if:
    // 1. Explicit port provided (user knows what they're doing), OR
    // 2. Gateway was actually detected AND we know the port
    // NEVER fall back to default port - could block legitimate services!
    if (options.port) {
      // User explicitly specified a port - proceed
      const action = await blockGatewayPort(platform, {
        port: options.port,
        dryRun: options.dryRun,
      });
      actions.push(action);
    } else if (detection.gateway.found && detection.gateway.port) {
      // Gateway was detected - safe to block
      const action = await blockGatewayPort(platform, {
        port: detection.gateway.port,
        dryRun: options.dryRun,
      });
      actions.push(action);
    } else {
      // No gateway detected and no explicit port - skip blocking
      logger.warn('Skipping port block: No OpenClaw gateway detected. Use --port <port> to block a specific port.');
      actions.push({
        type: 'block-port',
        target: 'No gateway detected',
        status: 'failed',
        error: 'Gateway not detected - refusing to block default port to avoid blocking legitimate services',
      });
    }
  }

  // 2. Quarantine artifacts
  if (shouldQuarantine) {
    const { action, result } = await quarantineArtifacts(platform, detection, {
      dryRun: options.dryRun,
    });
    actions.push(action);
    quarantineResult = result;
  }

  // 3. Apply lockdown
  if (shouldLockdown) {
    const lockdownActions = await applyLockdown(platform, {
      dryRun: options.dryRun,
    });
    actions.push(...lockdownActions);
  }

  // Log summary
  const successful = actions.filter((a) => a.status === 'success').length;
  const failed = actions.filter((a) => a.status === 'failed').length;
  
  if (failed === 0) {
    logger.success(`Isolation complete: ${successful} action(s) successful`);
  } else {
    logger.warn(`Isolation complete: ${successful} successful, ${failed} failed`);
  }

  return {
    actions,
    quarantine: quarantineResult,
  };
}

/**
 * Remove all isolation measures.
 */
export async function unisolate(options: IsolatorOptions = {}): Promise<IsolationResult> {
  const platform = getPlatform();
  const actions: IsolationAction[] = [];

  const shouldUnblockPort = options.blockPort || options.all;
  const shouldRemoveLockdown = options.lockdown || options.all;

  logger.info('Removing isolation measures...');

  // 1. Unblock gateway port
  if (shouldUnblockPort) {
    // Note: unisolate doesn't have detection context, so use explicit port or default
    const action = await unblockGatewayPort(platform, {
      port: options.port ?? DEFAULT_GATEWAY_PORT,
      dryRun: options.dryRun,
    });
    actions.push(action);
  }

  // 2. Remove lockdown
  if (shouldRemoveLockdown) {
    const lockdownActions = await removeLockdown(platform, {
      dryRun: options.dryRun,
    });
    actions.push(...lockdownActions);
  }

  return { actions };
}

/**
 * Get current isolation status.
 */
export interface IsolationStatusDetails {
  portBlocked: boolean;
  blockedPort?: number;
  lockdownActive: boolean;
  lockdownPaths?: string[];
  quarantinedItems: number;
  quarantineSummary?: {
    id: string;
    timestamp: string;
    artifactCount: number;
    model?: string;
    channels?: string[];
  }[];
}

export async function getIsolationStatus(): Promise<IsolationStatusDetails> {
  const platform = getPlatform();

  const [portBlocked, lockdownActive, quarantined] = await Promise.all([
    isPortBlocked(platform, DEFAULT_GATEWAY_PORT),
    isLockdownActive(platform),
    listQuarantined(platform),
  ]);

  // Get locked paths if lockdown is active
  let lockdownPaths: string[] | undefined;
  if (lockdownActive) {
    lockdownPaths = await getLockedPaths(platform);
  }

  // Build quarantine summary
  const quarantineSummary = quarantined.map(q => ({
    id: q.id,
    timestamp: q.timestamp,
    artifactCount: q.artifacts.length,
    model: q.detection?.model,
    channels: q.detection?.channels,
  }));

  return {
    portBlocked,
    blockedPort: portBlocked ? DEFAULT_GATEWAY_PORT : undefined,
    lockdownActive,
    lockdownPaths,
    quarantinedItems: quarantined.length,
    quarantineSummary: quarantineSummary.length > 0 ? quarantineSummary : undefined,
  };
}

/**
 * Get list of paths that are currently locked down.
 */
async function getLockedPaths(platform: Platform): Promise<string[]> {
  const locked: string[] = [];
  const { pathExists } = await import('../utils/fs.js');
  const path = await import('node:path');
  
  // Check CLI paths
  for (const location of platform.getCliLocations()) {
    if (await pathExists(location)) {
      locked.push(location);
    }
  }
  
  // Check app paths
  for (const location of platform.getAppLocations()) {
    if (await pathExists(location)) {
      locked.push(location);
    }
  }
  
  // Check for hosts file blocks
  try {
    const { readFile } = await import('node:fs/promises');
    const hosts = await readFile('/etc/hosts', 'utf8');
    if (hosts.includes('# NOX-OPENCLAW-BLOCK')) {
      locked.push('/etc/hosts (domain blocks)');
    }
  } catch {
    // Ignore if can't read hosts
  }
  
  return locked;
}

/**
 * Quarantine management utilities.
 */
export const quarantine = {
  /**
   * List all quarantined items.
   */
  async list(): Promise<QuarantineManifest[]> {
    const platform = getPlatform();
    return listQuarantined(platform);
  },

  /**
   * Restore a quarantined item by ID.
   */
  async restore(
    id: string
  ): Promise<{ success: boolean; restored: number; errors: string[] }> {
    const platform = getPlatform();
    return restoreQuarantined(platform, id);
  },

  /**
   * Permanently delete a quarantined item.
   */
  async delete(id: string): Promise<{ success: boolean; error?: string }> {
    const platform = getPlatform();
    return deleteQuarantined(platform, id);
  },
};
