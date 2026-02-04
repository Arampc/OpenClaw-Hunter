/**
 * Enforcement orchestrator for OpenClaw removal.
 *
 * Coordinates all enforcement actions: killing processes, stopping services,
 * removing files, and cleaning up Docker artifacts.
 */

import { getPlatform } from '../platform/index.js';
import type {
  EnforcementAction,
  EnforcementResult,
  EnforcementSummary,
  EnforceOptions,
} from '../types/enforcement.js';
import type { DetectionResult } from '../types/detection.js';
import { logger } from '../utils/logger.js';

// Re-export sub-modules for direct access
export * from './process-killer.js';
export * from './service-stopper.js';
export * from './file-remover.js';
export * from './docker-cleaner.js';

import { killDetectedProcesses } from './process-killer.js';
import { stopDetectedService } from './service-stopper.js';
import {
  removeCliBinary,
  removeAppBundle,
  removeStateDir,
  removeConfigDir,
  removeNpmPackages,
} from './file-remover.js';
import { cleanDockerArtifacts } from './docker-cleaner.js';

/**
 * Summarize enforcement actions.
 */
function summarizeActions(actions: EnforcementAction[]): EnforcementSummary {
  return {
    total: actions.length,
    success: actions.filter((a) => a.status === 'success').length,
    failed: actions.filter((a) => a.status === 'failed').length,
    skipped: actions.filter((a) => a.status === 'skipped').length,
  };
}

/**
 * Main enforcement orchestrator.
 *
 * Takes detection results and options, then executes the appropriate
 * enforcement actions in the correct order:
 * 1. Kill running processes
 * 2. Stop and disable services
 * 3. Remove files (CLI, app, config)
 * 4. Clean up Docker artifacts
 */
export async function enforce(
  detection: DetectionResult,
  options: EnforceOptions
): Promise<EnforcementResult> {
  const actions: EnforcementAction[] = [];
  const platform = getPlatform();
  const dryRun = options.dryRun ?? false;

  if (dryRun) {
    logger.warn('Running in dry-run mode - no changes will be made');
  }

  // 1. Kill running processes
  if (options.kill || options.all) {
    logger.info('Enforcement step 1/4: Killing processes...');
    const processActions = await killDetectedProcesses(
      platform,
      detection.processes,
      dryRun
    );
    actions.push(...processActions);
  }

  // 2. Stop and disable services
  if (options.stopService || options.all) {
    logger.info('Enforcement step 2/4: Stopping services...');
    const serviceActions = await stopDetectedService(
      platform,
      detection.service,
      dryRun
    );
    actions.push(...serviceActions);
  }

  // 3. Remove CLI binary
  if (options.removeCli || options.all) {
    logger.info('Enforcement step 3a/4: Removing CLI binary...');
    const cliAction = await removeCliBinary(detection.cli, dryRun);
    if (cliAction) actions.push(cliAction);
  }

  // 4. Remove app bundle (macOS only)
  if (options.removeApp || options.all) {
    logger.info('Enforcement step 3b/4: Removing app bundle...');
    const appAction = await removeAppBundle(detection.app, dryRun);
    if (appAction) actions.push(appAction);
  }

  // 5. Remove config/state directories
  if (options.removeConfig || options.all) {
    logger.info('Enforcement step 3c/5: Removing state directory...');
    const stateDirAction = await removeStateDir(detection.stateDir, dryRun);
    if (stateDirAction) actions.push(stateDirAction);

    // Also remove the config directory if different from state directory
    logger.info('Enforcement step 3d/5: Removing config directory...');
    const configDirAction = await removeConfigDir(detection.config, dryRun);
    if (configDirAction) actions.push(configDirAction);
  }

  // 6. Remove npm packages (global installs)
  if (options.removeCli || options.all) {
    logger.info('Enforcement step 3e/5: Removing npm packages...');
    const npmActions = await removeNpmPackages(dryRun);
    actions.push(...npmActions);
  }

  // 7. Clean up Docker artifacts (always attempted with --all)
  if (options.all) {
    logger.info('Enforcement step 4/5: Cleaning Docker artifacts...');
    const dockerActions = await cleanDockerArtifacts(detection.docker, dryRun);
    actions.push(...dockerActions);
  }

  const summary = summarizeActions(actions);

  // Log summary
  if (actions.length === 0) {
    logger.info('No enforcement actions were required');
  } else if (dryRun) {
    logger.info(
      `Dry run complete: ${summary.total} action(s) would be performed`
    );
  } else {
    logger.info(
      `Enforcement complete: ${summary.success} succeeded, ${summary.failed} failed, ${summary.skipped} skipped`
    );
  }

  return { actions, summary };
}

/**
 * Validate enforcement options.
 * Returns true if at least one enforcement action is enabled.
 */
export function validateEnforceOptions(options: EnforceOptions): boolean {
  return !!(
    options.all ||
    options.kill ||
    options.stopService ||
    options.removeCli ||
    options.removeApp ||
    options.removeConfig
  );
}

/**
 * Get a human-readable description of what will be enforced.
 */
export function describeEnforceOptions(options: EnforceOptions): string[] {
  const descriptions: string[] = [];

  if (options.all) {
    descriptions.push('Kill all OpenClaw processes');
    descriptions.push('Stop and disable OpenClaw services');
    descriptions.push('Remove OpenClaw CLI binary');
    descriptions.push('Remove OpenClaw app bundle');
    descriptions.push('Remove OpenClaw config directory');
    descriptions.push('Remove OpenClaw Docker containers and images');
  } else {
    if (options.kill) {
      descriptions.push('Kill all OpenClaw processes');
    }
    if (options.stopService) {
      descriptions.push('Stop and disable OpenClaw services');
    }
    if (options.removeCli) {
      descriptions.push('Remove OpenClaw CLI binary');
    }
    if (options.removeApp) {
      descriptions.push('Remove OpenClaw app bundle');
    }
    if (options.removeConfig) {
      descriptions.push('Remove OpenClaw config directory');
    }
  }

  return descriptions;
}
