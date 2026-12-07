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

  it('shows rain as started, then its intensity with bars, then stopped for half an hour', () => {
    const html = renderFramePage(device);
    const words = html.match(/var agendaWords = \{[\s\S]*?\n {6}\};\n/)?.[0];
    const logic = html.match(/var RAIN_FRESH_MS[\s\S]*?(?=\n {6}function renderRain)/)?.[0];
    expect(words && logic).toBeTruthy();
    const now = Date.parse('2026-07-01T15:00:00+09:00');
    const rainItem = (rain: object | null) => new Function('Date', 'rain', `
      var months = [], agenda = { locale: 'ko-KR', rain: rain };
      ${words}
      function agendaWordsFor() { return agendaWords.ko; }
      ${logic}
      return rainItem();
    `)({ now: () => now, parse: Date.parse }, rain);
    const at = (minutesAgo: number) => new Date(now - minutesAgo * 60000).toISOString();
    const base = { hour: null, today: null, radar: null, recent: [] as number[], wet: [] as number[], stopped: null };

    expect(rainItem(null)).toBeNull();
    expect(rainItem({ ...base, raining: true, started: at(5) })).toMatchObject({ text: '비가 내리기 시작했어요', bars: false });
    // Drizzle under 0.5 mm/h: drops, no rate
    expect(rainItem({ ...base, raining: true, started: at(40), recent: [0, 0], wet: [3, 10] }))
      .toMatchObject({ text: '빗방울이 떨어져요', level: 0, bars: true });
    // 1.5 mm in each of the last two 10-minute bins = 9 mm/h, above the lagging hour total
    expect(rainItem({ ...base, raining: true, started: at(40), hour: 2, recent: [0, 1.5, 1.5], wet: [0, 10, 10] }))
      .toMatchObject({ text: '보통 비 · 시간당 9mm', level: 2 });
    expect(rainItem({ ...base, raining: true, started: at(90), hour: 32.5 })).toMatchObject({ text: '매우 강한 비 · 시간당 32.5mm', level: 4 });
    // The gauge has counted only 0.5 mm in the hour, the radar sees 2 mm/h
    expect(rainItem({ ...base, raining: true, started: at(40), hour: 0.5, radar: 2 })).toMatchObject({ text: '약한 비 · 시간당 2mm', level: 1 });
    expect(rainItem({ ...base, raining: false, started: at(90), stopped: at(10), today: 12.5 }))
      .toMatchObject({ text: '비가 그쳤어요 · 오늘 12.5mm', level: -1 });
    expect(rainItem({ ...base, raining: false, started: at(90), stopped: at(31), today: 12.5 })).toBeNull();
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
