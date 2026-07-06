import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';
import chalk from 'chalk';
import { execa } from 'execa';
import { detectMkcert, caRootExists, getCARootPath } from './mkcert.js';
import { getHostedDomains } from './hosts.js';
import { readConfig, CONFIG_VERSION } from './config.js';
import type { MkHttpsConfig } from '../types.js';

const WARN_DAYS = 30;

function check(ok: boolean, label: string, detail?: string): void {
  const icon = ok ? chalk.green('✔') : chalk.red('✘');
  const text = ok ? chalk.white(label) : chalk.red(label);
  const suffix = detail ? chalk.dim(` — ${detail}`) : '';
  process.stdout.write(`  ${icon} ${text}${suffix}\n`);
}

async function hasBin(name: string): Promise<boolean> {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const result = await execa(cmd, [name], { reject: false });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

async function getCertInfo(certPath: string): Promise<{
  exists: boolean;
  expiry: Date | null;
  domains: string[];
}> {
  if (!existsSync(certPath)) return { exists: false, expiry: null, domains: [] };
  try {
    const pem = await readFile(certPath, 'utf-8');
    const cert = new X509Certificate(pem);
    const expiry = new Date(cert.validTo);
    const san = cert.subjectAltName ?? '';
    const domains = san
      .split(', ')
      .filter((s) => s.startsWith('DNS:'))
      .map((s) => s.slice(4));
    return { exists: true, expiry, domains };
  } catch {
    return { exists: true, expiry: null, domains: [] };
  }
}

export async function runDoctor(config?: MkHttpsConfig): Promise<void> {
  process.stdout.write(chalk.bold('\nmk-https doctor\n\n'));

  // Load config if not provided
  let cfg = config;
  if (!cfg) {
    try {
      cfg = await readConfig();
    } catch {
      cfg = undefined;
    }
  }

  // 1. mkcert installed
  const mkcertPath = await detectMkcert();
  check(mkcertPath !== null, 'mkcert installed', mkcertPath ?? undefined);

  // 2. Local CA trusted
  const caOk = await caRootExists();
  let caDetail: string | undefined;
  if (caOk) {
    try {
      caDetail = await getCARootPath();
    } catch {
      caDetail = undefined;
    }
  }
  check(caOk, 'Local CA trusted (OS cert store)', caDetail);

  // 3. Firefox / NSS
  const certutilOk = await hasBin('certutil');
  check(
    certutilOk,
    'Firefox trust (NSS certutil present)',
    certutilOk
      ? undefined
      : 'install libnss3-tools (Linux) or nss (macOS/brew) for Firefox support',
  );

  if (!cfg) {
    check(false, 'mk-https.json found', 'run `mk-https init` to set up this project');
    process.stdout.write('\n');
    return;
  }

  // 4. Cert files exist
  const certAbsPath = path.resolve(process.cwd(), cfg.certPath);
  const keyAbsPath = path.resolve(process.cwd(), cfg.keyPath);
  const certInfo = await getCertInfo(certAbsPath);
  check(certInfo.exists, 'Cert file exists', cfg.certPath);
  check(existsSync(keyAbsPath), 'Key file exists', cfg.keyPath);

  // 5. Cert covers all configured domains
  const allCovered =
    certInfo.exists &&
    cfg.domains.every((d) => certInfo.domains.includes(d));
  const uncovered = cfg.domains.filter((d) => !certInfo.domains.includes(d));
  check(
    allCovered,
    'Cert covers all configured domains',
    uncovered.length ? `missing: ${uncovered.join(', ')}` : undefined,
  );

  // 6. Cert expiry
  if (certInfo.expiry) {
    const now = Date.now();
    const msLeft = certInfo.expiry.getTime() - now;
    const daysLeft = Math.floor(msLeft / 86_400_000);
    const expired = daysLeft < 0;
    const expiring = daysLeft >= 0 && daysLeft < WARN_DAYS;
    const ok = !expired && !expiring;
    const detail = expired
      ? 'run `mk-https renew`'
      : expiring
        ? `expires in ${daysLeft} days — run \`mk-https renew\``
        : `expires ${certInfo.expiry.toDateString()}`;
    check(ok, expired ? 'Cert not expired' : 'Cert validity', detail);
  } else {
    check(false, 'Cert not expired', 'could not parse cert');
  }

  // 7. /etc/hosts entries
  const hostedDomains = await getHostedDomains();
  const allHosted = cfg.domains.every((d) => hostedDomains.includes(d));
  const missingHosts = cfg.domains.filter((d) => !hostedDomains.includes(d));
  check(
    allHosted,
    '/etc/hosts entries present',
    missingHosts.length ? `missing: ${missingHosts.join(', ')}` : undefined,
  );

  // 8. Config version
  const versionOk = cfg.version === CONFIG_VERSION;
  check(
    versionOk,
    'mk-https.json schema version current',
    versionOk ? cfg.version : `found ${cfg.version}, expected ${CONFIG_VERSION}`,
  );

  process.stdout.write('\n');
}
