import { createInterface } from 'node:readline/promises';
import { hashPassword } from '../src/auth.js';

const rl = createInterface({ input: process.stdin, output: process.stderr });
const pw = await rl.question('Password: ');
rl.close();
if (pw.length < 12) {
  process.stderr.write('Use at least 12 characters.\n');
  process.exit(1);
}
process.stdout.write(`APP_PASSWORD_HASH=${await hashPassword(pw)}\n`);
