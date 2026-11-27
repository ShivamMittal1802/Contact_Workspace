import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MongoClient } from 'mongodb';

// A replica set is required for atomic contact + activity writes.
// This helper uses an installed mongod and stores data only inside this checkout.
const directory = resolve('.local/mongodb');
const port = 27018;
const replicaSet = 'contact-workspace';
await mkdir(directory, { recursive: true });
const executable = process.env.MONGOD_BINARY ?? 'mongod';
const child = spawn(
  executable,
  [
    '--dbpath',
    directory,
    '--port',
    String(port),
    '--bind_ip',
    '127.0.0.1',
    '--replSet',
    replicaSet,
    '--oplogSize',
    '128',
    '--logpath',
    resolve(directory, 'mongod.log'),
    '--logappend',
  ],
  { stdio: ['ignore', 'inherit', 'inherit'] },
);
let stopped = false;
child.on('error', (error) => {
  console.error(`Cannot start mongod: ${error.message}. Install MongoDB or use Atlas.`);
  process.exitCode = 1;
  stopped = true;
});
child.on('exit', (code) => {
  stopped = true;
  if (code && code !== 0) process.exitCode = code;
});
const stop = () => {
  child.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, {
  serverSelectionTimeoutMS: 500,
});
try {
  let connected = false;
  for (let attempt = 0; attempt < 40 && !stopped; attempt++) {
    try {
      await client.connect();
      await client.db('admin').command({ ping: 1 });
      connected = true;
      break;
    } catch {
      await new Promise((done) => setTimeout(done, 250));
    }
  }
  if (!connected)
    throw new Error(
      'MongoDB did not start. Check .local/mongodb/mongod.log and confirm port 27018 is free.',
    );
  const status = await client.db('admin').command({ hello: 1 });
  if (!status.setName) {
    await client.db('admin').command({
      replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host: `127.0.0.1:${port}` }] },
    });
  }
  let ready = false;
  for (let attempt = 0; attempt < 80 && !stopped; attempt++) {
    if ((await client.db('admin').command({ hello: 1 })).isWritablePrimary) {
      ready = true;
      break;
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  if (!ready) throw new Error('MongoDB replica set did not become ready.');
  console.info(`Local database ready: mongodb://127.0.0.1:${port}/?replicaSet=${replicaSet}`);
  console.info(
    'Keep this terminal open. Press Ctrl+C to stop; data is retained in .local/mongodb.',
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  stop();
} finally {
  await client.close();
}
