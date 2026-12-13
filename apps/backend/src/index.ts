import { createServer } from 'node:http';
import { createApp } from './app.js';
import { connectServices, db, redis } from './config/database.js';
import { env } from './config/env.js';
import { initRealtime, closeRealtimeRedis, broadcastRestaurantOrderChange } from './services/realtime.js';
import { startDemoOrderProgress } from './services/demo-order-progress.js';
import { subscribeToOrderChanges } from './services/order-events.js';

const server = createServer(createApp());
const io = initRealtime(server);
const stopOrderChanges = subscribeToOrderChanges(env.DATABASE_URL, change => {
  void broadcastRestaurantOrderChange(change).catch(error => console.warn('Could not refresh an order event:', error.name));
}, () => io.emit('orders:sync'));
const stopDemoOrderProgress = startDemoOrderProgress();
server.on('error', error => { console.error('Backend could not listen:', error.message); process.exit(1); });
server.listen(env.PORT, env.HOST, () => console.log(`UzBite API listening on ${env.HOST}:${env.PORT}`));
void connectServices().catch(() => console.warn('Database unavailable; /api/health reports readiness.'));
async function shutdown() {
  io.close(); server.close();
  await stopDemoOrderProgress();
  await Promise.allSettled([stopOrderChanges(), db.$disconnect(), closeRealtimeRedis(), redis.isReady ? redis.quit() : Promise.resolve()]);
  process.exit(0);
}
process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
