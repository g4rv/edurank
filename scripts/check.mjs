// Every check the repository has, side by side: `pnpm check`.
//
// They do not depend on each other, so the run takes as long as the slowest one
// instead of the sum of the three. Output is held back and printed only for a
// check that failed. A Node script rather than a shell one, because on Windows
// `bash` may be WSL, which does not see this node_modules.
import { spawn } from 'node:child_process';

const CHECKS = ['lint', 'type-check', 'test'];

function run(name) {
  const started = Date.now();
  return new Promise((resolve) => {
    // One string, not an args array: `shell` is needed for pnpm.cmd on Windows,
    // and Node warns about passing the two together. Nothing here is user input.
    const child = spawn(`pnpm run ${name}`, { shell: true });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => (output += String(error)));
    child.on('close', (code) => {
      const seconds = Math.round((Date.now() - started) / 1000);
      console.log(`${code === 0 ? 'ok    ' : 'FAILED'} ${name} (${seconds}s)`);
      resolve({ name, ok: code === 0, output });
    });
  });
}

const failed = (await Promise.all(CHECKS.map(run))).filter((result) => !result.ok);

for (const { name, output } of failed) console.error(`\n--- ${name}\n${output}`);
if (failed.length > 0) {
  console.error(`\nFailed: ${failed.map((result) => result.name).join(', ')}`);
  process.exit(1);
}
