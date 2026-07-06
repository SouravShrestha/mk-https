import { chown } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import ora from 'ora';

const MKCERT_INSTALL_URL = 'https://github.com/FiloSottile/mkcert#installation';

async function which(bin: string): Promise<string | null> {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const result = await execa(cmd, [bin], { reject: false });
    if (result.exitCode === 0 && result.stdout.trim()) {
      return result.stdout.trim().split('\n')[0]?.trim() ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

async function hasBin(name: string): Promise<boolean> {
  return (await which(name)) !== null;
}

export async function detectMkcert(): Promise<string | null> {
  return which('mkcert');
}

async function installOnMacos(): Promise<void> {
  if (!(await hasBin('brew'))) {
    throw new Error(
      `Homebrew is not installed. Install mkcert manually:\n  ${MKCERT_INSTALL_URL}`,
    );
  }
  await execa('brew', ['install', 'mkcert'], { stdio: 'inherit' });
}

async function installOnLinux(): Promise<void> {
  // Prefer brew > snap > apt in that order
  if (await hasBin('brew')) {
    await execa('brew', ['install', 'mkcert'], { stdio: 'inherit' });
    return;
  }
  if (await hasBin('snap')) {
    await execa('snap', ['install', 'mkcert'], { stdio: 'inherit' });
    return;
  }
  if (await hasBin('apt-get')) {
    await execa('apt-get', ['install', '-y', 'libnss3-tools'], { stdio: 'inherit' });
    // mkcert may not be in apt on all distros; try anyway
    try {
      await execa('apt-get', ['install', '-y', 'mkcert'], { stdio: 'inherit' });
      return;
    } catch {
      // fall through to manual instructions
    }
  }
  throw new Error(
    `No supported package manager found (brew, snap, apt-get).\n` +
      `Install mkcert manually:\n  ${MKCERT_INSTALL_URL}`,
  );
}

async function installOnWindows(): Promise<void> {
  if (await hasBin('choco')) {
    await execa('choco', ['install', 'mkcert', '-y'], { stdio: 'inherit' });
    return;
  }
  if (await hasBin('scoop')) {
    await execa('scoop', ['install', 'mkcert'], { stdio: 'inherit' });
    return;
  }
  throw new Error(
    `No supported package manager found (choco, scoop).\n` +
      `Install mkcert manually:\n  ${MKCERT_INSTALL_URL}`,
  );
}

export async function installMkcert(): Promise<void> {
  const spinner = ora('Installing mkcert...').start();
  try {
    if (process.platform === 'darwin') {
      spinner.stop();
      await installOnMacos();
    } else if (process.platform === 'linux') {
      spinner.stop();
      await installOnLinux();
    } else if (process.platform === 'win32') {
      spinner.stop();
      await installOnWindows();
    } else {
      spinner.fail(`Unsupported platform: ${process.platform}`);
      throw new Error(
        `Unsupported platform. Install mkcert manually:\n  ${MKCERT_INSTALL_URL}`,
      );
    }
  } catch (err) {
    spinner.fail('mkcert installation failed');
    throw err;
  }
}

export async function ensureMkcert(): Promise<string> {
  const existing = await detectMkcert();
  if (existing) return existing;

  process.stdout.write('mkcert not found. Attempting to install...\n');
  await installMkcert();

  const installed = await detectMkcert();
  if (!installed) {
    throw new Error(
      `mkcert was not found after installation. Install it manually:\n  ${MKCERT_INSTALL_URL}`,
    );
  }
  return installed;
}

export async function getCARootPath(): Promise<string> {
  const result = await execa('mkcert', ['-CAROOT']);
  return result.stdout.trim();
}

export async function caRootExists(): Promise<boolean> {
  try {
    const caRoot = await getCARootPath();
    return (
      existsSync(path.join(caRoot, 'rootCA.pem')) &&
      existsSync(path.join(caRoot, 'rootCA-key.pem'))
    );
  } catch {
    return false;
  }
}

export async function installCA(): Promise<void> {
  const spinner = ora('Installing local CA (may prompt for password)...').start();
  try {
    await execa('mkcert', ['-install'], { stdio: 'inherit' });
    spinner.succeed('Local CA installed and trusted');
  } catch {
    spinner.fail('Failed to install local CA');
    throw new Error(
      'Could not install the local CA. Try running `mkcert -install` manually.',
    );
  }
}

/**
 * Returns the original (pre-sudo) uid/gid from the environment, or null if
 * the process was not launched via sudo / is already running as that user.
 * POSIX-only — not applicable on Windows.
 */
function getSudoOriginalUser(): { uid: number; gid: number } | null {
  const uid = parseInt(process.env['SUDO_UID'] ?? '', 10);
  const gid = parseInt(process.env['SUDO_GID'] ?? '', 10);
  if (isNaN(uid) || isNaN(gid)) return null;
  // No-op if we're already running as that user (getuid is POSIX-only)
  if (typeof process.getuid === 'function' && process.getuid() === uid) return null;
  return { uid, gid };
}

/**
 * On Windows, the elevated process is spawned via UAC with no equivalent of
 * SUDO_UID. Grant read access to the built-in Users group so any logged-in
 * user can read the cert files without elevation.
 */
async function grantReadToUsersWindows(filePath: string): Promise<void> {
  await execa('icacls', [filePath, '/grant', 'Users:R'], { reject: false });
}

export async function generateCert(
  domains: string[],
  certPath: string,
  keyPath: string,
): Promise<void> {
  await execa(
    'mkcert',
    ['-cert-file', certPath, '-key-file', keyPath, ...domains],
    { stdio: 'inherit' },
  );

  if (process.platform === 'win32') {
    // Windows: UAC elevation leaves files accessible only to SYSTEM/Administrators.
    // Grant read to the Users group so the dev server can open them normally.
    await Promise.all([
      grantReadToUsersWindows(certPath),
      grantReadToUsersWindows(keyPath),
    ]);
  } else {
    // POSIX: mkcert ran as root via sudo. Restore ownership to the original user
    // using the SUDO_UID/SUDO_GID env vars that sudo sets automatically.
    const originalUser = getSudoOriginalUser();
    if (originalUser) {
      await Promise.all([
        chown(certPath, originalUser.uid, originalUser.gid),
        chown(keyPath, originalUser.uid, originalUser.gid),
      ]);
    }
  }
}
