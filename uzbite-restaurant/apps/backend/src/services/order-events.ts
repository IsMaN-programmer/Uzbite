import { createRequire } from 'node:module';

export type OrderChange = {
  orderId: string;
  restaurantId: string;
  userId: string;
  kind: 'created' | 'status' | 'payment' | 'review' | 'delivery';
  demo: boolean;
  notificationId?: string | null;
};

type Notification = { channel: string; payload?: string };
interface ListenConnection {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string): Promise<unknown>;
  on(event: 'notification', handler: (notice: Notification) => void): void;
  on(event: 'error' | 'end', handler: () => void): void;
}

const require = createRequire(import.meta.url);
const { Client } = require('pg') as { Client: new (options: { connectionString: string; connectionTimeoutMillis: number }) => ListenConnection };
const channel = 'uzbite_order_changes';

export function subscribeToOrderChanges(url: string, onChange: (change: OrderChange) => void, onReady: () => void) {
  let active: ListenConnection | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function connect() {
    const connection = new Client({ connectionString: url, connectionTimeoutMillis: 3000 });
    active = connection;
    const recover = () => {
      if (active !== connection || stopped) return;
      active = undefined;
      void connection.end().catch(() => {});
      retry = setTimeout(connect, 1500);
      retry.unref();
    };
    connection.on('error', recover);
    connection.on('end', recover);
    connection.on('notification', notice => {
      if (notice.channel !== channel || !notice.payload) return;
      try {
        const change = JSON.parse(notice.payload) as OrderChange;
        if (change.orderId && change.restaurantId && change.userId) onChange(change);
      } catch {
        // Ignore malformed notifications. HTTP still provides the current state.
      }
    });
    void connection.connect()
      .then(() => connection.query('LISTEN ' + channel))
      .then(() => { if (active === connection && !stopped) onReady(); })
      .catch(recover);
  }

  connect();
  return async () => {
    stopped = true;
    clearTimeout(retry);
    await active?.end();
  };
}
