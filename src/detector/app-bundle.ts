/**
 * App bundle detection for OpenClaw.
 * Primarily for macOS .app bundles but supports other platforms.
 */

import type { Platform } from '../platform/index.js';
import type { AppBundleDetection } from '../types/detection.js';
import { pathExists } from '../utils/fs.js';
import { logger } from '../utils/logger.js';

/**
 * Detect the OpenClaw application bundle.
 * On macOS, checks for /Applications/OpenClaw.app.
 * On other platforms, checks platform-specific app locations.
 */
export async function detectAppBundle(
  platform: Platform
): Promise<AppBundleDetection> {
  logger.debug('Detecting app bundle...');

  const locations = platform.getAppLocations();

  for (const loc of locations) {
    if (await pathExists(loc)) {
      logger.debug(`Found app bundle at ${loc}`);
      return {
        found: true,
        path: loc,
      };
    }
  }

  logger.debug('App bundle not found');
  return { found: false };
}
