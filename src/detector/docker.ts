/**
 * Docker detection for OpenClaw.
 * Checks for OpenClaw containers and images.
 */

import type { DockerDetection } from '../types/detection.js';
import { exec } from '../utils/exec.js';
import { logger } from '../utils/logger.js';

const OPENCLAW_PATTERNS = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];

/**
 * Check if Docker is available on the system.
 */
async function isDockerAvailable(): Promise<boolean> {
  try {
    await exec('docker info 2>/dev/null', { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Find running containers matching OpenClaw patterns.
 */
async function findContainers(): Promise<string[]> {
  const containers: string[] = [];

  try {
    const { stdout } = await exec(
      'docker ps --format "{{.Names}}\\t{{.Image}}" 2>/dev/null',
      { timeout: 10000 }
    );

    const lines = stdout.trim().split('\n').filter(Boolean);

    for (const line of lines) {
      const [name, image] = line.split('\t');
      const combined = `${name} ${image}`.toLowerCase();

      for (const pattern of OPENCLAW_PATTERNS) {
        if (combined.includes(pattern)) {
          containers.push(name || image || line);
          break;
        }
      }
    }
  } catch (err) {
    logger.debug(`Error listing Docker containers: ${err}`);
  }

  return containers;
}

/**
 * Find Docker images matching OpenClaw patterns.
 */
async function findImages(): Promise<string[]> {
  const images: string[] = [];

  try {
    const { stdout } = await exec(
      'docker images --format "{{.Repository}}:{{.Tag}}" 2>/dev/null',
      { timeout: 10000 }
    );

    const lines = stdout.trim().split('\n').filter(Boolean);

    for (const line of lines) {
      const lower = line.toLowerCase();

      for (const pattern of OPENCLAW_PATTERNS) {
        if (lower.includes(pattern)) {
          images.push(line);
          break;
        }
      }
    }
  } catch (err) {
    logger.debug(`Error listing Docker images: ${err}`);
  }

  return images;
}

/**
 * Detect OpenClaw Docker containers and images.
 */
export async function detectDocker(): Promise<DockerDetection> {
  logger.debug('Detecting Docker containers and images...');

  // First check if Docker is available
  if (!(await isDockerAvailable())) {
    logger.debug('Docker not available');
    return { found: false };
  }

  const [containers, images] = await Promise.all([
    findContainers(),
    findImages(),
  ]);

  const found = containers.length > 0 || images.length > 0;

  if (found) {
    logger.debug(
      `Docker detection: ${containers.length} containers, ${images.length} images`
    );
  } else {
    logger.debug('No OpenClaw Docker artifacts found');
  }

  return {
    found,
    containers: containers.length > 0 ? containers : undefined,
    images: images.length > 0 ? images : undefined,
  };
}
