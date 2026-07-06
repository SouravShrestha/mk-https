import { writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execa } from 'execa';

export const ELEVATED_FLAG = '--elevated';

export async function isElevated(): Promise<boolean> {
  if (process.platform === 'win32') {
    try {
      const result = await execa('net', ['session'], { reject: false, all: true });
      return result.exitCode === 0;
    } catch {
      return false;
    }
  }
  // On POSIX systems, check if effective UID is root
  return process.getuid !== undefined && process.getuid() === 0;
}

async function elevateUnix(): Promise<void> {
  const scriptPath = process.argv[1];
  if (!scriptPath) {
    throw new Error('Cannot determine script path for sudo re-invocation.');
  }
  const args = process.argv.slice(2).filter((a) => a !== ELEVATED_FLAG);
  try {
    await execa('sudo', [scriptPath, ...args, ELEVATED_FLAG], {
      stdio: 'inherit',
    });
  } catch {
    process.stderr.write(
      'sudo failed. To run manually with elevated privileges:\n' +
        `  sudo ${scriptPath} ${args.join(' ')} ${ELEVATED_FLAG}\n`,
    );
    process.exit(1);
  }
  process.exit(0);
}

async function elevateWindows(): Promise<void> {
  const scriptPath = process.argv[1];
  if (!scriptPath) {
    throw new Error('Cannot determine script path for UAC re-invocation.');
  }
  const args = process.argv.slice(2).filter((a) => a !== ELEVATED_FLAG);
  const cmdLine = [scriptPath, ...args, ELEVATED_FLAG]
    .map((a) => `"${a.replace(/"/g, '\\"')}"`)
    .join(' ');

  const ps1Path = path.join(os.tmpdir(), `mk-https-elevate-${process.pid}.ps1`);
  const script = `Start-Process node -Verb RunAs -ArgumentList ${cmdLine} -Wait\n`;
  await writeFile(ps1Path, script, 'utf-8');

  try {
    await execa('powershell', [
      '-ExecutionPolicy',
      'Bypass',
      '-NonInteractive',
      '-File',
      ps1Path,
    ]);
  } finally {
    await unlink(ps1Path).catch(() => undefined);
  }
  process.exit(0);
}

export async function requireElevation(): Promise<void> {
  if (await isElevated()) return;

  process.stderr.write(
    'This operation modifies /etc/hosts and requires administrator privileges.\n',
  );

  if (process.platform === 'win32') {
    await elevateWindows();
  } else {
    await elevateUnix();
  }
}
