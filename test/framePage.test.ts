import { describe, expect, it } from 'vitest';
import { renderFramePage } from '../src/framePage.js';
import type { FrameDevice } from '../src/types.js';

const device: FrameDevice = {
  id: 'lenovo',
  name: 'Lenovo',
  networkMode: 'auto',
  localControllerBaseUrl: 'http://10.0.0.10:18082',
  localKioskBaseUrl: 'http://10.0.0.10:3000',
  pollIntervalSeconds: 20,
};

describe('frame page', () => {
  it('uses the immich-kiosk video mute API before legacy mute fallbacks', () => {
    const html = renderFramePage(device);

    expect(html).toContain('immichKiosk');
    expect(html).toContain('api.setMuted(muted)');
    expect(html).toContain('.navigation--mute');
    expect(html).toContain('toggleVideoMutedDirectly');
    expect(html).toContain("if (command === 'mute-toggle')");
    expect(html).toContain("if (command === 'mute-on')");
    expect(html).toContain("if (command === 'mute-off')");
    expect(html).not.toContain('setTimeout(syncVideoMutedFromKiosk');
  });

  it('unmounts the renderer while suspended and acknowledges commands', () => {
    const html = renderFramePage(device);

    expect(html).toContain("if (command === 'renderer-suspend') return suspendRenderer()");
    expect(html).toContain("if (command === 'renderer-resume') return resumeRenderer()");
    expect(html).toContain('iframe.remove()');
    expect(html).toContain('/commands/ack');
    expect(html).toContain('ackToken: payload.ackToken');
    expect(html).toContain('rendererSuspended: rendererSuspended');
    expect(html).toContain("request.open('POST', ackUrl, true)");
    expect(html).not.toContain('keepalive: true');
  });

  it('reloads the whole page when a renderer reload shows nothing new or the renderer cannot be read', () => {
    const html = renderFramePage(device);
    const watchdog = html.match(/function frameMediaKey\(frame\) \{[\s\S]*?\n {6}function checkRendererStuck\(\) \{[\s\S]*?\n {6}\}\n/)?.[0];
    expect(watchdog).toBeTruthy();

    // Runs the page's watchdog against a fake renderer and clock; returns its tick and what it did.
    const start = (rendererUrl: string) => {
      const env = { now: 0, doc: null as unknown, calls: [] as string[], probeStatus: 200 };
      const XMLHttpRequest = class {
        status = 0;
        onload?: () => void;
        open() {}
        send() {
          env.calls.push('probe');
          this.status = env.probeStatus;
          this.onload?.();
        }
      };
      const window = { location: { href: 'http://10.0.0.10:18082/f/lenovo', origin: 'http://10.0.0.10:18082', reload: () => env.calls.push('page-reload') } };
      const tick = new Function('Date', 'window', 'XMLHttpRequest', 'env', `
        var rendererSuspended = false, iframe = {}, reloadingPage = false, stateUrl = '/api/frame/lenovo/state';
        var lastRendererUrl = ${JSON.stringify(rendererUrl)};
        function iframeDocument() { return env.doc; }
        function readPlaybackState() { return 'playing'; }
        function reportDiag(reason) { env.calls.push('diag:' + reason); }
        function triggerKioskCommand(command) { env.calls.push(command); }
        ${watchdog}
        return checkRendererStuck;
      `)({ now: () => env.now }, window, XMLHttpRequest, env) as () => void;
      return { env, tick };
    };
    const showing = (...srcs: string[]) => ({
      querySelectorAll: () => srcs.map((src) => ({ querySelector: () => ({ getAttribute: () => src }) })),
    });

    // Moves the fake clock (offset, a real clock never reads 0) and runs one watchdog tick
    const at = (run: ReturnType<typeof start>, ms: number) => {
      run.env.now = 1_000_000 + ms;
      run.tick();
    };

    // Stuck on one photo: reload the renderer; it comes back blank and stays so: reload the page
    const stuck = start('http://10.0.0.10:18082/kiosk-proxy/lenovo/?duration=15'); // limit (15 + 300 + 30) s
    stuck.env.doc = showing('a.jpg');
    at(stuck, 0);
    at(stuck, 346_000);
    stuck.env.doc = showing();
    at(stuck, 347_000);
    at(stuck, 693_000);
    expect(stuck.env.calls).toEqual(['diag:renderer-stuck', 'reload', 'diag:renderer-stuck-page-reload', 'probe', 'page-reload']);

    // An unreadable renderer (error page) for a minute: reload the page, but only once the controller answers
    const blind = start('http://10.0.0.10:18082/kiosk-proxy/lenovo/?duration=15');
    blind.env.probeStatus = 0;
    at(blind, 0);
    at(blind, 61_000);
    expect(blind.env.calls).toEqual(['diag:renderer-unreadable', 'probe']);
    blind.env.probeStatus = 200;
    at(blind, 66_000);
    at(blind, 127_000);
    expect(blind.env.calls.slice(2)).toEqual(['diag:renderer-unreadable', 'probe', 'page-reload']);

    // A cross-origin renderer is never readable; that alone is no reason to reload
    const crossOrigin = start('http://10.0.0.10:3000/?duration=15');
    at(crossOrigin, 0);
    at(crossOrigin, 61_000);
    expect(crossOrigin.env.calls).toEqual([]);
  });

  it('supports explicit play and pause commands with state verification', () => {
    const html = renderFramePage(device);

    expect(html).toContain("if (command === 'play') return applyPlaybackState('playing')");
    expect(html).toContain("if (command === 'pause') return applyPlaybackState('paused')");
    expect(html).toContain("doc.body.classList.contains('polling-paused')");
    expect(html).toContain("selector = '.navigation--play-pause");
    expect(html).toContain('previousAssetAvailable');
    expect(html).toContain('if (stateChanged) applyPlaybackState(playbackState)');
  });
});
