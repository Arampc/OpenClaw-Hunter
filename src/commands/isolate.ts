/**
 * Isolate command - isolate device from OpenClaw.
 */

import ora from 'ora';
import chalk from 'chalk';
import inquirer from 'inquirer';
import Table from 'cli-table3';
import { printBanner, EXIT_CODES, VERSION, TOOL_NAME } from '../branding.js';
import { detect, isDetected } from '../detector/index.js';
import {
  printDetectionResult,
  printIsolationResult,
  printIsolationJson,
  sendIsolationWebhook,
  printStatus,
} from '../reporter/index.js';
import { logger, setLogLevel } from '../utils/logger.js';
import { getPlatform } from '../platform/index.js';
import {
  isolate,
  unisolate,
  getIsolationStatus,
  listQuarantined,
  restoreQuarantined,
  deleteQuarantined,
} from '../isolator/index.js';
import type { DetectionResult } from '../types/detection.js';
import type { IsolationResult, IsolationAction, QuarantineManifest } from '../types/isolation.js';

interface BaseCommandOptions {
  json?: boolean;
  quiet?: boolean;
  force?: boolean;
  parent?: {
    parent?: {
      opts(): { debug?: boolean };
    };
  };
}

interface IsolateApplyOptions extends BaseCommandOptions {
  port?: number;
  dryRun?: boolean;
  webhook?: string;
  webhookToken?: string;
}

function getDebugFlag(options: BaseCommandOptions): boolean {
  return options.parent?.parent?.opts()?.debug ?? false;
}

function getActionDescription(type: IsolationAction['type']): string {
  switch (type) {
    case 'block-port':
      return 'Adds firewall rule to block outbound connections on the gateway port';
    case 'quarantine':
      return 'Moves OpenClaw binaries and config to quarantine directory';
    case 'lockdown':
      return 'Creates placeholder files to prevent reinstallation';
    default:
      return 'Unknown action';
  }
}

function previewActions(detection: DetectionResult): IsolationAction[] {
  const actions: IsolationAction[] = [];

  // Block port if gateway was detected
  if (detection.gateway.found && detection.gateway.port) {
    actions.push({ type: 'block-port', target: `Port ${detection.gateway.port}`, status: 'pending' });
  }

  // Quarantine if artifacts found
  if (detection.cli.found || detection.stateDir.found || detection.app.found) {
    actions.push({ type: 'quarantine', target: 'OpenClaw artifacts', status: 'pending' });
  }

  // Always add lockdown
  actions.push({ type: 'lockdown', target: 'Installation paths', status: 'pending' });

  return actions;
}

async function confirmIsolation(actions: IsolationAction[]): Promise<boolean> {
  console.log();
  console.log(chalk.bold.red('WARNING: Isolation actions can affect system functionality!'));
  console.log();
  console.log(chalk.bold('The following isolation actions will be performed:'));
  console.log();

  for (const action of actions) {
    const icon = chalk.red('●');
    const description = getActionDescription(action.type);
    console.log(`  ${icon} ${action.type}: ${action.target}`);
    console.log(`      ${chalk.dim(description)}`);
  }

  console.log();

  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Do you want to proceed with isolation?',
      default: false,
    },
  ]);

  return confirmed;
}

// ============================================================================
// isolate apply
// ============================================================================

export async function isolateApplyCommand(options: IsolateApplyOptions): Promise<void> {
  if (getDebugFlag(options)) {
    setLogLevel('debug');
  }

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
      console.log(chalk.cyan('  sudo nox isolate'));
      console.log();
      console.log(chalk.dim('Use --dry-run to preview actions without sudo.'));
    } else {
      console.log(JSON.stringify({ error: 'This command requires administrator privileges. Run with sudo.' }, null, 2));
    }
    process.exit(EXIT_CODES.ERROR);
  }

  // Run detection
  let detection: DetectionResult;

  if (!options.json) {
    const spinner = ora('Scanning for OpenClaw installations...').start();
    try {
      detection = await detect({ allUsers: true });

      if (!isDetected(detection)) {
        spinner.succeed('No OpenClaw installation detected - nothing to isolate');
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
        console.log(JSON.stringify({
          nox: { version: VERSION, tool: TOOL_NAME },
          detection,
          isolation: { actions: [] },
          message: 'No OpenClaw installation detected',
        }, null, 2));
        process.exit(EXIT_CODES.CLEAN);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.log(JSON.stringify({ error: message }, null, 2));
      process.exit(EXIT_CODES.ERROR);
    }
  }

  if (!options.json && !options.quiet) {
    printDetectionResult(detection);
  }

  const previewedActions = previewActions(detection);

  if (previewedActions.length === 0) {
    if (!options.json) {
      printStatus('No isolation actions applicable', 'info');
    }
    process.exit(EXIT_CODES.CLEAN);
  }

  if (!options.force && !options.json) {
    const confirmed = await confirmIsolation(previewedActions);
    if (!confirmed) {
      printStatus('Isolation cancelled', 'warning');
      process.exit(EXIT_CODES.CLEAN);
    }
  }

  // Execute isolation
  let result: IsolationResult;

  if (!options.json) {
    const spinner = ora('Executing isolation actions...').start();

    try {
      result = await isolate(detection, {
        all: true,
        dryRun: options.dryRun,
        port: options.port ?? detection.gateway.port, // Use explicit port if provided, else detected
      });

      const hasFailures = result.actions.some(a => a.status === 'failed');
      const hasPending = result.actions.some(a => a.status === 'pending');

      if (hasFailures) {
        spinner.fail('Isolation completed with errors');
      } else if (hasPending) {
        spinner.warn('Some isolation actions are pending');
      } else {
        spinner.succeed('Isolation completed successfully');
      }
    } catch (error) {
      spinner.fail('Isolation failed');
      const message = error instanceof Error ? error.message : 'Unknown error';
      logger.error(`Isolation error: ${message}`);
      process.exit(EXIT_CODES.ERROR);
    }
  } else {
    try {
      result = await isolate(detection, {
        all: true,
        dryRun: options.dryRun,
        port: options.port ?? detection.gateway.port, // Use explicit port if provided, else detected
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.log(JSON.stringify({ error: message }, null, 2));
      process.exit(EXIT_CODES.ERROR);
    }
  }

  if (options.json) {
    printIsolationJson(detection, result);
  } else {
    printIsolationResult(result);
  }

  // Webhook
  if (options.webhook) {
    if (!options.quiet && !options.json) {
      const webhookSpinner = ora('Sending isolation alert to webhook...').start();
      try {
        const webhookResult = await sendIsolationWebhook(
          options.webhook,
          detection,
          result,
          undefined,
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
        await sendIsolationWebhook(options.webhook, detection, result, undefined, {
          token: options.webhookToken,
        });
      } catch (error) {
        logger.debug(`Webhook error: ${error}`);
      }
    }
  }

  const hasFailures = result.actions.some(a => a.status === 'failed');
  const hasSuccess = result.actions.some(a => a.status === 'success');

  if (hasFailures) {
    process.exit(EXIT_CODES.ERROR);
  } else if (hasSuccess) {
    process.exit(EXIT_CODES.ISOLATED);
  } else {
    process.exit(EXIT_CODES.CLEAN);
  }
}

export async function isolateListCommand(options: BaseCommandOptions): Promise<void> {
  if (getDebugFlag(options)) {
    setLogLevel('debug');
  }

  if (!options.quiet && !options.json) {
    printBanner();
  }

  const platform = getPlatform();
  const spinner = !options.json ? ora('Loading quarantined items...').start() : null;

  try {
    const entries = await listQuarantined(platform);
    spinner?.succeed(`Found ${entries.length} quarantined item(s)`);

    if (options.json) {
      console.log(JSON.stringify({
        nox: { version: VERSION, tool: TOOL_NAME },
        quarantine: {
          path: platform.getQuarantinePath(),
          items: entries,
        },
      }, null, 2));
    } else {
      displayQuarantineTable(entries, platform.getQuarantinePath());
    }

    process.exit(EXIT_CODES.CLEAN);
  } catch (error) {
    spinner?.fail('Failed to list quarantined items');
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`List error: ${message}`);
    process.exit(EXIT_CODES.ERROR);
  }
}

function displayQuarantineTable(entries: QuarantineManifest[], quarantinePath: string): void {
  if (entries.length === 0) {
    console.log();
    printStatus('No quarantined items found', 'info');
    return;
  }

  console.log();
  console.log(chalk.bold('Quarantined Items:'));
  console.log();

  for (const manifest of entries) {
    const date = new Date(manifest.timestamp);
    const dateStr = date.toLocaleDateString();
    const timeStr = date.toLocaleTimeString();

    // Header for this quarantine entry
    console.log(chalk.cyan('━'.repeat(60)));
    console.log(chalk.bold(`  Quarantine ID: ${manifest.id}`));
    console.log(chalk.cyan('━'.repeat(60)));

    // Basic info table
    const infoTable = new Table({
      chars: {
        'top': '', 'top-mid': '', 'top-left': '', 'top-right': '',
        'bottom': '', 'bottom-mid': '', 'bottom-left': '', 'bottom-right': '',
        'left': '  │', 'left-mid': '', 'mid': '', 'mid-mid': '',
        'right': '│', 'right-mid': '', 'middle': '│',
      },
      colWidths: [20, 38],
    });

    infoTable.push(
      [chalk.dim('Date'), `${dateStr} ${timeStr}`],
      [chalk.dim('Hostname'), manifest.hostname],
    );

    // Add detection details if available
    if (manifest.detection) {
      if (manifest.detection.model) {
        const provider = manifest.detection.provider ? ` (${manifest.detection.provider})` : '';
        infoTable.push([chalk.dim('AI Model'), `${manifest.detection.model}${provider}`]);
      }
      if (manifest.detection.autonomous !== undefined) {
        infoTable.push([
          chalk.dim('Autonomous'),
          manifest.detection.autonomous ? chalk.red('ENABLED') : chalk.green('Disabled'),
        ]);
      }
      if (manifest.detection.channels && manifest.detection.channels.length > 0) {
        infoTable.push([chalk.dim('Channels'), manifest.detection.channels.join(', ')]);
      }
      if (manifest.detection.gatewayPort) {
        infoTable.push([chalk.dim('Gateway Port'), manifest.detection.gatewayPort.toString()]);
      }
      if (manifest.detection.processCount) {
        infoTable.push([chalk.dim('Processes'), `${manifest.detection.processCount} running at quarantine`]);
      }
    }

    console.log(infoTable.toString());

    // Artifacts table
    if (manifest.artifacts.length > 0) {
      console.log();
      console.log(chalk.dim('  Quarantined Artifacts:'));
      
      const artifactTable = new Table({
        head: [chalk.bold('Type'), chalk.bold('Original Path')],
        chars: {
          'top': '─', 'top-mid': '┬', 'top-left': '  ┌', 'top-right': '┐',
          'bottom': '─', 'bottom-mid': '┴', 'bottom-left': '  └', 'bottom-right': '┘',
          'left': '  │', 'left-mid': '  ├', 'mid': '─', 'mid-mid': '┼',
          'right': '│', 'right-mid': '┤', 'middle': '│',
        },
        colWidths: [12, 46],
      });

      for (const artifact of manifest.artifacts) {
        artifactTable.push([artifact.type, artifact.original]);
      }
      console.log(artifactTable.toString());
    }

    console.log();
  }

  console.log(chalk.dim(`Quarantine location: ${quarantinePath}`));
  console.log(chalk.dim(`Use "nox isolate revert" to restore items, or "nox purge" to delete.`));
}

interface IsolateRevertOptions extends BaseCommandOptions {
  port?: number;
  dryRun?: boolean;
}

async function confirmRevert(status: { portBlocked: boolean; lockdownActive: boolean; quarantinedItems: number }): Promise<boolean> {
  console.log();
  console.log(chalk.bold.yellow('The following isolation measures will be reverted:'));
  console.log();

  if (status.portBlocked) {
    console.log(`  ${chalk.yellow('●')} Unblock gateway port`);
  }
  if (status.lockdownActive) {
    console.log(`  ${chalk.yellow('●')} Remove lockdown (allow reinstallation)`);
  }
  if (status.quarantinedItems > 0) {
    console.log(`  ${chalk.yellow('●')} Restore ${status.quarantinedItems} quarantined item(s)`);
  }

  console.log();
  console.log(chalk.dim('Note: This will allow OpenClaw to run again on this device.'));
  console.log();

  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Do you want to proceed with reverting isolation?',
      default: false,
    },
  ]);

  return confirmed;
}

export async function isolateRevertCommand(options: IsolateRevertOptions): Promise<void> {
  if (getDebugFlag(options)) {
    setLogLevel('debug');
  }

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
      console.log(chalk.cyan('  sudo nox isolate revert'));
      console.log();
      console.log(chalk.dim('Use --dry-run to preview actions without sudo.'));
    } else {
      console.log(JSON.stringify({ error: 'This command requires administrator privileges. Run with sudo.' }, null, 2));
    }
    process.exit(EXIT_CODES.ERROR);
  }

  const platform = getPlatform();

  // Get current isolation status
  const spinner = !options.json ? ora('Checking isolation status...').start() : null;
  const status = await getIsolationStatus();
  spinner?.succeed('Status retrieved');

  // Check if there's anything to revert (always revert all)
  const hasPortToUnblock = status.portBlocked;
  const hasLockdownToRemove = status.lockdownActive;
  const hasQuarantineToRestore = status.quarantinedItems > 0;

  if (!hasPortToUnblock && !hasLockdownToRemove && !hasQuarantineToRestore) {
    if (!options.json) {
      printStatus('No isolation measures to revert', 'info');
    } else {
      console.log(JSON.stringify({
        nox: { version: VERSION, tool: TOOL_NAME },
        message: 'No isolation measures to revert',
        status,
      }, null, 2));
    }
    process.exit(EXIT_CODES.CLEAN);
  }

  // Show status and confirm
  if (!options.json) {
    console.log();
    console.log(chalk.bold('Current Isolation Status:'));
    console.log(`  Port Blocked: ${status.portBlocked ? chalk.green('Yes') : chalk.dim('No')}`);
    console.log(`  Lockdown Active: ${status.lockdownActive ? chalk.green('Yes') : chalk.dim('No')}`);
    console.log(`  Quarantined Items: ${status.quarantinedItems}`);
  }

  if (!options.force && !options.json) {
    const confirmed = await confirmRevert({
      portBlocked: !!hasPortToUnblock,
      lockdownActive: !!hasLockdownToRemove,
      quarantinedItems: hasQuarantineToRestore ? status.quarantinedItems : 0,
    });
    if (!confirmed) {
      printStatus('Revert cancelled', 'warning');
      process.exit(EXIT_CODES.CLEAN);
    }
  }

  // Execute revert actions
  const actions: IsolationAction[] = [];
  const errors: string[] = [];

  // 1. Unblock port
  if (hasPortToUnblock) {
    const revertSpinner = !options.json ? ora('Unblocking gateway port...').start() : null;
    try {
      // Use the port option if provided, otherwise we need to try the default
      // Note: ideally we'd store which port was blocked, but for now use provided port or default
      const portToUnblock = options.port ?? 18789;
      const result = await unisolate({
        blockPort: true,
        port: portToUnblock,
        dryRun: options.dryRun,
      });
      actions.push(...result.actions);
      revertSpinner?.succeed(`Port ${portToUnblock} unblocked`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      revertSpinner?.fail(`Failed to unblock port: ${message}`);
      errors.push(message);
    }
  }

  // 2. Remove lockdown
  if (hasLockdownToRemove) {
    const revertSpinner = !options.json ? ora('Removing lockdown...').start() : null;
    try {
      const result = await unisolate({
        lockdown: true,
        dryRun: options.dryRun,
      });
      actions.push(...result.actions);
      revertSpinner?.succeed('Lockdown removed');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      revertSpinner?.fail(`Failed to remove lockdown: ${message}`);
      errors.push(message);
    }
  }

  // 3. Restore quarantined items
  if (hasQuarantineToRestore) {
    const revertSpinner = !options.json ? ora('Restoring quarantined items...').start() : null;
    try {
      const entries = await listQuarantined(platform);
      let restoredCount = 0;
      let skippedCount = 0;
      
      // Sort by timestamp ASCENDING (oldest first) - oldest has the original data
      const sortedEntries = [...entries].sort((a, b) => 
        a.timestamp.localeCompare(b.timestamp)
      );
      
      // Track which original paths have been restored to avoid duplicates
      const restoredPaths = new Set<string>();
      
      for (const entry of sortedEntries) {
        // Check if any artifact's original path was already restored
        const duplicatePaths = entry.artifacts.filter(a => restoredPaths.has(a.original));
        
        if (duplicatePaths.length > 0) {
          // This is a duplicate quarantine - skip and delete it
          logger.warn(`Skipping duplicate quarantine ${entry.id} (paths already restored)`);
          await deleteQuarantined(platform, entry.id);
          skippedCount++;
          continue;
        }
        
        const result = await restoreQuarantined(platform, entry.id);
        if (result.success) {
          restoredCount += result.restored;
          // Mark these paths as restored
          for (const artifact of entry.artifacts) {
            restoredPaths.add(artifact.original);
          }
        } else {
          errors.push(...result.errors);
        }
      }
      
      let message = `Restored ${restoredCount} artifact(s)`;
      if (skippedCount > 0) {
        message += ` (skipped ${skippedCount} duplicate quarantine(s))`;
      }
      revertSpinner?.succeed(message);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      revertSpinner?.fail(`Failed to restore quarantine: ${message}`);
      errors.push(message);
    }
  }

  // Output results
  if (options.json) {
    console.log(JSON.stringify({
      nox: { version: VERSION, tool: TOOL_NAME },
      revert: {
        actions,
        errors: errors.length > 0 ? errors : undefined,
      },
    }, null, 2));
  } else {
    console.log();
    if (errors.length > 0) {
      console.log(chalk.bold.yellow('Revert completed with errors:'));
      for (const err of errors) {
        console.log(`  ${chalk.red('●')} ${err}`);
      }
    } else {
      console.log(chalk.bold.green('Isolation successfully reverted.'));
      console.log(chalk.dim('OpenClaw can now run on this device.'));
    }
    console.log();
  }

  process.exit(errors.length > 0 ? EXIT_CODES.ERROR : EXIT_CODES.CLEAN);
}
