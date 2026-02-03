/**
 * Docker cleaner for removing OpenClaw containers and images.
 */

import type { EnforcementAction } from '../types/enforcement.js';
import type { DockerDetection } from '../types/detection.js';
import { exec } from '../utils/exec.js';
import { logger } from '../utils/logger.js';

/**
 * Check if Docker is available on the system.
 */
async function isDockerAvailable(): Promise<boolean> {
  try {
    await exec('docker --version');
    return true;
  } catch {
    return false;
  }
}

/**
 * Stop a Docker container by ID or name.
 */
export async function stopContainer(
  containerId: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'docker-rm',
    target: `container:${containerId}`,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would stop Docker container: ${containerId}`);
    action.status = 'skipped';
    return action;
  }

  try {
    await exec(`docker stop ${containerId}`);
    logger.success(`Stopped Docker container: ${containerId}`);
    action.status = 'success';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to stop Docker container ${containerId}: ${message}`);
    action.status = 'failed';
    action.error = message;
  }

  return action;
}

/**
 * Remove a Docker container by ID or name.
 */
export async function removeContainer(
  containerId: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'docker-rm',
    target: `container:${containerId}`,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would remove Docker container: ${containerId}`);
    action.status = 'skipped';
    return action;
  }

  try {
    // Force remove (also stops if running)
    await exec(`docker rm -f ${containerId}`);
    logger.success(`Removed Docker container: ${containerId}`);
    action.status = 'success';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to remove Docker container ${containerId}: ${message}`);
    action.status = 'failed';
    action.error = message;
  }

  return action;
}

/**
 * Remove a Docker image by ID or name.
 */
export async function removeImage(
  imageId: string,
  dryRun: boolean = false
): Promise<EnforcementAction> {
  const action: EnforcementAction = {
    type: 'docker-rm',
    target: `image:${imageId}`,
    status: 'pending',
    dryRun,
  };

  if (dryRun) {
    logger.info(`[dry-run] Would remove Docker image: ${imageId}`);
    action.status = 'skipped';
    return action;
  }

  try {
    // Force remove
    await exec(`docker rmi -f ${imageId}`);
    logger.success(`Removed Docker image: ${imageId}`);
    action.status = 'success';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Failed to remove Docker image ${imageId}: ${message}`);
    action.status = 'failed';
    action.error = message;
  }

  return action;
}

/**
 * Clean up all OpenClaw Docker containers.
 */
export async function cleanContainers(
  containers: string[],
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  if (containers.length === 0) {
    logger.info('No OpenClaw Docker containers to clean');
    return actions;
  }

  logger.info(`Cleaning ${containers.length} OpenClaw Docker container(s)...`);

  for (const containerId of containers) {
    const action = await removeContainer(containerId, dryRun);
    actions.push(action);
  }

  return actions;
}

/**
 * Clean up all OpenClaw Docker images.
 */
export async function cleanImages(
  images: string[],
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  if (images.length === 0) {
    logger.info('No OpenClaw Docker images to clean');
    return actions;
  }

  logger.info(`Cleaning ${images.length} OpenClaw Docker image(s)...`);

  for (const imageId of images) {
    const action = await removeImage(imageId, dryRun);
    actions.push(action);
  }

  return actions;
}

/**
 * Clean up all OpenClaw Docker artifacts from detection results.
 */
export async function cleanDockerArtifacts(
  docker: DockerDetection,
  dryRun: boolean = false
): Promise<EnforcementAction[]> {
  const actions: EnforcementAction[] = [];

  if (!docker.found) {
    logger.info('No OpenClaw Docker artifacts detected');
    return actions;
  }

  // Check if Docker is available
  const dockerAvailable = await isDockerAvailable();
  if (!dockerAvailable) {
    logger.warn('Docker is not available on this system');
    return actions;
  }

  // Remove containers first (they depend on images)
  if (docker.containers && docker.containers.length > 0) {
    const containerActions = await cleanContainers(docker.containers, dryRun);
    actions.push(...containerActions);
  }

  // Then remove images
  if (docker.images && docker.images.length > 0) {
    const imageActions = await cleanImages(docker.images, dryRun);
    actions.push(...imageActions);
  }

  return actions;
}
