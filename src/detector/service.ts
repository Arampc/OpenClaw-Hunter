/**
 * Service detection for OpenClaw gateway.
 * Checks launchd (macOS), systemd (Linux), and Windows services.
 */

import type { Platform } from '../platform/index.js';
import type { ServiceDetection } from '../types/detection.js';
import { logger } from '../utils/logger.js';

/**
 * Detect the OpenClaw gateway service.
 * Uses platform-specific service management (launchctl, systemctl, sc).
 */
export async function detectService(
  platform: Platform
): Promise<ServiceDetection> {
  logger.debug('Detecting gateway service...');

  const serviceName = platform.getServiceName();

  try {
    const running = await platform.checkServiceRunning(serviceName);
    
    if (running) {
      logger.debug(`Service ${serviceName} is running`);
      return {
        found: true,
        name: serviceName,
        running: true,
      };
    }

    // Service might exist but not be running
    // For now, we consider it "found" only if running
    // A more thorough check could look for plist/unit files
    logger.debug(`Service ${serviceName} not found or not running`);
    return {
      found: false,
      name: serviceName,
      running: false,
    };
  } catch (err) {
    logger.debug(`Error checking service: ${err}`);
    return {
      found: false,
      name: serviceName,
      running: false,
    };
  }
}

/**
 * Check if the service definition file exists (plist, unit file, etc.).
 * This indicates OpenClaw was installed even if not currently running.
 */
export async function detectServiceDefinition(
  platform: Platform
): Promise<boolean> {
  // This is a supplementary check that could be added
  // For now, we rely on the main detectService function
  return false;
}
