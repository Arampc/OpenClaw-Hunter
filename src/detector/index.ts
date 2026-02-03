/**
 * OpenClaw Detection Module
 *
 * Orchestrates all detection capabilities:
 * - CLI binary detection
 * - App bundle detection
 * - State directory detection
 * - Config file detection
 * - Service detection
 * - Gateway network detection
 * - Process detection
 * - Docker detection
 */

import * as os from 'node:os';
import { getPlatform } from '../platform/index.js';
import type { DetectOptions } from '../types/config.js';
import type {
  DetectionResult,
  DetectionSummary,
  CliBinaryDetection,
  AppBundleDetection,
  StateDirDetection,
  ConfigDetection,
  ServiceDetection,
  GatewayDetection,
  ProcessDetection,
  DockerDetection,
} from '../types/detection.js';
import { logger } from '../utils/logger.js';

import { detectCliBinary } from './cli-binary.js';
import { detectAppBundle } from './app-bundle.js';
import { detectStateDir, detectConfig } from './config.js';
import { detectService } from './service.js';
import { detectGateway, getDefaultGatewayPort, getAlternativePorts } from './network.js';
import type { GatewayDetectOptions } from './network.js';
import { detectProcesses } from './process.js';
import { detectDocker } from './docker.js';

// Re-export individual detectors for direct use
export { detectCliBinary } from './cli-binary.js';
export { detectAppBundle } from './app-bundle.js';
export { detectStateDir, detectConfig } from './config.js';
export { detectService } from './service.js';
export { detectGateway, getDefaultGatewayPort, getAlternativePorts } from './network.js';
export type { GatewayDetectOptions } from './network.js';
export { detectProcesses, getOpenClawProcessNames } from './process.js';
export { detectDocker } from './docker.js';

/**
 * Determine the overall detection summary based on individual results.
 */
function computeSummary(
  cli: CliBinaryDetection,
  app: AppBundleDetection,
  stateDir: StateDirDetection,
  config: ConfigDetection,
  service: ServiceDetection,
  gateway: GatewayDetection,
  processes: ProcessDetection[],
  docker: DockerDetection
): DetectionSummary {
  // Check if anything indicates OpenClaw is running
  const isRunning =
    service.running ||
    gateway.listening ||
    processes.length > 0 ||
    (docker.containers && docker.containers.length > 0);

  if (isRunning) {
    return 'installed-and-running';
  }

  // Check if anything indicates OpenClaw is installed (but not running)
  const isInstalled =
    cli.found ||
    app.found ||
    stateDir.found ||
    config.found ||
    service.found ||
    (docker.images && docker.images.length > 0);

  if (isInstalled) {
    return 'installed-not-running';
  }

  return 'not-installed';
}

/**
 * Run all OpenClaw detection checks and aggregate results.
 *
 * @param options - Detection options (port, allUsers)
 * @returns Comprehensive detection result
 */
export async function detect(
  options: DetectOptions = {}
): Promise<DetectionResult> {
  const startTime = Date.now();
  logger.debug('Starting OpenClaw detection...');

  const platform = getPlatform();

  // Configure gateway detection options
  const gatewayOptions: GatewayDetectOptions = options.port !== undefined
    ? { port: options.port }  // Explicit port: skip auto-discovery
    : { autoDiscover: true, scanAlternatives: true };  // Auto-discover

  // Run all detections in parallel for performance
  const [cli, app, stateDir, config, service, gateway, processes, docker] =
    await Promise.all([
      detectCliBinary(platform),
      detectAppBundle(platform),
      detectStateDir(platform, { allUsers: options.allUsers }),
      detectConfig(platform, { allUsers: options.allUsers }),
      detectService(platform),
      detectGateway(gatewayOptions),
      detectProcesses(platform),
      detectDocker(),
    ]);

  const summary = computeSummary(
    cli,
    app,
    stateDir,
    config,
    service,
    gateway,
    processes,
    docker
  );

  const result: DetectionResult = {
    summary,
    platform: platform.name,
    hostname: os.hostname(),
    timestamp: new Date().toISOString(),
    cli,
    app,
    stateDir,
    config,
    service,
    gateway,
    processes,
    docker,
  };

  const elapsed = Date.now() - startTime;
  logger.debug(`Detection completed in ${elapsed}ms with summary: ${summary}`);

  return result;
}

/**
 * Quick check to determine if OpenClaw is detected.
 * Faster than full detect() as it short-circuits on first positive.
 *
 * @returns true if any OpenClaw artifact is detected
 */
export async function quickCheck(): Promise<boolean> {
  const platform = getPlatform();

  // Check CLI first (fastest)
  const cli = await detectCliBinary(platform);
  if (cli.found) return true;

  // Check gateway port
  const gateway = await detectGateway();
  if (gateway.listening) return true;

  // Check processes
  const processes = await detectProcesses(platform);
  if (processes.length > 0) return true;

  // Check app bundle
  const app = await detectAppBundle(platform);
  if (app.found) return true;

  // Check state directory
  const stateDir = await detectStateDir(platform);
  if (stateDir.found) return true;

  return false;
}

/**
 * Get a human-readable status string for display.
 */
export function getSummaryLabel(summary: DetectionSummary): string {
  switch (summary) {
    case 'installed-and-running':
      return 'INSTALLED & RUNNING';
    case 'installed-not-running':
      return 'INSTALLED (NOT RUNNING)';
    case 'not-installed':
      return 'NOT INSTALLED';
  }
}

/**
 * Check if the detection result indicates any threat.
 */
export function isDetected(result: DetectionResult): boolean {
  return result.summary !== 'not-installed';
}

/**
 * Check if OpenClaw is actively running.
 */
export function isRunning(result: DetectionResult): boolean {
  return result.summary === 'installed-and-running';
}
