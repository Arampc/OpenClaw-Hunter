/**
 * Config and state directory detection for OpenClaw/Clawdbot.
 * Uses configurable patterns to detect various AI agent installations.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import type { Platform } from '../platform/index.js';
import type { StateDirDetection, ConfigDetection, OpenClawConfigDetails } from '../types/detection.js';
import type { DetectionConfig, SensitiveFieldPattern } from '../types/config.js';
import { pathExists } from '../utils/fs.js';
import { logger } from '../utils/logger.js';
import { getDetectionConfig } from './detection-config.js';

/**
 * Get the home directory for a user.
 */
function getHomeDir(user: string): string {
  if (user === os.userInfo().username) {
    return os.homedir();
  }
  // Platform-specific home directory paths
  if (process.platform === 'darwin') {
    return user === 'root' ? '/var/root' : `/Users/${user}`;
  } else if (process.platform === 'win32') {
    return `C:\\Users\\${user}`;
  } else {
    return user === 'root' ? '/root' : `/home/${user}`;
  }
}

/**
 * Get fallback home directories by scanning common user directories.
 * This is used when getAllUsers() fails (e.g., when running as root).
 */
async function getFallbackHomeDirs(currentUser: string): Promise<string[]> {
  const homeDirs: string[] = [];

  // Determine the base directory for user homes based on platform
  let userBase: string;
  if (process.platform === 'darwin') {
    userBase = '/Users';
  } else if (process.platform === 'win32') {
    userBase = 'C:\\Users';
  } else {
    userBase = '/home';
  }

  try {
    const entries = await readdir(userBase, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      // Skip system/special directories
      const name = entry.name;
      if (name.startsWith('.') || name.startsWith('_')) continue;
      if (name === 'Shared' || name === 'Guest' || name === 'Public' || name === 'Default' || name === 'Default User' || name === 'All Users') continue;

      // Skip current user (already checked)
      if (name === currentUser) continue;

      const homeDir = path.join(userBase, name);
      homeDirs.push(homeDir);
    }

    logger.debug(`Fallback scan found ${homeDirs.length} user home directories`);
  } catch (err) {
    logger.debug(`Failed to scan ${userBase} for user directories: ${err}`);
  }

  return homeDirs;
}

/**
 * Find a value in a nested object using dot-notation path.
 */
function getNestedValue(obj: Record<string, unknown>, dotPath: string): unknown {
  const parts = dotPath.split('.');
  let current: unknown = obj;
  
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  
  return current;
}

/**
 * Find first matching value from multiple paths.
 */
function findFirstValue(obj: Record<string, unknown>, paths: string[]): unknown {
  for (const p of paths) {
    const value = getNestedValue(obj, p);
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

/**
 * Check if a value represents an "enabled" state.
 */
function isEnabled(value: unknown): boolean {
  if (value === true || value === 'true' || value === 1 || value === '1') {
    return true;
  }
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    return v.enabled === true || v.active === true || v.configured === true;
  }
  return false;
}

/**
 * Infer AI provider from model name using configured patterns.
 */
function inferProvider(model: string, config: DetectionConfig): string | undefined {
  const modelLower = model.toLowerCase();
  
  // First check if model is in "provider/model" format
  if (model.includes('/')) {
    const [provider] = model.split('/');
    return provider.toLowerCase();
  }
  
  // Try to match against known provider patterns
  for (const pattern of config.providerPatterns) {
    for (const match of pattern.modelPatterns) {
      if (modelLower.includes(match.toLowerCase())) {
        return pattern.provider;
      }
    }
  }
  
  return undefined;
}

/**
 * Extract enabled channels from config using configured patterns.
 */
function extractChannels(
  configObj: Record<string, unknown>,
  detectionConfig: DetectionConfig
): { known: Record<string, boolean>; other: string[] } {
  const known: Record<string, boolean> = {};
  const other: string[] = [];
  
  // Find the channels object using configured paths
  const channelsObj = findFirstValue(configObj, detectionConfig.extractionPatterns.channels) as Record<string, unknown> | undefined;
  
  if (!channelsObj || typeof channelsObj !== 'object') {
    return { known, other };
  }
  
  // Build a lookup map for known channels (including aliases)
  const channelLookup = new Map<string, string>();
  for (const pattern of detectionConfig.channelPatterns) {
    channelLookup.set(pattern.id.toLowerCase(), pattern.id);
    if (pattern.aliases) {
      for (const alias of pattern.aliases) {
        channelLookup.set(alias.toLowerCase(), pattern.id);
      }
    }
  }
  
  // Check each key in the channels config
  for (const key of Object.keys(channelsObj)) {
    const channelConfig = channelsObj[key];
    
    if (!isEnabled(channelConfig)) {
      continue;
    }
    
    // Check if this is a known channel
    const knownId = channelLookup.get(key.toLowerCase());
    if (knownId) {
      known[knownId] = true;
    } else {
      // Unknown channel - add to other
      other.push(key);
    }
  }
  
  return { known, other };
}

/**
 * Deep clone an object for sanitization.
 */
function deepClone(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(deepClone);
  }
  const cloned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    cloned[key] = deepClone(value);
  }
  return cloned;
}

/**
 * Redact sensitive fields from config object.
 */
function sanitizeConfig(
  config: Record<string, unknown>,
  sensitiveFields: SensitiveFieldPattern[]
): Record<string, unknown> {
  const sanitized = deepClone(config) as Record<string, unknown>;
  
  // Build a set of field names to redact (lowercase for case-insensitive matching)
  const fieldsToRedact = new Set(sensitiveFields.map(f => f.field.toLowerCase()));
  
  // Recursive function to redact sensitive fields
  function redactSensitive(obj: Record<string, unknown>, parentKey?: string): void {
    for (const key of Object.keys(obj)) {
      const value = obj[key];
      const keyLower = key.toLowerCase();
      
      // Check if this field should be redacted
      if (fieldsToRedact.has(keyLower)) {
        // Check parent constraint if specified
        const pattern = sensitiveFields.find(f => f.field.toLowerCase() === keyLower);
        if (!pattern?.parent || pattern.parent === parentKey) {
          obj[key] = '[REDACTED]';
          continue;
        }
      }
      
      // Recurse into nested objects
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        redactSensitive(value as Record<string, unknown>, key);
      }
    }
  }
  
  redactSensitive(sanitized);
  return sanitized;
}

/**
 * Parse config file and extract relevant details.
 */
async function parseConfigFile(
  configPath: string,
  detectionConfig: DetectionConfig
): Promise<OpenClawConfigDetails | undefined> {
  try {
    const content = await readFile(configPath, 'utf8');
    const config = JSON.parse(content) as Record<string, unknown>;
    const patterns = detectionConfig.extractionPatterns;
    
    const details: OpenClawConfigDetails = {};
    
    // Extract model
    const modelValue = findFirstValue(config, patterns.model);
    if (typeof modelValue === 'string') {
      details.model = modelValue;
    }
    
    // Extract/infer API provider
    if (details.model) {
      details.apiProvider = inferProvider(details.model, detectionConfig);
    }
    if (!details.apiProvider) {
      const providerValue = findFirstValue(config, patterns.apiProvider);
      if (typeof providerValue === 'string') {
        details.apiProvider = providerValue;
      }
    }
    
    // Extract autonomous mode
    const autonomousValue = findFirstValue(config, patterns.autonomousMode);
    const maxConcurrentValue = findFirstValue(config, patterns.maxConcurrent);
    
    details.autonomousMode = isEnabled(autonomousValue) ||
      (typeof maxConcurrentValue === 'number' && maxConcurrentValue > 0);
    
    // Extract communication channels
    const { known, other } = extractChannels(config, detectionConfig);
    details.channels = known;
    if (other.length > 0) {
      details.channels.other = other;
    }
    
    // Extract permissions
    const permsValue = findFirstValue(config, patterns.permissions);
    if (Array.isArray(permsValue)) {
      details.permissions = permsValue.filter(p => typeof p === 'string') as string[];
    } else if (permsValue && typeof permsValue === 'object') {
      details.permissions = Object.entries(permsValue as Record<string, unknown>)
        .filter(([_, enabled]) => enabled)
        .map(([name]) => name);
    } else if (permsValue === 'auto') {
      details.permissions = ['native-skills (auto)'];
    }
    
    // Extract workspace and add to permissions
    const workspaceValue = findFirstValue(config, patterns.workspace);
    if (typeof workspaceValue === 'string') {
      details.permissions = details.permissions || [];
      details.permissions.push(`workspace: ${workspaceValue}`);
    }
    
    // Store sanitized raw config
    details.raw = sanitizeConfig(config, detectionConfig.sensitiveFields);
    
    logger.debug(`Parsed config: model=${details.model}, provider=${details.apiProvider}, autonomous=${details.autonomousMode}`);
    
    return details;
  } catch (err) {
    logger.debug(`Failed to parse config file: ${err}`);
    return undefined;
  }
}

/**
 * Detect the state directory for AI agents.
 * Checks all configured state directory patterns.
 */
export async function detectStateDir(
  platform: Platform,
  options: { allUsers?: boolean } = {}
): Promise<StateDirDetection> {
  const config = getDetectionConfig();
  logger.debug('Detecting state directory...');

  // Check current user first
  const currentUser = os.userInfo().username;
  const homeDir = getHomeDir(currentUser);

  for (const pattern of config.stateDirs) {
    const statePath = path.join(homeDir, pattern.name);
    if (await pathExists(statePath)) {
      logger.debug(`Found state directory at ${statePath} (${pattern.description ?? pattern.name})`);
      return {
        found: true,
        path: statePath,
      };
    }
  }

  // If scanning all users, check each user's directory
  if (options.allUsers) {
    let usersScanned = false;

    // First try the platform's getAllUsers method
    try {
      const users = await platform.getAllUsers();
      for (const user of users) {
        if (user === currentUser) continue;
        usersScanned = true;
        const userHome = getHomeDir(user);

        for (const pattern of config.stateDirs) {
          const statePath = path.join(userHome, pattern.name);
          if (await pathExists(statePath)) {
            logger.debug(`Found state directory for user ${user} at ${statePath}`);
            return {
              found: true,
              path: statePath,
            };
          }
        }
      }
    } catch (err) {
      logger.debug(`Error scanning all users via platform API: ${err}`);
    }

    // Fallback: scan home directories directly if getAllUsers failed or returned no other users
    // This is especially important when running as root, where getAllUsers may fail
    if (!usersScanned) {
      logger.debug('Using fallback directory scan for user home directories');
      const fallbackHomeDirs = await getFallbackHomeDirs(currentUser);

      for (const userHome of fallbackHomeDirs) {
        for (const pattern of config.stateDirs) {
          const statePath = path.join(userHome, pattern.name);
          if (await pathExists(statePath)) {
            logger.debug(`Found state directory via fallback scan at ${statePath}`);
            return {
              found: true,
              path: statePath,
            };
          }
        }
      }
    }

    // On Windows, also check WSL2 state directories
    if (platform.name === 'windows' && platform.getWsl2StateDirs) {
      try {
        const wsl2StateDirs = await platform.getWsl2StateDirs();
        for (const statePath of wsl2StateDirs) {
          if (await pathExists(statePath)) {
            logger.debug(`Found state directory in WSL2 at ${statePath}`);
            return {
              found: true,
              path: statePath,
            };
          }
        }
      } catch (err) {
        logger.debug(`Error checking WSL2 state directories: ${err}`);
      }
    }
  }

  logger.debug('State directory not found');
  return { found: false };
}

/**
 * Detect and parse config file for AI agents.
 * Checks all configured config file patterns.
 */
export async function detectConfig(
  platform: Platform,
  options: { allUsers?: boolean } = {}
): Promise<ConfigDetection> {
  const config = getDetectionConfig();
  logger.debug('Detecting config file...');

  // Check current user first
  const currentUser = os.userInfo().username;
  const homeDir = getHomeDir(currentUser);

  for (const pattern of config.configFiles) {
    const configPath = path.join(homeDir, pattern.dir, pattern.file);
    if (await pathExists(configPath)) {
      logger.debug(`Found config file at ${configPath} (${pattern.description ?? pattern.file})`);
      const details = await parseConfigFile(configPath, config);
      return {
        found: true,
        path: configPath,
        details,
      };
    }
  }

  // If scanning all users, check each user's config
  if (options.allUsers) {
    let usersScanned = false;

    // First try the platform's getAllUsers method
    try {
      const users = await platform.getAllUsers();
      for (const user of users) {
        if (user === currentUser) continue;
        usersScanned = true;
        const userHome = getHomeDir(user);

        for (const pattern of config.configFiles) {
          const configPath = path.join(userHome, pattern.dir, pattern.file);
          if (await pathExists(configPath)) {
            logger.debug(`Found config file for user ${user} at ${configPath}`);
            const details = await parseConfigFile(configPath, config);
            return {
              found: true,
              path: configPath,
              details,
            };
          }
        }
      }
    } catch (err) {
      logger.debug(`Error scanning all users via platform API: ${err}`);
    }

    // Fallback: scan home directories directly if getAllUsers failed or returned no other users
    // This is especially important when running as root, where getAllUsers may fail
    if (!usersScanned) {
      logger.debug('Using fallback directory scan for user home directories');
      const fallbackHomeDirs = await getFallbackHomeDirs(currentUser);

      for (const userHome of fallbackHomeDirs) {
        for (const pattern of config.configFiles) {
          const configPath = path.join(userHome, pattern.dir, pattern.file);
          if (await pathExists(configPath)) {
            logger.debug(`Found config file via fallback scan at ${configPath}`);
            const details = await parseConfigFile(configPath, config);
            return {
              found: true,
              path: configPath,
              details,
            };
          }
        }
      }
    }

    // On Windows, also check WSL2 config files
    if (platform.name === 'windows' && platform.getWsl2StateDirs) {
      try {
        const wsl2StateDirs = await platform.getWsl2StateDirs();
        for (const stateDir of wsl2StateDirs) {
          // Config files are typically in the state directory
          for (const pattern of config.configFiles) {
            // For WSL2, the state dir already includes the config dir name (e.g., .openclaw)
            // So we just need to check for the config file directly
            const configDirName = path.basename(stateDir);
            if (configDirName === pattern.dir) {
              const configPath = path.join(stateDir, pattern.file);
              if (await pathExists(configPath)) {
                logger.debug(`Found config file in WSL2 at ${configPath}`);
                const details = await parseConfigFile(configPath, config);
                return {
                  found: true,
                  path: configPath,
                  details,
                };
              }
            }
          }
        }
      } catch (err) {
        logger.debug(`Error checking WSL2 config files: ${err}`);
      }
    }
  }

  logger.debug('Config file not found');
  return { found: false };
}
