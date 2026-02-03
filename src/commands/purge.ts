/**
 * Purge command - detect and remove OpenClaw installations.
 */

import ora from 'ora';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { printBanner, EXIT_CODES, VERSION, TOOL_NAME } from '../branding.js';
import { detect, isDetected } from '../detector/index.js';
import {
  printDetectionResult,
  printEnforcementResult,
  printEnforcementJson,
  sendEnforcementWebhook,
  printStatus,
} from '../reporter/index.js';
import { logger, setLogLevel } from '../utils/logger.js';
import { enforce } from '../enforcer/index.js';
import { getPlatform } from '../platform/index.js';
import { listQuarantined, deleteQuarantined } from '../isolator/index.js';
import type { DetectionResult } from '../types/detection.js';
import type { EnforcementResult, EnforceOptions } from '../types/enforcement.js';

interface PurgeCommandOptions {
  dryRun?: boolean;
  force?: boolean;
  json?: boolean;
  webhook?: string;
  webhookToken?: string;
  quiet?: boolean;
  parent?: {
    opts(): { debug?: boolean };
  };
}

/**
 * Handle quarantined items - ask to delete or auto-delete with --force.
 */
async function handleQuarantinedItems(
  quarantined: { id: string; artifacts: { original: string }[] }[],
  platform: ReturnType<typeof getPlatform>,
  options: PurgeCommandOptions
): Promise<void> {
  console.log();
  console.log(chalk.yellow(`Found ${quarantined.length} quarantined item(s):`));
  for (const entry of quarantined) {
    console.log(`  ${chalk.dim('●')} ${entry.id} (${entry.artifacts.length} artifact(s))`);
  }
  console.log();

  let shouldDelete = options.force;
  if (!shouldDelete) {
    const { confirmed } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirmed',
        message: 'Permanently delete quarantined items?',
        default: false,
      },
    ]);
    shouldDelete = confirmed;
  }

  if (shouldDelete) {
    const spinner = ora('Deleting quarantined items...').start();
    let deleted = 0;
    const errors: string[] = [];

    for (const entry of quarantined) {
      const result = await deleteQuarantined(platform, entry.id);
      if (result.success) {
        deleted++;
      } else if (result.error) {
        errors.push(`${entry.id}: ${result.error}`);
      }
    }

    if (errors.length > 0) {
      spinner.fail(`Deleted ${deleted}/${quarantined.length} quarantined items`);
      for (const err of errors) {
        logger.error(err);
      }
    } else {
      spinner.succeed(`Deleted ${deleted} quarantined item(s)`);
    }
  } else {
    printStatus('Quarantined items preserved', 'info');
  }
}

/**
 * Display planned actions and ask for confirmation.
 */
async function confirmPurge(dryRun: boolean): Promise<boolean> {
  console.log();
  console.log(chalk.bold.red('WARNING: This will permanently remove OpenClaw!'));
  console.log();
  console.log(chalk.bold('The following actions will be performed:'));
  console.log();
  console.log(`  ${chalk.yellow('●')} Kill all running OpenClaw processes`);
  console.log(`  ${chalk.yellow('●')} Stop OpenClaw services`);
  console.log(`  ${chalk.yellow('●')} Remove CLI binary`);
  console.log(`  ${chalk.yellow('●')} Remove app bundle (if present)`);
  console.log(`  ${chalk.yellow('●')} Remove configuration directory`);
  console.log(`  ${chalk.yellow('●')} Remove Docker containers/images (if present)`);
  console.log();

  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Do you want to proceed?',
      default: false,
    },
  ]);

  return confirmed;
}

/**
 * Purge command handler.
 */
export async function purgeCommand(options: PurgeCommandOptions): Promise<void> {
  // Handle debug mode
  const parentOpts = options.parent?.opts() ?? {};
  if (parentOpts.debug) {
    setLogLevel('debug');
  }

  // Show banner unless quiet or JSON output
  if (!options.quiet && !options.json) {
    printBanner();
  }

  // Check for root/admin privileges
  const isRoot = process.getuid?.() === 0;
  if (!isRoot && !options.dryRun) {
    if (!options.json) {
      console.log(chalk.red.bold('Error: This command requires administrator privileges.'));
      console.log();
      console.log('Run with sudo:');
      console.log(chalk.cyan('  sudo nox purge'));
      console.log();
      console.log(chalk.dim('Use --dry-run to preview actions without sudo.'));
    } else {
      console.log(JSON.stringify({ error: 'This command requires administrator privileges. Run with sudo.' }, null, 2));
    }
    process.exit(EXIT_CODES.ERROR);
  }

  // Always purge all
  const enforceOpts: EnforceOptions = {
    all: true,
    dryRun: options.dryRun,
    force: options.force,
  };

  // Run detection first
  let detection: DetectionResult;
  const platform = getPlatform();

  if (!options.json) {
    const spinner = ora('Scanning for OpenClaw installations...').start();
    try {
      detection = await detect({ allUsers: true });

      if (!isDetected(detection)) {
        spinner.succeed('No active OpenClaw installation detected');
        
        // Check for quarantined items
        const quarantined = await listQuarantined(platform);
        if (quarantined.length > 0) {
          await handleQuarantinedItems(quarantined, platform, options);
        } else {
          printStatus('Nothing to purge', 'info');
        }
        process.exit(EXIT_CODES.CLEAN);
      }

      spinner.succeed('OpenClaw detected');
    } catch (error) {
      spinner.fail('Detection failed');
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`Detection error: ${message}`);
      process.exit(EXIT_CODES.ERROR);
    }
  } else {
    try {
      detection = await detect({ allUsers: true });
      if (!isDetected(detection)) {
        // Check for quarantined items in JSON mode
        const quarantined = await listQuarantined(platform);
        if (quarantined.length > 0 && options.force) {
          // Auto-delete quarantined items in JSON + force mode
          for (const entry of quarantined) {
            await deleteQuarantined(platform, entry.id);
          }
          console.log(JSON.stringify({
            nox: { version: VERSION, tool: TOOL_NAME },
            detection,
            enforcement: { actions: [], summary: { total: 0, success: 0, failed: 0, skipped: 0 } },
            quarantine: { deleted: quarantined.length },
            message: 'Deleted quarantined items',
          }, null, 2));
        } else {
          console.log(JSON.stringify({
            nox: { version: VERSION, tool: TOOL_NAME },
            detection,
            enforcement: { actions: [], summary: { total: 0, success: 0, failed: 0, skipped: 0 } },
            quarantine: { items: quarantined.length },
            message: quarantined.length > 0 
              ? 'No active installation, but quarantined items exist. Use --force to delete.'
              : 'No OpenClaw installation detected',
          }, null, 2));
        }
        process.exit(EXIT_CODES.CLEAN);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.log(JSON.stringify({ error: message }, null, 2));
      process.exit(EXIT_CODES.ERROR);
    }
  }

  // Show detection results
  if (!options.json && !options.quiet) {
    printDetectionResult(detection);
  }

  // Confirm unless --force or --dry-run
  if (!options.force && !options.dryRun && !options.json) {
    const confirmed = await confirmPurge(options.dryRun ?? false);
    if (!confirmed) {
      printStatus('Purge cancelled', 'warning');
      process.exit(EXIT_CODES.CLEAN);
    }
  }

  // Execute enforcement using the enforcer module
  let result: EnforcementResult;

  if (!options.json) {
    const spinner = ora(
      options.dryRun ? 'Simulating purge actions...' : 'Executing purge actions...'
    ).start();

    try {
      result = await enforce(detection, enforceOpts);

      if (result.summary.failed > 0) {
        spinner.fail('Purge completed with errors');
      } else if (result.summary.skipped === result.summary.total) {
        spinner.warn('All actions skipped');
      } else {
        spinner.succeed('Purge completed');
      }
    } catch (error) {
      spinner.fail('Purge failed');
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`Purge error: ${message}`);
      process.exit(EXIT_CODES.ENFORCE_FAILED);
    }
  } else {
    try {
      result = await enforce(detection, enforceOpts);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.log(JSON.stringify({ error: message }, null, 2));
      process.exit(EXIT_CODES.ENFORCE_FAILED);
    }
  }

  // Output results
  if (options.json) {
    printEnforcementJson(detection, result);
  } else {
    printEnforcementResult(result);
  }

  // Send webhook if configured
  if (options.webhook) {
    if (!options.quiet && !options.json) {
      const webhookSpinner = ora('Sending results to webhook...').start();
      try {
        const webhookResult = await sendEnforcementWebhook(
          options.webhook,
          detection,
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
      try {
        await sendEnforcementWebhook(options.webhook, detection, result, {
          token: options.webhookToken,
        });
      } catch (error) {
        logger.debug(`Webhook error: ${error}`);
      }
    }
  }

  // Check for quarantined items after purging active installation
  if (!options.json) {
    try {
      const quarantined = await listQuarantined(platform);
      if (quarantined.length > 0) {
        await handleQuarantinedItems(quarantined, platform, options);
      }
    } catch (error) {
      logger.debug(`Error checking quarantine: ${error}`);
    }
  }

  // Exit with appropriate code
  if (result.summary.failed > 0) {
    process.exit(EXIT_CODES.ENFORCE_FAILED);
  } else if (result.summary.success > 0) {
    process.exit(EXIT_CODES.REMEDIATED);
  } else {
    process.exit(EXIT_CODES.CLEAN);
  }
}
