import path from 'node:path';
import chalk from 'chalk';
import ora from 'ora';
import { requireElevation } from '../lib/elevation.js';
import { syncHostsEntries, removeHostsEntries } from '../lib/hosts.js';
import { readConfig, writeConfig } from '../lib/config.js';
import { generateCert } from '../lib/mkcert.js';

interface RemoveOptions {
  elevated: boolean;
}

export async function removeCommand(domain: string, options: RemoveOptions): Promise<void> {
  if (!options.elevated) {
    await requireElevation();
  }

  const trimmed = domain.trim();
  const config = await readConfig();

  if (!config.domains.includes(trimmed)) {
    process.stdout.write(
      chalk.yellow(`Domain "${trimmed}" is not in your config. Nothing to remove.\n`),
    );
    return;
  }

  const newDomains = config.domains.filter((d) => d !== trimmed);

  if (newDomains.length === 0) {
    process.stdout.write(
      chalk.yellow(
        'Removing this domain would leave no domains configured. ' +
          'Run `mk-https clean` to remove all HTTPS config, or add another domain first.\n',
      ),
    );
    return;
  }

  const certAbsPath = path.resolve(process.cwd(), config.certPath);
  const keyAbsPath = path.resolve(process.cwd(), config.keyPath);

  const certSpinner = ora(`Regenerating certificate for ${newDomains.join(', ')}...`).start();
  try {
    await generateCert(newDomains, certAbsPath, keyAbsPath);
    certSpinner.succeed('Certificate regenerated');
  } catch (err) {
    certSpinner.fail('Certificate generation failed');
    throw err;
  }

  const hostsSpinner = ora(`Removing ${trimmed} from /etc/hosts...`).start();
  try {
    if (newDomains.length > 0) {
      await syncHostsEntries(newDomains);
    } else {
      await removeHostsEntries();
    }
    hostsSpinner.succeed('/etc/hosts updated');
  } catch (err) {
    hostsSpinner.fail('Failed to update /etc/hosts');
    throw err;
  }

  await writeConfig({ ...config, domains: newDomains });

  process.stdout.write(chalk.green(`✔ Removed ${trimmed}\n`));
}
