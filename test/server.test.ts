import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/server.js';
import { FrameEventHub } from '../src/events.js';
import { JsonStore } from '../src/store.js';
import type { AppConfig } from '../src/config.js';
import type { ImmichClient } from '../src/immichClient.js';
import type { AlbumCacheEntry, FrameCommand, FrameDevice, PersonCacheEntry } from '../src/types.js';

const tempDirs: string[] = [];

function buildConfig(dir: string): AppConfig {
  const defaultDevice: FrameDevice = {
    id: 'lenovo',
    name: 'Lenovo',
    networkMode: 'auto',
    localControllerBaseUrl: 'http://10.0.0.10:18082',
    externalControllerBaseUrl: 'https://frame.example.com',
    localKioskBaseUrl: 'http://10.0.0.10:3000',
    externalKioskBaseUrl: 'https://frame.example.com/kiosk',
    pollIntervalSeconds: 20,
  };
  return {
    port: 18082,
    dataDir: dir,
    storePath: join(dir, 'state.json'),
    defaultDevice,
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createTestServer(deps: Parameters<typeof createServer>[0]) {
  return createServer({
    kioskConnectionChecker: async () => ({
      status: 'ok',
      statusCode: 200,
      message: 'Reachable',
      checkedAt: '2026-06-02T00:00:00.000Z',
    }),
    ...deps,
  });
}

async function waitForDeviceIp(store: JsonStore, deviceId: string, ip: string): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (store.getDevice(deviceId)?.lastSeenIp === ip) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(store.getDevice(deviceId)?.lastSeenIp).toBe(ip);
}

function mockAcknowledgedFrame(events: FrameEventHub, issued: FrameCommand[]): void {
  const commandsById = new Map<string, FrameCommand>();
  let sequence = 0;
  vi.spyOn(events, 'issueCommand').mockImplementation((_deviceId, command) => {
    sequence += 1;
    const commandId = `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
    issued.push(command);
    commandsById.set(commandId, command);
    return {
      event: {
        command,
        commandId,
        ackToken: `ack-token-${sequence}-valid-for-tests`,
        issuedAt: '2026-07-24T00:00:00.000Z',
      },
      connectedClients: 1,
      delivered: 1,
    };
  });
  vi.spyOn(events, 'waitForCommandAck').mockImplementation(async (commandId) => {
    const command = commandsById.get(commandId);
    return {
      commandId,
      success: true,
      acknowledgedAt: '2026-07-24T00:00:00.100Z',
      playbackState: command === 'pause' ? 'paused' : 'playing',
      rendererSuspended: command === 'renderer-suspend',
    };
  });
}

describe('controller API', () => {
  it('returns resolved frame state', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'GET',
      url: '/api/frame/lenovo/state',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.success).toBe(true);
    expect(body.data.resolvedNetworkMode).toBe('external');
    expect(body.data.rendererUrl).toContain('https://frame.example.com/kiosk-proxy/lenovo/');
    await server.close();
  });

  it('deletes profiles and clears active frame references', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });
    const profile = {
      name: 'Evening',
      albumIds: [],
      durationSeconds: 45,
      imageFit: 'cover',
      showTime: true,
      showWeather: false,
      albumOrder: 'random',
      preferredNetworkMode: 'auto',
    };

    const saved = await server.inject({
      method: 'PUT',
      url: '/api/profiles/evening',
      payload: profile,
    });
    expect(saved.statusCode).toBe(200);

    const applied = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/apply-profile',
      payload: { profileId: 'evening' },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().data.activeProfileId).toBe('evening');

    const deleted = await server.inject({
      method: 'DELETE',
      url: '/api/profiles/evening',
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().data).toMatchObject({
      deleted: true,
      profileId: 'evening',
      clearedDeviceIds: ['lenovo'],
    });

    const profiles = await server.inject({
      method: 'GET',
      url: '/api/profiles',
    });
    expect(profiles.statusCode).toBe(200);
    expect(profiles.json().data.items).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'evening' }),
    ]));

    const state = await server.inject({
      method: 'GET',
      url: '/api/frame/lenovo/state',
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().data.activeProfileId).toBeUndefined();
    await server.close();
  });

  it('rejects deleting the default profile', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'DELETE',
      url: '/api/profiles/default',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('DEFAULT_PROFILE');
    await server.close();
  });

  it('applies a profile custom CSS class to the renderer URL', async () => {
    // Given
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });
    const saved = await server.inject({
      method: 'PUT',
      url: '/api/profiles/art-gallery',
      payload: {
        name: 'Art Gallery',
        albumIds: [],
        durationSeconds: 45,
        imageFit: 'contain',
        customCssClass: 'art-gallery',
        showTime: false,
        showWeather: false,
        albumOrder: 'random',
        preferredNetworkMode: 'auto',
      },
    });
    expect(saved.statusCode).toBe(200);

    // When
    const applied = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/apply-profile',
      payload: { profileId: 'art-gallery' },
    });

    // Then
    expect(applied.statusCode).toBe(200);
    expect(applied.json().data.customCssClass).toBe('art-gallery');
    expect(applied.json().data.rendererUrl).toContain('custom_css_class=art-gallery');
    await server.close();
  });

  it('rejects unknown album ids when cache is populated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const album: AlbumCacheEntry = {
      id: 'known-album',
      albumName: 'Known',
      updatedAt: '2026-06-02T00:00:00.000Z',
    };
    store.setAlbumCache({ items: [album], stale: false, refreshedAt: '2026-06-02T00:00:00.000Z' });
    const server = createTestServer({ config, store });

    const response = await server.inject({
      method: 'PUT',
      url: '/api/frame/lenovo/state',
      payload: { activeAlbumIds: ['missing-album'] },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('ALBUM_NOT_FOUND');
    await server.close();
  });

  it('rejects unknown person ids when cache is populated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const person: PersonCacheEntry = {
      id: 'known-person',
      name: 'Known Person',
      updatedAt: '2026-06-02T00:00:00.000Z',
    };
    store.setPersonCache({ items: [person], stale: false, refreshedAt: '2026-06-02T00:00:00.000Z' });
    const server = createTestServer({ config, store });

    const response = await server.inject({
      method: 'PUT',
      url: '/api/frame/lenovo/state',
      payload: { activePersonIds: ['missing-person'] },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('PERSON_NOT_FOUND');
    await server.close();
  });

  it('updates kiosk asset filters in frame state and renderer URL', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'PUT',
      url: '/api/frame/lenovo/state',
      payload: {
        filterDate: 'last-30-days',
        filterNewest: 200,
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.filterDate).toBe('last-30-days');
    expect(body.data.filterNewest).toBe(200);
    expect(body.data.rendererUrl).toContain('filter_date=last-30-days');
    expect(body.data.rendererUrl).toContain('filter_newest=200');
    await server.close();
  });

  it('returns authenticated integration device choices without local console access', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = {
      ...buildConfig(dir),
      controllerApiToken: 'test-token',
    };
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.createDevice({
      ...config.defaultDevice,
      id: 'office',
      name: 'Office Frame',
      remoteControlType: 'freekiosk',
      remoteApiUrl: 'http://10.0.0.23:8080',
    });
    const server = createTestServer({ config, store });

    const localConsoleResponse = await server.inject({
      method: 'GET',
      url: '/api/devices',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });
    expect(localConsoleResponse.statusCode).toBe(403);

    const unauthenticated = await server.inject({
      method: 'GET',
      url: '/api/integration/devices',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });
    expect(unauthenticated.statusCode).toBe(401);

    const response = await server.inject({
      method: 'GET',
      url: '/api/integration/devices',
      headers: {
        authorization: 'Bearer test-token',
        host: 'frame.example.com',
        'x-forwarded-proto': 'https',
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.items).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'lenovo',
        name: 'Lenovo',
        remoteApiConfigured: false,
      }),
      expect.objectContaining({
        id: 'office',
        name: 'Office Frame',
        remoteControlType: 'freekiosk',
        remoteApiConfigured: true,
      }),
    ]));
    expect(JSON.stringify(body)).not.toContain('test-token');
    expect(JSON.stringify(body)).not.toContain('10.0.0.23:8080');
    await server.close();
  });

  it('automatically refreshes Immich media caches', async () => {
    vi.useFakeTimers();
    try {
      const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
      tempDirs.push(dir);
      const config = {
        ...buildConfig(dir),
        albumRefreshIntervalSeconds: 2,
      };
      const store = new JsonStore(config.storePath, config.defaultDevice);
      const album: AlbumCacheEntry = {
        id: 'auto-album',
        albumName: 'Auto Album',
        updatedAt: '2026-06-04T00:00:00.000Z',
      };
      const person: PersonCacheEntry = {
        id: 'auto-person',
        name: 'Auto Person',
        updatedAt: '2026-06-04T00:00:00.000Z',
      };
      const immichClient = {
        checkConnection: vi.fn(async () => ({ ok: true })),
        listAlbums: vi.fn(async () => [album]),
        listPeople: vi.fn(async () => [person]),
      } as unknown as ImmichClient;
      const server = createTestServer({ config, store, immichClient });

      await vi.advanceTimersByTimeAsync(1000);

      expect(immichClient.listAlbums).toHaveBeenCalledTimes(1);
      expect(immichClient.listPeople).toHaveBeenCalledTimes(1);
      const albums = await server.inject({
        method: 'GET',
        url: '/api/immich/albums',
      });
      expect(albums.statusCode).toBe(200);
      expect(albums.json().data.items).toEqual([album]);
      expect(albums.json().data.stale).toBe(false);
      const people = await server.inject({
        method: 'GET',
        url: '/api/immich/people',
      });
      expect(people.statusCode).toBe(200);
      expect(people.json().data.items).toEqual([person]);
      expect(people.json().data.stale).toBe(false);

      const health = await server.inject({
        method: 'GET',
        url: '/api/health',
      });
      expect(health.json().data.albumCache.refreshIntervalSeconds).toBe(2);
      expect(health.json().data.personCache.refreshIntervalSeconds).toBe(2);

      await server.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('issues paired API tokens for authenticated controllers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = {
      ...buildConfig(dir),
      controllerApiToken: 'static-secret',
    };
    const server = createTestServer({ config });

    const unauthenticated = await server.inject({
      method: 'PUT',
      url: '/api/frame/lenovo/state',
      payload: { durationSeconds: 90 },
    });
    expect(unauthenticated.statusCode).toBe(401);

    const setup = await server.inject({
      method: 'GET',
      url: '/setup',
      headers: { host: '10.0.0.10:18082' },
    });
    const pairingCode = setup.body.match(/<div class="value large">([^<]+)<\/div>/)?.[1];
    expect(pairingCode).toBeTruthy();

    const paired = await server.inject({
      method: 'POST',
      url: '/api/pairing/token',
      payload: { pairingCode, name: 'Home Assistant Test' },
    });
    expect(paired.statusCode).toBe(200);
    const apiToken = paired.json().data.apiToken;
    expect(apiToken).toMatch(/^ifha_/);

    const authenticated = await server.inject({
      method: 'PUT',
      url: '/api/frame/lenovo/state',
      headers: { authorization: `Bearer ${apiToken}` },
      payload: { durationSeconds: 90 },
    });
    expect(authenticated.statusCode).toBe(200);
    expect(authenticated.json().data.durationSeconds).toBe(90);

    await server.close();
  });

  it('blocks setup page from the external controller host', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'GET',
      url: '/setup',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });

    expect(response.statusCode).toBe(403);
    await server.close();
  });

  it('shows local and external frame URLs in setup console', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'GET',
      url: '/setup',
      headers: { host: '10.0.0.10:18082' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Stable Frame URL');
    expect(response.body).toContain('Local Frame URL');
    expect(response.body).toContain('External Frame URL');
    expect(response.body).toContain('http://10.0.0.10:18082/f/lenovo');
    expect(response.body).toContain('https://frame.example.com/f/lenovo');
    expect(response.body).toContain('http://10.0.0.10:18082/frame/lenovo');
    expect(response.body).toContain('Copy Pair URL');
    expect(response.body).toContain('http://10.0.0.10:18082/pair');
    expect(response.body).toContain('The add-on root URL opens this setup console');
    expect(response.body).toContain('Pair URL ending in <code>/pair</code>');
    expect(response.body).toContain('Advanced settings');
    expect(response.body).toContain('Blank inherits http://10.0.0.10:3000.');
    expect(response.body).toContain('title="Lenovo preview"');
    expect(response.body).toContain('http://10.0.0.10:18082/frame/lenovo?preview=1');
    expect(response.body).toContain('Preview Orientation');
    expect(response.body).toContain('FreeKiosk enables Android REST controls');
    expect(response.body).toContain('https://freekiosk.app/docs/');
    expect(response.body).toContain('External Kiosk Renderer URL');
    expect(response.body).toContain('<details class="frame-details">');
    expect(response.body).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(response.body).toContain("setStatus(form, 'Saved', false, 1800);");
    expect(response.body).toContain('function reloadSoon()');
    expect(response.body).toContain('data-device-name');
    expect(response.body).toContain('function controllerPath(path)');
    expect(response.body).toContain('fetch(controllerPath(path),');
    expect(response.body).toContain("'Request failed' + status");
    expect(response.body).not.toContain('fetch(path,');
    expect(response.headers['cache-control']).toBe('no-store, max-age=0');
    // Direct LAN access: no ingress prefix, client resolves relative paths.
    expect(response.body).toContain('var ingressBasePath = "";');
    await server.close();
  });

  it('injects the Home Assistant ingress path so console API calls route back to the add-on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'GET',
      url: '/setup',
      headers: { host: '10.0.0.10:18082', 'x-ingress-path': '/api/hassio_ingress/abc123/' },
    });

    expect(response.statusCode).toBe(200);
    // Trailing slash stripped; client builds origin + prefix + '/api/...'.
    expect(response.body).toContain('var ingressBasePath = "/api/hassio_ingress/abc123";');
    expect(response.body).toContain("window.location.origin + ingressBasePath + '/' + cleanPath");
    await server.close();
  });

  it('explains that an external kiosk renderer URL is not the external frame URL', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    config.defaultDevice.externalControllerBaseUrl = undefined;
    config.defaultDevice.externalKioskBaseUrl = 'https://frame.example.com';
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'GET',
      url: '/setup',
      headers: { host: '10.0.0.10:18082' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('External Kiosk Renderer URL is set, but External Frame URL needs External Controller URL');
    expect(response.body).toContain('Copy to Controller URL');
    expect(response.body).toContain('data-use-external-kiosk-as-controller');
    await server.close();
  });

  it('renders frame preview mode without event client behavior', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const normal = await server.inject({
      method: 'GET',
      url: '/frame/lenovo',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(normal.statusCode).toBe(200);
    expect(normal.body).toContain('var previewMode = false;');
    expect(normal.body).toContain('var pollIntervalMs = 20000;');

    const preview = await server.inject({
      method: 'GET',
      url: '/frame/lenovo?preview=1',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toContain('var previewMode = true;');
    expect(preview.body).toContain('var pollIntervalMs = 60000;');

    const stable = await server.inject({
      method: 'GET',
      url: '/f/lenovo',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(stable.statusCode).toBe(200);
    expect(stable.body).toContain('var deviceId = "lenovo"');

    await server.close();
  });

  it('records verified FreeKiosk frame IP from non-preview frame requests', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiAutoPort: 8080,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'http://10.0.0.40:8080/api/status') {
        return new Response(JSON.stringify({
          success: true,
          data: {
            device: { ip: '10.0.0.40' },
            webview: { currentUrl: 'http://10.0.0.10:18082/f/other' },
          },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === 'http://10.0.0.44:8080/api/status') {
        return new Response(JSON.stringify({
          success: true,
          data: {
            device: { ip: '10.0.0.44' },
            webview: { currentUrl: 'http://10.0.0.10:18082/f/lenovo' },
          },
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });
    const server = createTestServer({ config, store });

    try {
      const preview = await server.inject({
        method: 'GET',
        url: '/frame/lenovo?preview=1',
        headers: { host: '10.0.0.10:18082' },
        remoteAddress: '10.0.0.40',
      });
      expect(preview.statusCode).toBe(200);
      expect(store.getDevice('lenovo')?.lastSeenIp).toBeUndefined();

      const wrongFrame = await server.inject({
        method: 'GET',
        url: '/frame/lenovo',
        headers: { host: '10.0.0.10:18082' },
        remoteAddress: '10.0.0.40',
      });
      expect(wrongFrame.statusCode).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(store.getDevice('lenovo')?.lastSeenIp).toBeUndefined();

      const frame = await server.inject({
        method: 'GET',
        url: '/frame/lenovo',
        headers: { host: '10.0.0.10:18082' },
        remoteAddress: '10.0.0.44',
      });

      expect(frame.statusCode).toBe(200);
      await waitForDeviceIp(store, 'lenovo', '10.0.0.44');
      expect(store.getDevice('lenovo')?.lastSeenAt).toBeTruthy();
    } finally {
      fetchMock.mockRestore();
      await server.close();
    }
  });

  it('claims an external root pairing code into a stable alias frame path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const pairing = await server.inject({
      method: 'GET',
      url: '/',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });
    expect(pairing.statusCode).toBe(200);
    expect(pairing.body).toContain('Pair this frame');
    expect(pairing.body).toContain('min-height: 100dvh;');
    expect(pairing.body).toContain('font-size: clamp(48px, 15vmin, 150px);');
    expect(pairing.body).toContain('white-space: nowrap;');
    const code = pairing.body.match(/<div class="code">([^<]+)<\/div>/)?.[1];
    expect(code).toMatch(/^\d{3} \d{3}$/);

    const pending = await server.inject({
      method: 'GET',
      url: '/api/frame-claims',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(pending.statusCode).toBe(200);
    expect(pending.json().data.items).toHaveLength(1);
    const claimId = pending.json().data.items[0].id;

    const claimed = await server.inject({
      method: 'POST',
      url: `/api/frame-claims/${encodeURIComponent(code ?? '')}/claim`,
      headers: { host: '10.0.0.10:18082' },
      payload: {
        name: 'Kitchen Frame',
        alias: 'kitchen-frame',
        previewOrientation: 'portrait',
      },
    });
    expect(claimed.statusCode).toBe(200);
    expect(claimed.json().data.device.alias).toBe('kitchen-frame');
    expect(claimed.json().data.localFrameUrl).toBe('http://10.0.0.10:18082/f/kitchen-frame');
    expect(claimed.json().data.externalFrameUrl).toBe('https://frame.example.com/f/kitchen-frame');

    const status = await server.inject({
      method: 'GET',
      url: `/api/frame-claims/${claimId}`,
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().data.status).toBe('claimed');
    expect(status.json().data.framePath).toBe('/f/kitchen-frame');

    const frame = await server.inject({
      method: 'GET',
      url: '/f/kitchen-frame',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
    });
    expect(frame.statusCode).toBe(200);
    expect(frame.body).toContain('var deviceId = "kitchen_frame"');

    await server.close();
  });

  it('manages multiple devices with separate frame state', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const created = await server.inject({
      method: 'POST',
      url: '/api/devices',
      headers: { host: '10.0.0.10:18082' },
      payload: { id: 'kitchen', name: 'Kitchen Frame' },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().data.device.id).toBe('kitchen');
    expect(created.json().data.device.previewOrientation).toBe('landscape');
    expect(created.json().data.frameUrl).toBe('http://10.0.0.10:18082/frame/kitchen');

    const kitchenUpdate = await server.inject({
      method: 'PUT',
      url: '/api/frame/kitchen/state',
      payload: { durationSeconds: 120, layout: 'splitview' },
    });
    expect(kitchenUpdate.statusCode).toBe(200);

    const kitchenState = await server.inject({
      method: 'GET',
      url: '/api/frame/kitchen/state',
      headers: { host: '10.0.0.10:18082' },
    });
    const lenovoState = await server.inject({
      method: 'GET',
      url: '/api/frame/lenovo/state',
      headers: { host: '10.0.0.10:18082' },
    });

    expect(kitchenState.statusCode).toBe(200);
    expect(kitchenState.json().data.durationSeconds).toBe(120);
    expect(kitchenState.json().data.layout).toBe('splitview');
    expect(lenovoState.json().data.durationSeconds).toBe(60);
    expect(lenovoState.json().data.layout).toBe('single');

    await server.close();
  });

  it('updates and deletes console-managed devices', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    await server.inject({
      method: 'POST',
      url: '/api/devices',
      headers: { host: '10.0.0.10:18082' },
      payload: { id: 'office', name: 'Office Frame' },
    });

    const updated = await server.inject({
      method: 'PATCH',
      url: '/api/devices/office',
      headers: { host: '10.0.0.10:18082' },
      payload: {
        name: 'Office Desk',
        alias: 'office-desk',
        networkMode: 'local',
        previewOrientation: 'portrait',
        localControllerBaseUrl: 'http://10.0.0.11:18082/',
        localKioskBaseUrl: 'http://10.0.0.11:3000/',
        pollIntervalSeconds: 15,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.device.name).toBe('Office Desk');
    expect(updated.json().data.device.alias).toBe('office-desk');
    expect(updated.json().data.device.previewOrientation).toBe('portrait');
    expect(updated.json().data.localStableFrameUrl).toBe('http://10.0.0.11:18082/f/office-desk');
    expect(updated.json().data.device.localControllerBaseUrl).toBe('http://10.0.0.11:18082');
    expect(updated.json().data.state.networkMode).toBe('local');

    const defaultDelete = await server.inject({
      method: 'DELETE',
      url: '/api/devices/lenovo',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(defaultDelete.statusCode).toBe(400);

    const deleted = await server.inject({
      method: 'DELETE',
      url: '/api/devices/office',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(deleted.statusCode).toBe(200);

    const missing = await server.inject({
      method: 'GET',
      url: '/api/frame/office/state',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(missing.statusCode).toBe(404);

    await server.close();
  });

  it('edits and deletes a device whose id has uppercase letters from DEFAULT_FRAME_ID', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const headers = { host: '10.0.0.10:18082' };

    let server = createTestServer({ config: { ...config, defaultDevice: { ...config.defaultDevice, id: 'FireHD' } } });
    const renamed = await server.inject({ method: 'PATCH', url: '/api/devices/FireHD', headers, payload: { name: 'Fire HD' } });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().data.device).toMatchObject({ id: 'FireHD', name: 'Fire HD' });
    expect((await server.inject({ method: 'DELETE', url: '/api/devices/FireHD', headers })).json().error.code).toBe('DEFAULT_DEVICE');
    await server.close();

    server = createTestServer({ config });
    const deleted = await server.inject({ method: 'DELETE', url: '/api/devices/FireHD', headers });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().data).toEqual({ deleted: true, deviceId: 'FireHD' });
    expect((await server.inject({ method: 'GET', url: '/frame/FireHD' })).statusCode).toBe(404);
    await server.close();
  });

  it('preserves device URLs when patching remote settings only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const updated = await server.inject({
      method: 'PATCH',
      url: '/api/devices/lenovo',
      headers: { host: '10.0.0.10:18082' },
      payload: {
        remoteControlType: 'freekiosk',
        remoteApiUrl: 'http://10.0.0.50:8080/',
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.device.localControllerBaseUrl).toBe('http://10.0.0.10:18082');
    expect(updated.json().data.device.localKioskBaseUrl).toBe('http://10.0.0.10:3000');
    expect(updated.json().data.device.remoteApiUrl).toBe('http://10.0.0.50:8080');
    expect(updated.json().data.frameUrl).toBe('http://10.0.0.10:18082/frame/lenovo');

    const cleared = await server.inject({
      method: 'PATCH',
      url: '/api/devices/lenovo',
      headers: { host: '10.0.0.10:18082' },
      payload: {
        remoteApiUrl: null,
      },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().data.device.remoteApiUrl).toBeUndefined();
    expect(cleared.json().data.device.remoteApiConfigured).toBe(false);

    const state = await server.inject({
      method: 'GET',
      url: '/api/frame/lenovo/state',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().data.rendererUrl).toContain('http://10.0.0.10:18082/kiosk-proxy/lenovo/');

    await server.close();
  });

  it('uses device kiosk password override without leaking it through device APIs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = {
      ...buildConfig(dir),
      kioskPassword: 'global-secret',
    };
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', { kioskPassword: 'device-secret' });
    const server = createTestServer({ config, store });

    const state = await server.inject({
      method: 'GET',
      url: '/api/frame/lenovo/state',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().data.rendererUrl).toContain('password=device-secret');
    expect(state.json().data.rendererUrl).not.toContain('global-secret');

    const devices = await server.inject({
      method: 'GET',
      url: '/api/devices',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(devices.statusCode).toBe(200);
    const item = devices.json().data.items.find((device: { id: string }) => device.id === 'lenovo');
    expect(item.kioskPasswordConfigured).toBe(true);
    expect(item.kioskPasswordSource).toBe('device');
    expect(JSON.stringify(item)).not.toContain('device-secret');

    await server.close();
  });

  it('blocks device management from the external controller host', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'POST',
      url: '/api/devices',
      headers: { host: 'frame.example.com', 'x-forwarded-proto': 'https' },
      payload: { id: 'remote', name: 'Remote Frame' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('CONSOLE_FORBIDDEN');
    await server.close();
  });

  it('sends FreeKiosk remote commands for configured frames', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const requests: Array<{ method?: string; url?: string; body?: unknown; apiKey?: string | string[] }> = [];
    const remote = createHttpServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => {
        raw += String(chunk);
      });
      request.on('end', () => {
        requests.push({
          method: request.method,
          url: request.url,
          body: raw ? JSON.parse(raw) : undefined,
          apiKey: request.headers['x-api-key'],
        });
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(request.url === '/api/status'
          ? { success: true, data: { audio: { volume: 13 } } }
          : { success: true, data: { executed: true, command: 'remoteKey' } }));
      });
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));

    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const remotePort = (remote.address() as AddressInfo).port;
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: `http://127.0.0.1:${remotePort}`,
      remoteApiKey: 'test-key',
    });
    const server = createTestServer({ config, store });

    const response = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'screen-on' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.endpoint).toBe('/api/screen/on');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/api/screen/on',
      apiKey: 'test-key',
    });

    const volume = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'volume-up' },
    });

    // An absolute step from the volume the device reports, not a volume key Android may drop.
    expect(volume.statusCode).toBe(200);
    expect(volume.json().data.endpoint).toBe('/api/volume');
    expect(requests).toHaveLength(3);
    expect(requests[1]).toMatchObject({ method: 'GET', url: '/api/status', apiKey: 'test-key' });
    expect(requests[2]).toMatchObject({ method: 'POST', url: '/api/volume', body: { value: 23 }, apiKey: 'test-key' });

    const deviceMute = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'device-mute-toggle' },
    });

    expect(deviceMute.statusCode).toBe(200);
    expect(deviceMute.json().data.endpoint).toBe('/api/remote/keyboard/mute');
    expect(requests).toHaveLength(4);
    expect(requests[3]).toMatchObject({
      method: 'POST',
      url: '/api/remote/keyboard/mute',
      apiKey: 'test-key',
    });

    const dpadUp = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'dpad-up' },
    });

    expect(dpadUp.statusCode).toBe(200);
    expect(dpadUp.json().data.endpoint).toBe('/api/remote/up');
    expect(requests).toHaveLength(5);
    expect(requests[4]).toMatchObject({
      method: 'POST',
      url: '/api/remote/up',
      apiKey: 'test-key',
    });

    const mute = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'mute-toggle' },
    });

    expect(mute.statusCode).toBe(200);
    expect(mute.json().data.frameEvent).toBeNull();
    expect(mute.json().data.remoteFallback.endpoint).toBe('/api/js');
    expect(mute.json().data.remoteFallback.result.strategy).toBe('webview-js');
    expect(requests).toHaveLength(6);
    expect(requests[5]).toMatchObject({
      method: 'POST',
      url: '/api/js',
      apiKey: 'test-key',
    });
    expect(requests[5].body).toMatchObject({
      code: expect.stringContaining('mute-toggle'),
    });

    const muteOn = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'mute-on' },
    });

    expect(muteOn.statusCode).toBe(200);
    expect(muteOn.json().data.command).toBe('mute-on');
    expect(muteOn.json().data.frameEvent.delivered).toBe(0);
    expect(muteOn.json().data.remoteFallback.endpoint).toBe('/api/js');
    expect(muteOn.json().data.remoteFallback.result.strategy).toBe('webview-js');
    expect(store.getFrameState('lenovo')?.kioskVideoMuted).toBe(true);
    expect(requests).toHaveLength(7);
    expect(requests[6]).toMatchObject({
      method: 'POST',
      url: '/api/js',
      apiKey: 'test-key',
    });
    expect(requests[6].body).toMatchObject({
      code: expect.stringContaining('mute-on'),
    });
    expect(requests[6].body).toMatchObject({
      code: expect.stringContaining('api.setMuted(muted)'),
    });

    const muteOff = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'mute-off' },
    });

    expect(muteOff.statusCode).toBe(200);
    expect(muteOff.json().data.command).toBe('mute-off');
    expect(muteOff.json().data.frameEvent.delivered).toBe(0);
    expect(muteOff.json().data.remoteFallback.endpoint).toBe('/api/js');
    expect(store.getFrameState('lenovo')?.kioskVideoMuted).toBe(false);
    expect(requests).toHaveLength(8);
    expect(requests[7]).toMatchObject({
      method: 'POST',
      url: '/api/js',
      apiKey: 'test-key',
    });
    expect(requests[7].body).toMatchObject({
      code: expect.stringContaining('mute-off'),
    });

    await server.close();
    await new Promise<void>((resolve) => remote.close(() => resolve()));
  });

  it('falls back to the verified auto FreeKiosk endpoint when the manual URL fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: 'http://10.0.0.99:8080',
      remoteApiAutoPort: 8080,
      lastSeenIp: '10.0.0.44',
      lastSeenAt: '2026-06-07T00:00:00.000Z',
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('http://10.0.0.99:8080')) {
        throw new Error('manual endpoint down');
      }
      if (url === 'http://10.0.0.44:8080/api/screen/on') {
        return new Response(JSON.stringify({ success: true, data: { executed: true } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });
    const server = createTestServer({ config, store });

    try {
      const response = await server.inject({
        method: 'POST',
        url: '/api/frames/lenovo/command',
        payload: { command: 'screen-on' },
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.baseUrl).toBe('http://10.0.0.44:8080');
      expect(response.json().data.source).toBe('auto');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      fetchMock.mockRestore();
      await server.close();
    }
  });

  it('proxies FreeKiosk status, brightness, and volume controls', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const requests: Array<{ method?: string; url?: string; body?: unknown; apiKey?: string | string[] }> = [];
    const remote = createHttpServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => {
        raw += String(chunk);
      });
      request.on('end', () => {
        requests.push({
          method: request.method,
          url: request.url,
          body: raw ? JSON.parse(raw) as unknown : undefined,
          apiKey: request.headers['x-api-key'],
        });
        response.setHeader('content-type', 'application/json');

        if (request.url === '/') {
          response.end(JSON.stringify({
            success: true,
            data: {
              endpoints: {
                GET: ['/api/status - Full device status', '/api/sensors - Device sensors'],
                POST: ['/api/brightness - Set brightness {value: 0-100}', '/api/volume - Set volume {value: 0-100}'],
              },
            },
          }));
          return;
        }

        if (request.url === '/api/status') {
          response.end(JSON.stringify({
            success: true,
            data: {
              screen: { on: true, brightness: 55 },
              audio: { volume: 42 },
              sensors: { light: 123, proximity: 0 },
              autoBrightness: { enabled: false, min: 0, max: 100, currentLightLevel: 123 },
            },
          }));
          return;
        }

        if (request.url === '/api/brightness' || request.url === '/api/volume') {
          response.end(JSON.stringify({ success: true, data: { executed: true } }));
          return;
        }

        response.statusCode = 404;
        response.end(JSON.stringify({ success: false, error: 'Endpoint not found' }));
      });
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));

    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const remotePort = (remote.address() as AddressInfo).port;
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: `http://127.0.0.1:${remotePort}`,
      remoteApiKey: 'test-key',
    });
    const server = createTestServer({ config, store });

    const status = await server.inject({
      method: 'GET',
      url: '/api/frames/lenovo/remote/status',
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().data.status.screen.brightness).toBe(55);
    expect(status.json().data.status.audio.volume).toBe(42);
    expect(status.json().data.status.sensors.light).toBe(123);
    expect(status.json().data.capabilities.autoBrightnessStatus).toBe(true);
    expect(status.json().data.capabilities.autoBrightnessControl).toBe(false);

    const brightness = await server.inject({
      method: 'PUT',
      url: '/api/frames/lenovo/remote/brightness',
      payload: { value: 61 },
    });
    expect(brightness.statusCode).toBe(200);
    expect(brightness.json().data.endpoint).toBe('/api/brightness');
    expect(brightness.json().data.brightnessRestoreValue).toBe(61);
    expect(store.getDevice('lenovo')?.remoteBrightnessRestoreValue).toBe(61);

    const volumeStarted = Date.now();
    const volume = await server.inject({
      method: 'PUT',
      url: '/api/frames/lenovo/remote/volume',
      payload: { value: 33 },
    });
    expect(volume.statusCode).toBe(200);
    expect(volume.json().data.endpoint).toBe('/api/volume');
    // Replies only once FreeKiosk's status has had time to report the new volume (REMOTE_VOLUME_SETTLE_MS).
    expect(Date.now() - volumeStarted).toBeGreaterThanOrEqual(390);

    expect(requests).toEqual([
      { method: 'GET', url: '/api/status', body: undefined, apiKey: 'test-key' },
      { method: 'GET', url: '/', body: undefined, apiKey: 'test-key' },
      { method: 'POST', url: '/api/brightness', body: { value: 61 }, apiKey: 'test-key' },
      { method: 'POST', url: '/api/volume', body: { value: 33 }, apiKey: 'test-key' },
    ]);

    await server.close();
    await new Promise<void>((resolve) => remote.close(() => resolve()));
  });

  it('records explicit playback state only after the frame acknowledges it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const events = new FrameEventHub();
    const issued: FrameCommand[] = [];
    mockAcknowledgedFrame(events, issued);
    const server = createTestServer({ config, store, events });

    const pause = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'pause' },
    });

    expect(pause.statusCode).toBe(200);
    expect(pause.json().data.frameEvent).toMatchObject({
      delivered: 1,
      acknowledged: true,
      acknowledgement: { success: true, playbackState: 'paused' },
    });
    expect(store.getFrameState('lenovo')?.playbackState).toBe('paused');

    const play = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'play' },
    });

    expect(play.statusCode).toBe(200);
    expect(store.getFrameState('lenovo')?.playbackState).toBe('playing');
    expect(issued).toEqual(['pause', 'play']);
    await server.close();
  });

  it('rejects a renderer suspension that the connected frame cannot apply', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: 'http://127.0.0.1:1',
    });
    const events = new FrameEventHub();
    vi.spyOn(events, 'issueCommand').mockReturnValue({
      event: {
        command: 'renderer-suspend',
        commandId: '00000000-0000-4000-8000-000000000001',
        ackToken: 'ack-token-valid-for-tests',
        issuedAt: '2026-07-24T00:00:00.000Z',
      },
      connectedClients: 1,
      delivered: 1,
    });
    vi.spyOn(events, 'waitForCommandAck').mockResolvedValue({
      commandId: '00000000-0000-4000-8000-000000000001',
      success: false,
      acknowledgedAt: '2026-07-24T00:00:00.100Z',
      rendererSuspended: false,
      error: 'Renderer could not be suspended.',
    });
    const server = createTestServer({ config, store, events });

    const response = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'screen-off' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatchObject({
      code: 'FRAME_COMMAND_REJECTED',
      message: 'Renderer could not be suspended.',
    });
    expect(store.getFrameState('lenovo')?.rendererSuspended).toBe(false);
    await server.close();
  });

  it('captures and restores FreeKiosk brightness across screen power cycles', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const requests: Array<{ method?: string; url?: string; body?: unknown; apiKey?: string | string[] }> = [];
    const remote = createHttpServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => {
        raw += String(chunk);
      });
      request.on('end', () => {
        requests.push({
          method: request.method,
          url: request.url,
          body: raw ? JSON.parse(raw) as unknown : undefined,
          apiKey: request.headers['x-api-key'],
        });
        response.setHeader('content-type', 'application/json');

        if (request.url === '/api/status') {
          response.end(JSON.stringify({
            success: true,
            data: {
              screen: { on: true, brightness: 37 },
              audio: { volume: 33 },
            },
          }));
          return;
        }

        if (
          request.url === '/api/screen/off'
          || request.url === '/api/screen/on'
          || request.url === '/api/brightness'
          || request.url === '/api/volume'
        ) {
          response.end(JSON.stringify({ success: true, data: { executed: true } }));
          return;
        }

        response.statusCode = 404;
        response.end(JSON.stringify({ success: false, error: 'Endpoint not found' }));
      });
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));

    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const remotePort = (remote.address() as AddressInfo).port;
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: `http://127.0.0.1:${remotePort}`,
      remoteApiKey: 'test-key',
    });
    const events = new FrameEventHub();
    const issued: FrameCommand[] = [];
    mockAcknowledgedFrame(events, issued);
    const server = createTestServer({ config, store, events });

    const off = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'screen-off' },
    });

    expect(off.statusCode).toBe(200);
    expect(off.json().data.endpoint).toBe('/api/screen/off');
    expect(off.json().data.brightnessRestore).toMatchObject({
      action: 'capture',
      captured: true,
      value: 37,
    });
    expect(off.json().data.deviceMute).toMatchObject({
      action: 'mute',
      muted: true,
      changed: true,
      endpoint: '/api/volume',
    });
    expect(off.json().data.rendererSuspend).toMatchObject({
      previous: 'active',
      current: 'suspended',
      frameEvent: { delivered: 1, acknowledged: true },
    });
    expect(store.getFrameState('lenovo')?.rendererSuspended).toBe(true);
    expect(store.getDevice('lenovo')?.remoteBrightnessRestoreValue).toBe(37);

    const on = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'screen-on' },
    });

    expect(on.statusCode).toBe(200);
    expect(on.json().data.endpoint).toBe('/api/screen/on');
    expect(on.json().data.brightnessRestore).toMatchObject({
      action: 'restore',
      restored: true,
      value: 37,
      endpoint: '/api/brightness',
    });
    expect(on.json().data.rendererResume).toMatchObject({
      previous: 'suspended',
      current: 'active',
      frameEvent: { delivered: 1, acknowledged: true },
    });
    expect(store.getFrameState('lenovo')?.rendererSuspended).toBe(false);
    expect(issued).toEqual(['renderer-suspend', 'renderer-resume']);

    expect(requests).toEqual([
      { method: 'GET', url: '/api/status', body: undefined, apiKey: 'test-key' },
      { method: 'POST', url: '/api/volume', body: { value: 0 }, apiKey: 'test-key' },
      { method: 'POST', url: '/api/screen/off', body: undefined, apiKey: 'test-key' },
      { method: 'POST', url: '/api/screen/on', body: undefined, apiKey: 'test-key' },
      { method: 'POST', url: '/api/brightness', body: { value: 37 }, apiKey: 'test-key' },
    ]);

    await server.close();
    await new Promise<void>((resolve) => remote.close(() => resolve()));
  });

  it('does not toggle device mute during screen off when FreeKiosk is already muted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const requests: Array<{ method?: string; url?: string; body?: unknown; apiKey?: string | string[] }> = [];
    const remote = createHttpServer((request, response) => {
      request.on('data', () => {});
      request.on('end', () => {
        requests.push({
          method: request.method,
          url: request.url,
          body: undefined,
          apiKey: request.headers['x-api-key'],
        });
        response.setHeader('content-type', 'application/json');

        if (request.url === '/api/status') {
          response.end(JSON.stringify({
            success: true,
            data: {
              screen: { on: true, brightness: 42 },
              audio: { muted: true, volume: 44 },
            },
          }));
          return;
        }

        if (request.url === '/api/screen/off') {
          response.end(JSON.stringify({ success: true, data: { executed: true } }));
          return;
        }

        response.statusCode = 404;
        response.end(JSON.stringify({ success: false, error: 'Endpoint not found' }));
      });
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));

    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const remotePort = (remote.address() as AddressInfo).port;
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: `http://127.0.0.1:${remotePort}`,
      remoteApiKey: 'test-key',
    });
    const server = createTestServer({ config, store });

    const response = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'screen-off' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.deviceMute).toMatchObject({
      action: 'mute',
      muted: true,
      changed: false,
      endpoint: '/api/status',
    });
    expect(requests).toEqual([
      { method: 'GET', url: '/api/status', body: undefined, apiKey: 'test-key' },
      { method: 'POST', url: '/api/screen/off', body: undefined, apiKey: 'test-key' },
    ]);

    await server.close();
    await new Promise<void>((resolve) => remote.close(() => resolve()));
  });

  it('rejects renderer commands when no browser or remote backend can execute them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'mute-toggle' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('FRAME_COMMAND_UNDELIVERED');
    await server.close();
  });

  it('rejects screen commands when no remote backend is configured', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const response = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/command',
      payload: { command: 'screen-off' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('REMOTE_NOT_CONFIGURED');
    const store = new JsonStore(config.storePath, config.defaultDevice);
    expect(store.getFrameState('lenovo')?.rendererSuspended).toBe(false);
    await server.close();
  });

  it('proxies immich-kiosk through the controller origin', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const kioskRequests: string[] = [];
    const kiosk = createHttpServer((request, response) => {
      kioskRequests.push(request.url ?? '');
      if (request.url?.startsWith('/style.css')) {
        response.setHeader('content-type', 'text/css');
        response.end('body{background-image:url("/image")}.frame--background{position:absolute;inset:-5%}.frame--background img{width:100%;height:100%;object-fit:cover}');
        return;
      }
      if (request.url?.startsWith('/kiosk.js')) {
        response.setHeader('content-type', 'text/javascript');
        response.end('const dataAttr = /^data-[\\w]+$/; navigator.serviceWorker.register("/assets/js/sw.js"); fetch("/health",{cache:"no-store"}); if (/^\\/asset\\/(new|offline|previous)$/.test(path)) startPolling();');
        return;
      }
      if (request.url?.startsWith('/video')) {
        response.statusCode = request.headers.range ? 206 : 200;
        response.setHeader('accept-ranges', 'bytes');
        response.setHeader('content-range', 'bytes 0-3/8');
        response.setHeader('content-length', '4');
        response.setHeader('content-type', 'video/mp4');
        response.end(Buffer.from([0, 1, 2, 3]));
        return;
      }
      if (request.url?.startsWith('/image')) {
        response.setHeader('content-type', 'image/gif');
        response.end(Buffer.from([71, 73, 70, 56, 57, 97]));
        return;
      }
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end('<link href="/style.css"><script src="/kiosk.js"></script><main hx-post="/asset/new"><img src="/image"></main>');
    });
    await new Promise<void>((resolve) => kiosk.listen(0, '127.0.0.1', resolve));

    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    const kioskPort = (kiosk.address() as AddressInfo).port;
    store.updateDevice('lenovo', {
      localKioskBaseUrl: `http://127.0.0.1:${kioskPort}`,
    });
    const server = createTestServer({ config, store });

    const state = await server.inject({
      method: 'GET',
      url: '/api/frame/lenovo/state',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().data.rendererUrl).toContain('http://10.0.0.10:18082/kiosk-proxy/lenovo/');

    const html = await server.inject({
      method: 'GET',
      url: '/kiosk-proxy/lenovo/?duration=60',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(html.statusCode).toBe(200);
    expect(html.headers['cache-control']).toBe('no-store, max-age=0');
    expect(html.body).toContain('href="/kiosk-proxy/lenovo/style.css?_ifc=');
    expect(html.body).toContain('src="/kiosk-proxy/lenovo/kiosk.js?_ifc=');
    expect(html.body).toContain('hx-post="/kiosk-proxy/lenovo/asset/new"');
    expect(html.body).toContain('src="/kiosk-proxy/lenovo/image"');

    const css = await server.inject({
      method: 'GET',
      url: '/kiosk-proxy/lenovo/style.css?_ifc=test',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(css.statusCode).toBe(200);
    expect(css.headers['cache-control']).toBe('no-store, max-age=0');
    expect(css.body).toContain('url("/kiosk-proxy/lenovo/image")');
    expect(css.body).toContain('legacy Android WebView background-fill fix');
    expect(css.body).toContain('.frame--background img');
    expect(css.body).toContain('-webkit-transform: translateZ(0)');
    expect(css.body).toContain('bottom slide-up image description treatment');
    expect(css.body).toContain('.asset--metadata--description');
    expect(css.body).toContain('--ifc-description-scroll-duration');
    expect(css.body).toContain('immich-frame-description-is-long');
    expect(css.body).toContain('immich-frame-description-slide-up');
    // An !important transform on the text outranks the slide-up animation in modern Chromium.
    const textRule = css.body.match(/\n\.asset--metadata--description small \{[^}]*\}/)?.[0] ?? '';
    expect(textRule).toContain('transform: none;');
    expect(textRule).not.toContain('transform: none !important');

    const javascript = await server.inject({
      method: 'GET',
      url: '/kiosk-proxy/lenovo/kiosk.js?_ifc=test',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(javascript.statusCode).toBe(200);
    expect(javascript.headers['cache-control']).toBe('no-store, max-age=0');
    expect(javascript.body).toContain('const dataAttr = /^data-[\\w]+$/;');
    expect(javascript.body).toContain('register("/kiosk-proxy/lenovo/assets/js/sw.js")');
    // immich-kiosk 0.45+ polls /health from JS; unproxied it hits the controller root, 404s, and shows "Reconnecting"
    expect(javascript.body).toContain('fetch("/kiosk-proxy/lenovo/health",');
    expect(javascript.body).toContain('if (/^\\/asset\\/(new|offline|previous)$/.test(path)) startPolling();');
    expect(javascript.body).toContain('early/proxied immich-kiosk asset request lifecycle compatibility');
    expect(javascript.body).toContain('EXACT_ASSET_REQUEST_PATH = /^\\/asset\\/(new|offline|previous)$/');
    expect(javascript.body).toContain('/^\\/kiosk-proxy\\/[^/]+\\/asset\\/(new|offline|previous)$/');
    // A proxied asset request stops immich-kiosk's progress loop before it starts and restarts it after,
    // so Previous never leaves two loops running (Pause then Play was rejected).
    const lifecycle = javascript.body.match(/function installProxyAssetLifecycle\(\) \{[\s\S]*?\n {2}\}\n/)?.[0];
    expect(lifecycle).toBeTruthy();
    const listeners: Record<string, (event: unknown) => void> = {};
    const calls: string[] = [];
    const fakeDocument = { readyState: 'complete', body: { addEventListener: (type: string, fn: (event: unknown) => void) => { listeners[type] = fn; } } };
    const fakeWindow = { kiosk: { stopPolling: () => calls.push('stop'), startPolling: () => calls.push('start') } };
    new Function('document', 'window', `${lifecycle}; installProxyAssetLifecycle();`)(fakeDocument, fakeWindow);
    const request = (path: string) => ({ detail: { pathInfo: { requestPath: path } } });
    listeners['htmx:beforeRequest'](request('/kiosk-proxy/lenovo/asset/previous'));
    listeners['htmx:afterRequest'](request('/kiosk-proxy/lenovo/asset/previous'));
    listeners['htmx:beforeRequest'](request('/kiosk-proxy/lenovo/weather'));
    expect(calls).toEqual(['stop', 'start']);
    expect(javascript.body).toContain('image description overflow helper');
    expect(javascript.body).toContain('ifc_description_scroll_duration');
    expect(javascript.body).toContain('ifc_description_scroll_speed');
    expect(javascript.body).toContain('ifc_description_start_delay');
    expect(javascript.body).toContain('immich-frame-description-animation-style');
    expect(javascript.body).toContain('immich-frame-description-is-long');
    expect(javascript.body).not.toContain('/kiosk-proxy/lenovo/^data');

    const video = await server.inject({
      method: 'GET',
      url: '/kiosk-proxy/lenovo/video/asset-1',
      headers: { host: '10.0.0.10:18082', range: 'bytes=0-3' },
    });
    expect(video.statusCode).toBe(206);
    expect(video.headers['accept-ranges']).toBe('bytes');
    expect(video.headers['content-range']).toBe('bytes 0-3/8');
    expect(video.headers['content-length']).toBe('4');
    expect(video.headers['content-type']).toContain('video/mp4');
    expect(video.body.length).toBe(4);

    const image = await server.inject({
      method: 'GET',
      url: '/kiosk-proxy/lenovo/image',
      headers: { host: '10.0.0.10:18082' },
    });
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toContain('image/gif');
    expect(image.body).toBe('GIF89a');

    expect(kioskRequests).toContain('/?duration=60');
    expect(kioskRequests).toContain('/style.css?_ifc=test');
    expect(kioskRequests).toContain('/kiosk.js?_ifc=test');
    expect(kioskRequests).toContain('/video/asset-1');
    expect(kioskRequests).toContain('/image');

    await server.close();
    await new Promise<void>((resolve) => kiosk.close(() => resolve()));
  });

  it('serves one immich-kiosk photo for the frame filters at /frame/:id/image', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const kioskRequests: string[] = [];
    let kioskStatus = 200;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const kioskRequestIds: unknown[] = [];
    const kiosk = createHttpServer((request, response) => {
      kioskRequests.push(request.url ?? '');
      kioskRequestIds.push(request.headers['x-request-id']);
      response.statusCode = kioskStatus;
      if (kioskStatus !== 200) {
        response.setHeader('content-type', 'application/json');
        response.end('{"message":"Internal Server Error"}');
        return;
      }
      response.setHeader('content-type', 'image/jpeg');
      response.setHeader('x-immich-asset-id', 'asset-1');
      response.end(jpeg);
    });
    await new Promise<void>((resolve) => kiosk.listen(0, '127.0.0.1', resolve));

    const config = { ...buildConfig(dir), kioskPassword: 'kiosk-secret' };
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', {
      alias: 'living-room',
      localKioskBaseUrl: `http://127.0.0.1:${(kiosk.address() as AddressInfo).port}/kiosk`,
    });
    store.updateFrameState('lenovo', (state) => ({
      ...state,
      activeAlbumIds: ['album-1'],
      activePersonIds: ['person-1'],
      filterNewest: 50,
      layout: 'portrait',
    }));
    const server = createTestServer({ config, store });

    const image = await server.inject({ method: 'GET', url: '/frame/lenovo/image' });
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toBe('image/jpeg');
    expect(image.headers['cache-control']).toContain('no-store');
    expect(image.headers['x-immich-asset-id']).toBe('asset-1');
    expect(image.rawPayload).toEqual(jpeg);
    const first = new URL(kioskRequests[0], 'http://kiosk.local');
    expect(first.pathname).toBe('/kiosk/image');
    expect(first.searchParams.getAll('album')).toEqual(['album-1']);
    expect(first.searchParams.getAll('person')).toEqual(['person-1']);
    expect(first.searchParams.get('filter_newest')).toBe('50');
    expect(first.searchParams.get('layout')).toBe('portrait');
    expect(first.searchParams.get('password')).toBe('kiosk-secret');
    // A fixed request ID per frame lets immich-kiosk step through Newest/Oldest order instead of restarting.
    expect(kioskRequestIds[0]).toBe('immich-frame-controller-lenovo');

    // A profile or filter change applies to the next photo; the client URL stays the same.
    store.updateFrameState('lenovo', (state) => ({ ...state, activeAlbumIds: ['album-2'] }));
    const aliased = await server.inject({ method: 'GET', url: '/f/living-room/image' });
    expect(aliased.statusCode).toBe(200);
    expect(new URL(kioskRequests[1], 'http://kiosk.local').searchParams.getAll('album')).toEqual(['album-2']);
    expect(kioskRequestIds[1]).toBe('immich-frame-controller-lenovo');

    kioskStatus = 500;
    const failed = await server.inject({ method: 'GET', url: '/frame/lenovo/image' });
    expect(failed.statusCode).toBe(502);
    expect(failed.json().error.code).toBe('KIOSK_IMAGE_FAILED');
    expect(failed.body).not.toContain('kiosk-secret');

    const missing = await server.inject({ method: 'GET', url: '/frame/missing/image' });
    expect(missing.statusCode).toBe(404);

    await server.close();
    await new Promise<void>((resolve) => kiosk.close(() => resolve()));
  });

  it('serves the add-on console from root and double-slash setup paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-api-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const server = createTestServer({ config });

    const root = await server.inject({
      method: 'GET',
      url: '/',
      headers: { host: '10.0.0.10:18082' },
    });
    const doubleSlash = await server.inject({
      method: 'GET',
      url: '//setup',
      headers: { host: '10.0.0.10:18082' },
    });
    const doubleSlashRoot = await server.inject({
      method: 'GET',
      url: '//',
      headers: { host: '10.0.0.10:18082' },
    });

    expect(root.statusCode).toBe(200);
    expect(root.body).toContain('Immich Frame Controller');
    expect(doubleSlash.statusCode).toBe(200);
    expect(doubleSlash.body).toContain('Pairing Code');
    expect(doubleSlashRoot.statusCode).toBe(200);
    expect(doubleSlashRoot.body).toContain('Immich Frame Controller');
    await server.close();
  });
});

describe('calendar agenda', () => {
  it('stores the agenda Home Assistant pushes for each frame', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-agenda-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.createDevice({ ...config.defaultDevice, id: 'kitchen', name: 'Kitchen', alias: 'kitchen' });
    const server = createTestServer({ config, store });
    const items = [
      { title: '도윤 수영', start: '2026-10-21T19:00:00+09:00', end: '2026-10-21T20:00:00+09:00', allDay: false },
      { title: '할머니 생신', start: '2026-10-22', end: '2026-10-23', allDay: true },
    ];

    const empty = await server.inject({ method: 'GET', url: '/api/frame/lenovo/agenda' });
    expect(empty.json().data).toEqual({ items: [], locale: 'en', widget: false });
    const invalid = await server.inject({ method: 'PUT', url: '/api/agenda', payload: { items: [{ title: '', start: 'x', allDay: true }], deviceIds: [] } });
    expect(invalid.statusCode).toBe(400);
    // The integration before 0.1.108 sends one agenda for a list of frames
    const legacy = await server.inject({ method: 'PUT', url: '/api/agenda', payload: { items, deviceIds: ['kitchen'], locale: 'ko', widget: true } });
    expect(legacy.statusCode).toBe(200);
    expect(legacy.json().data.updatedAt).toBeTruthy();
    expect((await server.inject({ method: 'GET', url: '/api/frame/kitchen/agenda' })).json().data).toEqual({ items, locale: 'ko', widget: true });
    expect((await server.inject({ method: 'GET', url: '/api/frame/lenovo/agenda' })).json().data).toEqual({ items: [], locale: 'ko', widget: false });

    const saved = await server.inject({
      method: 'PUT',
      url: '/api/agenda',
      payload: { frames: { kitchen: { items: items.slice(1), widget: false }, lenovo: { items, widget: true } }, locale: 'ko' },
    });
    expect(saved.statusCode).toBe(200);
    expect((await server.inject({ method: 'GET', url: '/api/frame/kitchen/agenda' })).json().data).toEqual({ items: items.slice(1), locale: 'ko', widget: false });
    expect((await server.inject({ method: 'GET', url: '/api/frame/lenovo/agenda' })).json().data).toEqual({ items, locale: 'ko', widget: true });
    expect(Object.keys((await server.inject({ method: 'GET', url: '/api/agenda' })).json().data.frames)).toEqual(['kitchen', 'lenovo']);

    // Rain rides along per frame; a plain binary sensor sends only raining
    const rain = { raining: true, started: '2026-07-01T14:00:00+09:00', stopped: null, hour: 4.5, today: 12, radar: 6, recent: [0, 1.5], wet: [0, 10] };
    const withRain = await server.inject({
      method: 'PUT',
      url: '/api/agenda',
      payload: { frames: { kitchen: { items: [], widget: false, rain }, lenovo: { items: [], widget: false, rain: { raining: false } } }, locale: 'ko' },
    });
    expect(withRain.statusCode).toBe(200);
    expect((await server.inject({ method: 'GET', url: '/api/frame/kitchen/agenda' })).json().data).toEqual({ items: [], locale: 'ko', widget: false, rain });
    expect((await server.inject({ method: 'GET', url: '/api/frame/lenovo/agenda' })).json().data.rain)
      .toEqual({ raining: false, started: null, stopped: null, hour: null, today: null, radar: null, recent: [], wet: [] });
    const badRain = await server.inject({
      method: 'PUT',
      url: '/api/agenda',
      payload: { frames: { kitchen: { items: [], rain: { raining: true, started: 'yesterday' } } } },
    });
    expect(badRain.statusCode).toBe(400);
    const page = await server.inject({ method: 'GET', url: '/f/lenovo' });
    expect(page.body).toContain("listen('agenda', setAgenda)");
    expect(page.body).toContain("querySelector('.asset--metadata--description')"); // overlays move above photo descriptions
    expect(page.body).toContain('id="agenda-widget"');
    await server.close();
  });
});

describe('call ICE servers', () => {
  it('hands out cached Cloudflare TURN credentials, drops port 53, and falls back to STUN', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-turn-'));
    tempDirs.push(dir);
    let turnRequests = 0;
    let turnStatus = 201;
    const cloudflare = createHttpServer((request, response) => {
      turnRequests += 1;
      expect(request.url).toBe('/v1/turn/keys/key-1/credentials/generate-ice-servers');
      expect(request.headers.authorization).toBe('Bearer turn-secret');
      response.statusCode = turnStatus;
      response.end(JSON.stringify({
        iceServers: [
          { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
          { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' },
        ],
      }));
    });
    await new Promise<void>((resolve) => cloudflare.listen(0, '127.0.0.1', resolve));
    const port = (cloudflare.address() as AddressInfo).port;
    let iceHeader: string | undefined;
    const frame = createHttpServer((request, response) => {
      iceHeader = request.headers['x-ice-servers'] as string | undefined;
      request.resume();
      request.on('end', () => response.end('v=0\r\nanswer\r\n'));
    });
    await new Promise<void>((resolve) => frame.listen(0, '127.0.0.1', resolve));
    const framePort = (frame.address() as AddressInfo).port;

    const plainConfig = buildConfig(dir);
    const plain = createTestServer({ config: plainConfig, store: new JsonStore(plainConfig.storePath, plainConfig.defaultDevice) });
    expect((await plain.inject({ method: 'GET', url: '/api/calls/ice-servers' })).json().data)
      .toEqual({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], turn: false });
    await plain.close();

    const dir2 = mkdtempSync(join(tmpdir(), 'immich-frame-turn2-'));
    tempDirs.push(dir2);
    const config = { ...buildConfig(dir2), turn: { keyId: 'key-1', apiToken: 'turn-secret', apiBaseUrl: `http://127.0.0.1:${port}` } };
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', { remoteApiUrl: `http://127.0.0.1:${framePort}`, micStreamKey: 'k', micStreamPort: framePort });
    const server = createTestServer({ config, store });
    const expected = [
      { urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' },
    ];
    const first = await server.inject({ method: 'GET', url: '/api/calls/ice-servers' });
    expect(first.json().data).toEqual({ iceServers: expected, turn: true });
    const call = await server.inject({ method: 'POST', url: '/api/frames/lenovo/call', payload: { sdp: 'v=0\r\noffer\r\n' } });
    expect(call.statusCode).toBe(200);
    expect(JSON.parse(Buffer.from(iceHeader ?? '', 'base64').toString())).toEqual(expected);
    expect(turnRequests).toBe(1); // the call reused the cached credentials
    expect(first.body).not.toContain('turn-secret');

    // A failing key keeps calls working on STUN
    const dir3 = mkdtempSync(join(tmpdir(), 'immich-frame-turn3-'));
    tempDirs.push(dir3);
    turnStatus = 401;
    const brokenConfig = { ...buildConfig(dir3), turn: config.turn };
    const broken = createTestServer({ config: brokenConfig, store: new JsonStore(brokenConfig.storePath, brokenConfig.defaultDevice) });
    expect((await broken.inject({ method: 'GET', url: '/api/calls/ice-servers' })).json().data.iceServers)
      .toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
    await broken.close();
    await server.close();
    await new Promise<void>((resolve) => cloudflare.close(() => resolve()));
    await new Promise<void>((resolve) => frame.close(() => resolve()));
  });
});

describe('family notices', () => {
  it('stores notices, filters them per frame, and drops expired ones', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-notices-'));
    tempDirs.push(dir);
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.createDevice({ ...config.defaultDevice, id: 'kitchen', name: 'Kitchen', alias: 'kitchen' });
    const server = createTestServer({ config, store });
    const post = (payload: Record<string, unknown>) => server.inject({ method: 'POST', url: '/api/notices', payload });

    expect((await post({ text: '   ' })).statusCode).toBe(400);
    expect((await post({ text: 'hi', deviceIds: ['nope'] })).json().error.code).toBe('FRAME_NOT_FOUND');
    expect((await post({ text: 'hi', until: '2020-01-01T00:00:00Z' })).statusCode).toBe(400);

    const everyone = await post({ text: '  🍽️ 저녁 7시 외식  ' });
    expect(everyone.statusCode).toBe(200);
    expect(everyone.json().data).toMatchObject({ text: '🍽️ 저녁 7시 외식', deviceIds: [] });
    const until = new Date(Date.now() + 60_000).toISOString();
    const kitchenOnly = await post({ text: '세탁 끝', deviceIds: ['kitchen'], until });
    expect(kitchenOnly.json().data.until).toBe(until);

    const lenovo = await server.inject({ method: 'GET', url: '/api/frame/lenovo/notices' });
    expect(lenovo.json().data.items.map((n: { text: string }) => n.text)).toEqual(['🍽️ 저녁 7시 외식']);
    const kitchen = await server.inject({ method: 'GET', url: '/api/frame/kitchen/notices' });
    expect(kitchen.json().data.items).toEqual([
      { id: everyone.json().data.id, text: '🍽️ 저녁 7시 외식' },
      { id: kitchenOnly.json().data.id, text: '세탁 끝', until },
    ]);
    expect((await server.inject({ method: 'GET', url: '/api/frame/nope/notices' })).statusCode).toBe(404);

    // Expired notices disappear without being deleted explicitly
    const realNow = Date.now;
    Date.now = () => realNow() + 120_000;
    try {
      const later = await server.inject({ method: 'GET', url: '/api/notices' });
      expect(later.json().data.items.map((n: { text: string }) => n.text)).toEqual(['🍽️ 저녁 7시 외식']);
    } finally {
      Date.now = realNow;
    }

    const patch = (id: string, payload: Record<string, unknown>) => server.inject({ method: 'PATCH', url: `/api/notices/${id}`, payload });
    const kitchenId = kitchenOnly.json().data.id;
    expect((await patch(kitchenId, { text: ' ' })).statusCode).toBe(400);
    expect((await patch(kitchenId, { deviceIds: ['nope'] })).json().error.code).toBe('FRAME_NOT_FOUND');
    expect((await patch('missing', { text: 'x' })).json().error.code).toBe('NOTICE_NOT_FOUND');
    const edited = await patch(kitchenId, { text: '세탁 끝! 널어주세요', deviceIds: [] });
    expect(edited.json().data).toMatchObject({ text: '세탁 끝! 널어주세요', deviceIds: [], until });
    expect((await server.inject({ method: 'GET', url: '/api/frame/lenovo/notices' })).json().data.items).toHaveLength(2);
    expect((await patch(kitchenId, { until: null })).json().data.until).toBeUndefined();
    expect((await patch(kitchenId, { text: '세탁 끝', deviceIds: ['kitchen'], until })).json().data.until).toBe(until);

    const removed = await server.inject({ method: 'DELETE', url: `/api/notices/${everyone.json().data.id}` });
    expect(removed.statusCode).toBe(200);
    expect((await server.inject({ method: 'DELETE', url: `/api/notices/${everyone.json().data.id}` })).statusCode).toBe(404);
    expect(store.getNotices().map((n) => n.text)).toEqual(['세탁 끝']);

    const page = await server.inject({ method: 'GET', url: '/f/lenovo' });
    expect(page.headers['cache-control']).toContain('no-store');
    expect(page.body).toContain('state.pageVersion !== pageVersion');
    expect(page.body).toContain("src.replace(/\\?.*$/, '')"); // a lost backslash made this an invalid regex
    expect(page.body).toContain('if (Date.now() - lastEventAt > 70000) connectEvents();');
    const frameState = await server.inject({ method: 'GET', url: '/api/frame/lenovo/state' });
    expect(frameState.json().data.pageVersion).toBeTruthy();
    expect(page.body).toContain('id="notice"');
    expect(page.body).toContain("listen('notices'");
    // A fresh renderer gets the controller's Kiosk Video Mute state back
    expect(page.body).toContain('applyVideoMutedState(desiredVideoMuted)');
    expect(page.body).toContain('setInterval(checkVideoStall, 2000)');
    expect(page.body).toContain('setInterval(checkRendererStuck, 5000)');
    const diag = await server.inject({ method: 'POST', url: '/api/frame/lenovo/diag', payload: { reason: 'renderer-stuck', frames: 2 } });
    expect(diag.statusCode).toBe(204);
    expect((await server.inject({ method: 'POST', url: '/api/frame/nope/diag', payload: {} })).statusCode).toBe(404);
    await server.close();
  });
});

describe('frame mic and speaker', () => {
  it('relays a call offer to the Frame Mic app and returns its answer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-call-'));
    tempDirs.push(dir);
    const seen: Array<{ method?: string; url?: string; type?: string; body: string }> = [];
    let enabled = false;
    let volume = 0; // Screen Off muted the frame
    let screenOn = false;
    const frame = createHttpServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => { raw += chunk; });
      request.on('end', () => {
        seen.push({ method: request.method, url: request.url, type: request.headers['content-type'], body: raw });
        const url = new URL(request.url ?? '/', 'http://frame.local');
        if (url.pathname === '/call') {
          response.statusCode = enabled ? 200 : 423;
          response.end(enabled ? 'v=0\r\no=answer\r\na=end\r\n' : 'mic stream is off\n');
          return;
        }
        response.setHeader('Content-Type', 'application/json');
        // The same server stands in for FreeKiosk's REST API
        if (url.pathname === '/api/status') {
          response.end(JSON.stringify({ success: true, data: { audio: { volume }, screen: { on: screenOn } } }));
          return;
        }
        if (url.pathname === '/api/volume') {
          volume = JSON.parse(raw).value;
          response.end(JSON.stringify({ success: true, data: { executed: true } }));
          return;
        }
        if (url.pathname.startsWith('/api/screen')) {
          screenOn = url.pathname.endsWith('/on');
          response.end(JSON.stringify({ success: true, data: { executed: true } }));
          return;
        }
        response.end(JSON.stringify({ version: '0.6', enabled, call: 'idle' }));
      });
    });
    await new Promise<void>((resolve) => frame.listen(0, '127.0.0.1', resolve));
    const port = (frame.address() as AddressInfo).port;
    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', {
      remoteControlType: 'freekiosk',
      remoteApiUrl: `http://127.0.0.1:${port}`,
      micStreamKey: 'mic-secret',
      micStreamPort: port,
    });
    const server = createTestServer({ config, store });
    const offer = 'v=0\r\no=offer\r\na=candidate:1 1 udp 1 192.168.1.5 5000 typ host\r\n';

    const invalid = await server.inject({ method: 'POST', url: '/api/frames/lenovo/call', payload: { sdp: 'hello' } });
    expect(invalid.statusCode).toBe(400);
    const off = await server.inject({ method: 'POST', url: '/api/frames/lenovo/call', payload: { sdp: offer } });
    expect(off.statusCode).toBe(423);
    expect(off.json().error.code).toBe('MIC_DISABLED');
    enabled = true;
    const answered = await server.inject({ method: 'POST', url: '/api/frames/lenovo/call', payload: { sdp: offer } });
    expect(answered.statusCode).toBe(200);
    expect(answered.json().data.sdp).toBe('v=0\r\no=answer\r\na=end\r\n'); // byte-exact, trailing CRLF kept
    // A muted, dark frame is raised and lit for the call, and put back after the hang-up
    await vi.waitFor(() => expect({ volume, screenOn }).toEqual({ volume: 70, screenOn: true }));
    const hangup = await server.inject({ method: 'DELETE', url: '/api/frames/lenovo/call' });
    expect(hangup.statusCode).toBe(200);
    expect(hangup.json().data.call).toBe('idle');
    await vi.waitFor(() => expect({ volume, screenOn }).toEqual({ volume: 0, screenOn: false }), { timeout: 5000 });

    expect(seen.map(({ method, url }) => `${method} ${url}`).filter((line) => /call|hangup|volume|screen/.test(line))).toEqual([
      'POST /call?k=mic-secret',
      'POST /call?k=mic-secret',
      'POST /api/volume',
      'POST /api/screen/on',
      'GET /hangup?k=mic-secret',
      'POST /api/volume',
      'POST /api/screen/off',
    ]);
    expect(seen[1]).toMatchObject({ type: 'application/sdp', body: offer });
    await server.close();
    await new Promise<void>((resolve) => frame.close(() => resolve()));
  });

  it('controls the Frame Mic app and plays audio through FreeKiosk without leaking the mic key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'immich-frame-mic-'));
    tempDirs.push(dir);
    const requests: Array<{ method?: string; url?: string; body?: unknown }> = [];
    let micEnabled = false;
    let micNotify = true;
    // One fake host plays both roles: FreeKiosk REST and the Frame Mic app share the frame's address.
    const frame = createHttpServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => { raw += chunk; });
      request.on('end', () => {
        requests.push({ method: request.method, url: request.url, body: raw ? JSON.parse(raw) : undefined });
        response.setHeader('Content-Type', 'application/json');
        const url = new URL(request.url ?? '/', 'http://frame.local');
        if (['/status', '/enable', '/disable', '/notify'].includes(url.pathname)) {
          if (url.searchParams.get('k') !== 'mic-secret') {
            response.statusCode = 403;
            response.end('forbidden');
            return;
          }
          if (url.pathname === '/enable') micEnabled = true;
          if (url.pathname === '/disable') micEnabled = false;
          if (url.pathname === '/notify') micNotify = url.searchParams.get('on') !== '0';
          response.end(JSON.stringify({ version: '0.5', enabled: micEnabled, notify: micNotify, streaming: false, source: 'MIC' }));
          return;
        }
        if (url.pathname === '/api/audio/play' || url.pathname === '/api/audio/stop') {
          response.end(JSON.stringify({ success: true, data: { executed: true } }));
          return;
        }
        response.statusCode = 404;
        response.end(JSON.stringify({ success: false, error: 'Endpoint not found' }));
      });
    });
    await new Promise<void>((resolve) => frame.listen(0, '127.0.0.1', resolve));
    const port = (frame.address() as AddressInfo).port;

    const config = buildConfig(dir);
    const store = new JsonStore(config.storePath, config.defaultDevice);
    store.updateDevice('lenovo', { remoteControlType: 'freekiosk', remoteApiUrl: `http://127.0.0.1:${port}` });
    const server = createTestServer({ config, store });

    const unconfigured = await server.inject({ method: 'GET', url: '/api/frames/lenovo/mic' });
    expect(unconfigured.statusCode).toBe(400);
    expect(unconfigured.json().error.code).toBe('MIC_NOT_CONFIGURED');

    const patched = await server.inject({
      method: 'PATCH',
      url: '/api/devices/lenovo',
      payload: { micStreamKey: 'mic-secret', micStreamPort: port },
    });
    expect(patched.statusCode).toBe(200);
    const devices = await server.inject({ method: 'GET', url: '/api/devices' });
    expect(devices.body).not.toContain('mic-secret');
    expect(devices.json().data.items[0].micStreamConfigured).toBe(true);

    const status = await server.inject({ method: 'GET', url: '/api/frames/lenovo/mic' });
    expect(status.statusCode).toBe(200);
    expect(status.json().data).toMatchObject({ enabled: false, source: 'MIC' });
    expect(status.json().data.streamUrl).toBe(`http://127.0.0.1:${port}/mic.aac?k=mic-secret`);
    expect(status.json().data.wavUrl).toBe(`http://127.0.0.1:${port}/mic.wav?k=mic-secret`);

    const on = await server.inject({ method: 'PUT', url: '/api/frames/lenovo/mic', payload: { enabled: true } });
    expect(on.json().data.enabled).toBe(true);
    const off = await server.inject({ method: 'PUT', url: '/api/frames/lenovo/mic', payload: { enabled: false } });
    expect(off.json().data.enabled).toBe(false);
    const quiet = await server.inject({ method: 'PUT', url: '/api/frames/lenovo/mic', payload: { notify: false } });
    expect(quiet.json().data.notify).toBe(false);
    const empty = await server.inject({ method: 'PUT', url: '/api/frames/lenovo/mic', payload: {} });
    expect(empty.statusCode).toBe(400);

    const badAudio = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/audio',
      payload: { url: 'ftp://example.com/a.mp3' },
    });
    expect(badAudio.statusCode).toBe(400);
    const play = await server.inject({
      method: 'POST',
      url: '/api/frames/lenovo/audio',
      payload: { url: 'http://192.168.1.26:8123/api/tts_proxy/abc.mp3', volume: 40 },
    });
    expect(play.statusCode).toBe(200);
    const stop = await server.inject({ method: 'POST', url: '/api/frames/lenovo/audio/stop' });
    expect(stop.statusCode).toBe(200);

    expect(requests).toEqual([
      { method: 'GET', url: '/status?k=mic-secret', body: undefined },
      { method: 'GET', url: '/enable?k=mic-secret', body: undefined },
      { method: 'GET', url: '/disable?k=mic-secret', body: undefined },
      { method: 'GET', url: '/notify?on=0&k=mic-secret', body: undefined },
      {
        method: 'POST',
        url: '/api/audio/play',
        body: { url: 'http://192.168.1.26:8123/api/tts_proxy/abc.mp3', loop: false, volume: 40 },
      },
      { method: 'POST', url: '/api/audio/stop', body: undefined },
    ]);

    await server.close();
    await new Promise<void>((resolve) => frame.close(() => resolve()));
  });
});
