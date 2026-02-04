/**
 * Service stopper for stopping and disabling OpenClaw services.
 */

import type { Platform } from '../platform/index.js';
import type { EnforcementAction } from '../types/enforcement.js';
import type { ServiceDetection } from '../types/detection.js';
import { logger } from '../utils/logger.js';

/**
 * Stop a service by name.
 */
export async function stopService(
  platform: Platform,
  serviceName: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'stop-service',
    target: serviceName,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would stop service: ${serviceName}`);
    action.status = 'skipped';
    return action;
  }

  try {
    // Check if service is running first
    const isRunning = await platform.checkServiceRunning(serviceName);

    if (!isRunning) {
      logger.info(`Service not running: ${serviceName}`);
      action.status = 'skipped';
      return action;
    }

    await platform.stopService(serviceName);
    logger.success(`Stopped service: ${serviceName}`);
    action.status = 'success';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to stop service ${serviceName}: ${message}`);
    action.status = 'failed';
    action.error = message;
  }

  return action;
}

/**
 * Disable a service from starting on boot.
 */
export async function disableService(
  platform: Platform,
  serviceName: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'stop-service',
    target: `${serviceName} (disable)`,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would disable service: ${serviceName}`);
    action.status = 'skipped';
    return action;
  }

  try {
    await platform.disableService(serviceName);
    logger.success(`Disabled service: ${serviceName}`);
    action.status = 'success';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to disable service ${serviceName}: ${message}`);
    action.status = 'failed';
    action.error = message;
  }

  return action;
}

/**
 * Stop and disable the OpenClaw gateway service.
 */
export async function stopAndDisableService(
  platform: Platform,
  serviceName: string,
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  // Stop the service first
  const stopAction = await stopService(platform, serviceName, dryRun);
  actions.push(stopAction);

  // Then disable it from starting on boot
  const disableAction = await disableService(platform, serviceName, dryRun);
  actions.push(disableAction);

  return actions;
}

/**
 * Stop the detected OpenClaw service.
 * Always attempts to disable all known service patterns regardless of detection.
 */
export async function stopDetectedService(
  platform: Platform,
  service: ServiceDetection,
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  // Get the service name to use (detected or default)
  const serviceName = service.name || platform.getServiceName();

  logger.info(`Stopping OpenClaw services (detected: ${service.found})...`);

  // Always attempt to stop/disable services - the platform's disableService
  // method will scan for all known service patterns
  const serviceActions = await stopAndDisableService(
    platform,
    serviceName,
    dryRun
  );
  actions.push(...serviceActions);

  return actions;
}
