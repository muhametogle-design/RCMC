#!/usr/bin/env node
/**
 * ClamAV INSTREAM client used as RCMS_AV_SCANNER in the staging/production container.
 * Dependency-free: streams argv[2] to clamd over TCP, exits 0 only on a clean "OK" verdict.
 *
 *   RCMS_AV_SCANNER="node /app/deploy/staging/bin/clamd-scan.mjs"
 *   CLAMD_HOST=clamav CLAMD_PORT=3310
 *
 * Any connection error, timeout, malformed response or FOUND verdict exits non-zero, so the
 * application's fail-closed upload gate rejects the document.
 */
import fs from 'node:fs';
import net from 'node:net';

const file = process.argv[2];
if (!file) {
  console.error('usage: clamd-scan.mjs <file>');
  process.exit(2);
}
const host = process.env.CLAMD_HOST || '127.0.0.1';
const port = Number(process.env.CLAMD_PORT || 3310);
const timeoutMs = Number(process.env.CLAMD_TIMEOUT_MS || 15000);

let settled = false;
const finish = (code, message) => {
  if (settled) return;
  settled = true;
  if (message) (code === 0 ? console.log : console.error)(message);
  process.exit(code);
};

const socket = net.createConnection({ host, port });
socket.setTimeout(timeoutMs);
socket.on('timeout', () => finish(2, 'clamd: timeout'));
socket.on('error', (err) => finish(2, `clamd: ${err.message}`));

let response = '';
socket.on('data', (chunk) => {
  response += chunk.toString('utf8');
  if (response.includes('\0')) {
    const verdict = response.replaceAll('\0', '').trim();
    if (/\bOK$/.test(verdict)) return finish(0, `clamd: ${verdict}`);
    return finish(1, `clamd: ${verdict}`);
  }
});
socket.on('connect', () => {
  socket.write('zINSTREAM\0');
  const stream = fs.createReadStream(file, { highWaterMark: 64 * 1024 });
  stream.on('data', (chunk) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(chunk.length, 0);
    socket.write(size);
    socket.write(chunk);
  });
  stream.on('end', () => {
    socket.write(Buffer.from([0, 0, 0, 0]));
    socket.end();
  });
  stream.on('error', (err) => {
    socket.destroy();
    finish(2, `clamd: read error ${err.message}`);
  });
});
