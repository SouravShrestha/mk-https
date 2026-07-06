import { rm } from 'node:fs/promises';
import chalk from 'chalk';
import ora from 'ora';
import { requireElevation } from '../lib/elevation.js';
import { removeHostsEntries } from '../lib/hosts.js';
import { removeFromGitignore } from '../lib/gitignore.js';
import { resolveConfigDir } from '../lib/config.js';

interface CleanOptions {
  elevated: boolean;
}

export async function cleanCommand(options: CleanOptions): Promise<void> {
  if (!options.elevated) {
    await requireElevation();
  }

  // Remove /etc/hosts entries
  const hostsSpinner = ora('Removing /etc/hosts entries...').start();
  try {
    await removeHostsEntries();
    hostsSpinner.succeed('/etc/hosts entries removed');
  } catch (err) {
    hostsSpinner.fail('Failed to remove /etc/hosts entries');
    throw err;
  }

  // Remove .mk-https/ directory
  const dirSpinner = ora('Removing .mk-https/ directory...').start();
  try {
    await rm(resolveConfigDir(), { recursive: true, force: true });
    dirSpinner.succeed('.mk-https/ removed');
  } catch (err) {
    dirSpinner.fail('Failed to remove .mk-https/');
    throw err;
  }

  // Strip .gitignore markers
  await removeFromGitignore();

  process.stdout.write(chalk.green('\n✔ Cleaned up. Run `mk-https init` to start fresh.\n'));
}
