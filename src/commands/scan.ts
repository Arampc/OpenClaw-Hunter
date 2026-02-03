/**
 * Scan command - detect OpenClaw installations.
 */

import ora from 'ora';
import YAML from 'yaml';
import { printBanner, EXIT_CODES, VERSION, TOOL_NAME } from '../branding.js';
import { detect, isDetected, isRunning } from '../detector/index.js';
import {
  printDetectionResult,
  printDetectionJson,
  sendDetectionWebhook,
  printStatus,
  printQuarantineNotice,
} from '../reporter/index.js';
import { logger, setLogLevel } from '../utils/logger.js';
import { getPlatform } from '../platform/index.js';
import { listQuarantined } from '../isolator/index.js';
import type { DetectionResult } from '../types/detection.js';
import type { QuarantineManifest } from '../types/isolation.js';

interface ScanCommandOptions {
  allUsers?: boolean;
  port?: number;
  json?: boolean;
  yaml?: boolean;
  webhook?: string;
  webhookToken?: string;
  quiet?: boolean;
  parent?: {
    opts(): { debug?: boolean };
  };
}

/**
 * Format detection result as YAML.
 */
function formatYaml(result: DetectionResult, quarantined: QuarantineManifest[] = []): string {
  return YAML.stringify({
    nox: {
      version: VERSION,
      tool: TOOL_NAME,
    },
    detection: result,
    quarantine: quarantined.length > 0 ? {
      count: quarantined.length,
      items: quarantined.map(q => ({
        id: q.id,
        timestamp: q.timestamp,
        artifacts: q.artifacts.length,
      })),
    } : undefined,
  });
}

/**
 * Scan command handler.
 */
export async function scanCommand(options: ScanCommandOptions): Promise<void> {
  // Handle debug mode
  const parentOpts = options.parent?.opts() ?? {};
  if (parentOpts.debug) {
    setLogLevel('debug');
  }

  // Show banner unless quiet mode or structured output
  const structuredOutput = options.json || options.yaml;
  if (!options.quiet && !structuredOutput) {
    printBanner();
  }

  let result: DetectionResult;

  // Run detection with spinner (unless structured output)
  if (!structuredOutput) {
    const spinner = ora('Scanning for OpenClaw installations...').start();

    try {
      result = await detect({
        port: options.port,
        allUsers: options.allUsers,
      });

      if (isRunning(result)) {
        spinner.fail('OpenClaw detected and running');
      } else if (isDetected(result)) {
        spinner.warn('OpenClaw installation detected');
      } else {
        spinner.succeed('No OpenClaw installation detected');
      }
    } catch (error) {
      spinner.fail('Detection failed');
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`Detection error: ${message}`);
      process.exit(EXIT_CODES.ERROR);
    }
  } else {
    // Silent detection for structured output
    try {
      result = await detect({
        port: options.port,
        allUsers: options.allUsers,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      if (options.json) {
        console.log(JSON.stringify({ error: message }, null, 2));
      } else {
        console.log(YAML.stringify({ error: message }));
      }
      process.exit(EXIT_CODES.ERROR);
    }
  }

  // Check for quarantined items
  let quarantined: QuarantineManifest[] = [];
  try {
    const platform = getPlatform();
    quarantined = await listQuarantined(platform);
  } catch (error) {
    logger.debug(`Error checking quarantine: ${error}`);
  }

  // Output results
  if (options.json) {
    printDetectionJson(result, quarantined);
  } else if (options.yaml) {
    console.log(formatYaml(result, quarantined));
  } else {
    // Show quarantine notice FIRST if items exist
    if (quarantined.length > 0) {
      printQuarantineNotice(quarantined);
    }
    printDetectionResult(result, quarantined);
  }

  // Send webhook if configured
  if (options.webhook) {
    if (!options.quiet && !structuredOutput) {
      const webhookSpinner = ora('Sending results to webhook...').start();
      try {
        const webhookResult = await sendDetectionWebhook(
          options.webhook,
          result,
          { token: options.webhookToken }
        );

        if (webhookResult.success) {
          webhookSpinner.succeed(`Webhook delivered (${webhookResult.duration}ms)`);
        } else {
          webhookSpinner.fail(`Webhook failed: ${webhookResult.error}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        webhookSpinner.fail(`Webhook error: ${message}`);
      }
    } else {
      // Silent webhook for structured output
      try {
        await sendDetectionWebhook(options.webhook, result, {
          token: options.webhookToken,
        });
      } catch (error) {
        logger.debug(`Webhook error: ${error}`);
      }
    }
  }

  // Exit with appropriate code
  if (isRunning(result)) {
    process.exit(EXIT_CODES.DETECTED);
  } else if (isDetected(result)) {
    process.exit(EXIT_CODES.DETECTED);
  } else {
    process.exit(EXIT_CODES.CLEAN);
  }
}
