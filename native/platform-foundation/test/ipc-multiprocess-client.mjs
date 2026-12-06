// Well-behaved target client: control messages use Node IPC; payloads use native IPC.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const native = createRequire(import.meta.url)('../dist/foundation.node');
const [directory, serverPid, serverBirth, label] = process.argv.slice(2);
const commands = [];
let waiting;
process.on('message', message => {
  if (waiting) { const resolve = waiting; waiting = undefined; resolve(message); }
  else commands.push(message);
});
const next = () => commands.length ? Promise.resolve(commands.shift()) : new Promise(resolve => { waiting = resolve; });
const send = message => new Promise((resolve, reject) => process.send(message, error => error ? reject(error) : resolve()));
const raw = native.profiles.openDirectory(directory);
assert.equal(raw.readDescriptor().kind, 'present');
let connection;
try {
  connection = await native.ipc.connect(raw, Number(serverPid), serverBirth, 5000).promise;
  assert.equal(connection.facts.pid, Number(serverPid));
  assert.equal(connection.facts.birth, serverBirth);
  const own = native.openProcess(process.pid);
  const birth = own.snapshot().birth; own.close();
  await send({ type: 'ready', label, pid: process.pid, birth });
  for (;;) {
    const command = await next();
    if (command.type === 'quit') break;
    assert.equal(command.type, 'round');
    assert.ok(Number.isInteger(command.value) && command.value >= 0 && command.value <= 255);
    await connection.write(new Uint8Array([command.value]), 5000).promise;
    let reply;
    do { reply = await connection.read(1, 5000).promise; } while (reply?.length === 0);
    assert.notEqual(reply, null);
    assert.deepEqual([...reply], [command.value ^ 255]);
    await send({ type: 'round-complete', label, value: command.value });
  }
  await connection.close();
  await connection.closed;
  for (let i = 0; i < 400 && await connection.close() !== 'closed'; ++i) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(await connection.close(), 'closed');
  await send({ type: 'closed', label });
} finally {
  if (connection) await connection.close();
  raw.close();
  if (process.connected) process.disconnect();
}
