import 'dotenv/config';
import { hostname } from 'node:os';
import { ControllerAuthManager } from './auth.js';
import { loadConfig } from './config.js';
import { DISCOVERY_SERVICE, offerController } from './discovery.js';
import { createServer } from './server.js';
import { JsonStore } from './store.js';

const config = loadConfig();
const store = new JsonStore(config.storePath, config.defaultDevice);
const auth = new ControllerAuthManager(store, config.controllerApiToken);
const server = createServer({ config, store, auth });

const shutdown = async (): Promise<void> => {
  server.log.info('Shutting down frame controller');
  await server.close();
};

process.on('SIGINT', () => {
  void shutdown().then(() => process.exit(0));
});
process.on('SIGTERM', () => {
  void shutdown().then(() => process.exit(0));
});

await server.listen({ host: '0.0.0.0', port: config.port });
await offerToHomeAssistant();

// As a Home Assistant add-on, offer the controller to Home Assistant through
// Supervisor discovery, so the integration is set up without a pairing code.
async function offerToHomeAssistant(): Promise<void> {
  const supervisorToken = process.env.SUPERVISOR_TOKEN;
  if (!supervisorToken) return;
  // A token from an earlier start with no service on record: 0.1.124 or older offered it
  // under the integration's old domain.
  const withdrawLegacy = store.getDiscoveryToken() !== undefined && store.getDiscoveryService() === undefined;
  const apiToken = auth.ensureDiscoveryToken();
  if (!apiToken) return;
  try {
    await offerController({
      supervisorToken,
      withdrawLegacy,
      // The add-on hostname resolves from Home Assistant on the internal
      // network, whatever host port (if any) the user maps.
      offer: { url: `http://${hostname()}:${config.port}`, api_token: apiToken },
    });
    store.setDiscoveryService(DISCOVERY_SERVICE);
    server.log.info('Offered the controller to Home Assistant through Supervisor discovery');
  } catch (error) {
    server.log.warn({ err: error }, 'Supervisor discovery failed; pair Home Assistant with a code instead');
  }
}
