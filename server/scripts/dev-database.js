import { MongoMemoryReplSet } from 'mongodb-memory-server';

const mongo = await MongoMemoryReplSet.create({
  replSet: { count: 1, name: 'medstock-dev' },
  instanceOpts: [{ port: 27018 }],
});

console.log(`Temporary MedStock database ready at ${mongo.getUri('medstock')}`);

process.on('SIGINT', async () => {
  await mongo.stop();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await mongo.stop();
  process.exit(0);
});
