import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
import chalk from 'chalk';
import { readConfig } from '../lib/config.js';
import { getHostedDomains } from '../lib/hosts.js';
import { caRootExists } from '../lib/mkcert.js';

const WARN_DAYS = 30;

async function parseCertExpiry(certPath: string): Promise<Date | null> {
  try {
    const pem = await readFile(certPath, 'utf-8');
    const cert = new X509Certificate(pem);
    return new Date(cert.validTo);
  } catch {
    return null;
  }
}

export async function statusCommand(): Promise<void> {
  const config = await readConfig();

  process.stdout.write('\n');
  process.stdout.write(chalk.bold('mk-https status\n\n'));

  // Domains
  process.stdout.write(chalk.dim('Domains:\n'));
  for (const domain of config.domains) {
    process.stdout.write(`  • https://${domain}\n`);
  }
  process.stdout.write('\n');

  // Cert expiry
  const certAbsPath = path.resolve(process.cwd(), config.certPath);
  if (!existsSync(certAbsPath)) {
    process.stdout.write(
      chalk.red(`Cert file not found: ${config.certPath}\n`) +
        'Run `mk-https renew` to regenerate.\n\n',
    );
  } else {
    const expiry = await parseCertExpiry(certAbsPath);
    if (expiry) {
      const now = Date.now();
      const daysLeft = Math.floor((expiry.getTime() - now) / 86_400_000);
      if (daysLeft < 0) {
        process.stdout.write(
          chalk.red(`Cert expired on ${expiry.toDateString()}. Run \`mk-https renew\`.\n\n`),
        );
      } else if (daysLeft < WARN_DAYS) {
        process.stdout.write(
          chalk.yellow(
            `Cert expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${expiry.toDateString()}). ` +
              'Run `mk-https renew` soon.\n\n',
          ),
        );
      } else {
        process.stdout.write(
          chalk.green(`Cert valid until ${expiry.toDateString()} (${daysLeft} days)\n\n`),
        );
      }
    } else {
      process.stdout.write(chalk.yellow('Could not parse cert expiry date.\n\n'));
    }
  }

  // CA trust
  const caOk = await caRootExists();
  process.stdout.write(
    caOk
      ? chalk.green('✔ Local CA trusted\n')
      : chalk.red('✘ Local CA not trusted — run `mkcert -install`\n'),
  );

  // /etc/hosts
  const hostedDomains = await getHostedDomains();
  const allPresent = config.domains.every((d) => hostedDomains.includes(d));
  const missing = config.domains.filter((d) => !hostedDomains.includes(d));
  if (allPresent) {
    process.stdout.write(chalk.green('✔ /etc/hosts entries present\n'));
  } else {
    process.stdout.write(
      chalk.red(`✘ /etc/hosts missing entries: ${missing.join(', ')}\n`) +
        '  Run `mk-https init` to repair.\n',
    );
  }

  process.stdout.write('\n');
}
