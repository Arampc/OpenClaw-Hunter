/**
 * File system utilities with error handling.
 */

import { accessSync, constants } from 'node:fs';
import { access, mkdir, rm, realpath } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import * as path from 'node:path';
import type { RmOptions } from 'node:fs';

/**
 * Validate that a path is within an allowed base directory.
 * Prevents path traversal attacks.
 */
export async function validatePathWithinBase(targetPath: string, basePath: string): Promise<string> {
  // Resolve to absolute paths
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(basePath);

  // Check if target is within base (after resolving symlinks if they exist)
  let realTarget: string;
  try {
    realTarget = await realpath(resolvedTarget);
  } catch {
    // If path doesn't exist, use resolved path
    realTarget = resolvedTarget;
  }

  let realBase: string;
  try {
    realBase = await realpath(resolvedBase);
  } catch {
    realBase = resolvedBase;
  }

  // Ensure the target starts with the base path
  if (!realTarget.startsWith(realBase + path.sep) && realTarget !== realBase) {
    throw new Error(`Path traversal detected: ${targetPath} is outside ${basePath}`);
  }

  return resolvedTarget;
}

/**
 * Synchronous version of validatePathWithinBase.
 */
export function validatePathWithinBaseSync(targetPath: string, basePath: string): string {
  // Resolve to absolute paths
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(basePath);

  // Check if target is within base (after resolving symlinks if they exist)
  let realTarget: string;
  try {
    realTarget = realpathSync(resolvedTarget);
  } catch {
    // If path doesn't exist, use resolved path
    realTarget = resolvedTarget;
  }

  let realBase: string;
  try {
    realBase = realpathSync(resolvedBase);
  } catch {
    realBase = resolvedBase;
  }

  // Ensure the target starts with the base path
  if (!realTarget.startsWith(realBase + path.sep) && realTarget !== realBase) {
    throw new Error(`Path traversal detected: ${targetPath} is outside ${basePath}`);
  }

  return resolvedTarget;
}

/**
 * Check if a file or directory exists.
 */
export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Synchronous check if a file or directory exists.
 */
export function pathExistsSync(path: string): boolean {
  try {
    accessSync(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove a file or directory with error handling.
 * For directories, uses recursive removal.
 */
export async function safeRemove(
  path: string,
  options: RmOptions = {}
): Promise<{ success: boolean; error?: string }> {
  try {
    await rm(path, { recursive: true, force: true, ...options });
    return { success: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}

/**
 * Ensure a directory exists, creating it recursively if needed.
 */
export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}
