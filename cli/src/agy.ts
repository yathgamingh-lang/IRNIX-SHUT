#!/usr/bin/env node
import { verifyActivationCodeFromCmd } from './deviceActivation.js';
import { getDefaultPipePath, sendPairingRequest } from './pairing.js';

async function main() {
  const args = process.argv.slice(2);
  const pipePath = getDefaultPipePath();

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    console.log(`
IRNIX SHUT Activation & Companion CLI (agy v1.0.0)

Usage:
  agy <SESSION-CODE>    Verify one-time PowerShell activation code over HTTPS (e.g. agy K7P9-M3X4)
  agy IRN-XXXXXX        Pair with local 'irnix --pair' two-terminal session (${pipePath})
  agy status            Check active local two-terminal pairing status
`);
    return;
  }

  if (args[0] === 'status') {
    try {
      const resp = await sendPairingRequest(pipePath, { action: 'status' });
      console.log(JSON.stringify(resp, null, 2));
    } catch (err) {
      console.error(`No active local 'irnix --pair' session on ${pipePath}: ${err instanceof Error ? err.message : err}`);
      process.exitCode = 1;
    }
    return;
  }

  const submittedCode = args[0].trim();

  // Explicit legacy local IPC relay mode (`IRN-XXXXXX`)
  if (/^IRN-[A-Z0-9]{6}$/i.test(submittedCode)) {
    try {
      const resp = await sendPairingRequest(pipePath, {
        action: 'pair',
        code: submittedCode,
        pid: process.pid,
        label: `Terminal 2 (PID ${process.pid})`,
      });

      if (!resp.ok) {
        console.error(`Pairing failed: ${resp.reason || 'Invalid code.'}`);
        process.exitCode = 1;
        return;
      }

      console.log('');
      console.log('\x1b[1m\x1b[38;2;228;199;131mIRNIX SHUT\x1b[0m');
      console.log('Session connected successfully.');
      console.log('Return to PowerShell.');
      console.log('');
    } catch (err) {
      console.error(
        `Cannot connect to IRNIX Terminal 1 at ${pipePath}. Start 'irnix --pair' in PowerShell first. (${err instanceof Error ? err.message : err})`
      );
      process.exitCode = 1;
    }
    return;
  }

  // Primary HTTPS PC Activation & Permanent Device Registration (`XXXX-XXXX`)
  console.log('');
  console.log('Connecting to IRNIX SHUT server...');
  const res = await verifyActivationCodeFromCmd(submittedCode);
  if (!res.ok) {
    console.error(`\x1b[31mActivation verification failed:\x1b[0m ${res.message}`);
    process.exitCode = 1;
    return;
  }

  console.log('\x1b[32mSession verified successfully!\x1b[0m');
  console.log('Device registered successfully.');
  console.log('');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
