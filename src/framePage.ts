import { FRAME_PAGE_VERSION } from './rendererUrl.js';
import type { FrameDevice } from './types.js';

interface FramePageOptions {
  preview?: boolean;
}

export function renderFramePage(device: FrameDevice, options: FramePageOptions = {}): string {
  const escapedDeviceId = escapeHtml(device.id);
  const previewMode = Boolean(options.preview);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
  <meta name="robots" content="noindex,nofollow">
  <title>${escapeHtml(device.name)}</title>
  <style>
    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      overflow: hidden;
      background: #000;
      color: #d1d5db;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    #renderer {
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
      background: #000;
    }
    #fallback {
      position: fixed;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      background: #000;
      color: #9ca3af;
      font-size: 18px;
    }
    body.empty #fallback {
      display: flex;
    }
    body.suspended #fallback {
      display: none;
    }
    /* Family notices and calendar events: a quiet pill near the bottom center, above immich-kiosk's date line, one at a time.
       WebView 74 safe (no inset/gap/clamp). */
    #notice {
      position: fixed;
      left: 50%;
      bottom: 11vmin;
      z-index: 10;
      max-width: 72vw;
      padding: 1.2vmin 3vmin;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.55);
      box-shadow: 0 0.4vmin 2vmin rgba(0, 0, 0, 0.25);
      color: #fff;
      font-size: 2.8vmin;
      line-height: 1.35;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: 0;
      transform: translateX(-50%);
      transition: opacity 0.6s, bottom 0.6s;
      pointer-events: none;
    }
    #notice.show {
      opacity: 1;
    }
    .chip {
      display: inline-block;
      margin-right: 1.4vmin;
      padding: 0.2vmin 1.5vmin;
      border-radius: 999px;
      line-height: 1.45;
      background: rgba(255, 255, 255, 0.2);
      font-size: 0.82em;
      vertical-align: 0.08em;
    }
    .chip.today {
      background: rgba(255, 183, 77, 0.5);
    }
    .time {
      margin-right: 1.2vmin;
      opacity: 0.8;
    }
    /* Rain in the pill: falling streaks that get denser and faster with the intensity, and 2 hours of
       10-minute bars. Only transforms animate, so the Lenovo WebView keeps it on the compositor. */
    .rain-icon, .rain-bars {
      display: inline-block;
      position: relative;
      height: 2.4vmin;
      vertical-align: -0.3vmin;
      overflow: hidden;
    }
    .rain-icon {
      width: 2.8vmin;
      margin-right: 1.3vmin;
    }
    .rain-icon i {
      position: absolute;
      top: 0;
      width: 0.3vmin;
      height: 1.1vmin;
      border-radius: 0.2vmin;
      background: rgba(160, 205, 255, 0.95);
      animation: rain-fall 1s linear infinite;
    }
    @keyframes rain-fall {
      from { transform: translateY(-2.2vmin); }
      to { transform: translateY(2.6vmin); }
    }
    .rain-icon.lv0 i { width: 0.42vmin; height: 0.5vmin; }
    .rain-icon.lv3 i { height: 1.6vmin; }
    .rain-icon.lv4 i { height: 2.1vmin; }
    .rain-bars {
      width: 9.4vmin;
      margin-left: 1.6vmin;
    }
    .rain-bars i {
      position: absolute;
      bottom: 0;
      width: 0.55vmin;
      border-radius: 0.15vmin 0.15vmin 0 0;
      background: rgba(160, 205, 255, 0.9);
    }
    .rain-bars i.dry {
      background: rgba(255, 255, 255, 0.2);
    }
    body.suspended #notice {
      display: none;
    }
    /* Calendar widget: a small, quiet card with this month and today's notices and events. */
    #agenda-widget {
      position: fixed;
      left: 50%;
      bottom: 11vmin;
      z-index: 10;
      display: none;
      padding: 1.8vmin 2.4vmin;
      border-radius: 2.4vmin;
      background: rgba(60, 64, 72, 0.52);
      box-shadow: 0 0.3vmin 1.8vmin rgba(0, 0, 0, 0.22);
      color: rgba(255, 255, 255, 0.92);
      font-size: 1.85vmin;
      white-space: nowrap;
      transform: translateX(-50%);
      transition: bottom 0.6s;
      pointer-events: none;
    }
    #agenda-widget.show {
      display: flex;
      align-items: flex-start;
    }
    #agenda-widget .cal {
      width: 23vmin;
    }
    #agenda-widget .label {
      margin-bottom: 0.8vmin;
      font-size: 1.45vmin;
      letter-spacing: 0.05em;
      opacity: 0.6;
    }
    #agenda-widget .cal-grid {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      font-size: 1.5vmin;
      line-height: 3vmin;
      text-align: center;
    }
    #agenda-widget .wd {
      font-size: 1.25vmin;
      opacity: 0.5;
    }
    #agenda-widget .sun {
      color: rgba(255, 196, 196, 0.85);
    }
    #agenda-widget .sat {
      color: rgba(196, 214, 255, 0.85);
    }
    #agenda-widget .day {
      position: relative;
    }
    #agenda-widget .day b {
      display: inline-block;
      width: 2.7vmin;
      line-height: 2.7vmin;
      border-radius: 50%;
      font-weight: 400;
    }
    #agenda-widget .day.today b {
      background: rgba(255, 255, 255, 0.24);
      color: #fff;
      font-weight: 600;
    }
    #agenda-widget .day.has::after {
      content: '';
      position: absolute;
      left: 50%;
      bottom: 0.05vmin;
      width: 0.45vmin;
      height: 0.45vmin;
      margin-left: -0.225vmin;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.55);
    }
    #agenda-widget .cal-list {
      min-width: 20vmin;
      max-width: 34vmin;
      margin-left: 2.2vmin;
      padding-left: 2.2vmin;
      border-left: 1px solid rgba(255, 255, 255, 0.12);
    }
    #agenda-widget .row {
      line-height: 3.5vmin;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #agenda-widget .row.empty {
      opacity: 0.55;
    }
    #agenda-widget .chip {
      margin-right: 1vmin;
      padding: 0.1vmin 1.1vmin;
      background: rgba(255, 255, 255, 0.13);
      font-size: 0.8em;
    }
    #agenda-widget .time {
      margin-right: 1vmin;
      opacity: 0.6;
    }
    body.suspended #agenda-widget {
      display: none;
    }
  </style>
</head>
<body class="empty">
  <iframe id="renderer" title="Immich frame renderer" referrerpolicy="no-referrer"></iframe>
  <div id="fallback">Waiting for frame state...</div>
  <div id="notice"></div>
  <div id="agenda-widget"></div>
  <script>
    (function () {
      var deviceId = ${JSON.stringify(escapedDeviceId)};
      var pageVersion = ${JSON.stringify(FRAME_PAGE_VERSION)};
      var reloadingPage = false;
      var stateUrl = '/api/frame/' + encodeURIComponent(deviceId) + '/state';
      var eventsUrl = '/api/frame/' + encodeURIComponent(deviceId) + '/events';
      var ackUrl = '/api/frame/' + encodeURIComponent(deviceId) + '/commands/ack';
      var noticesUrl = '/api/frame/' + encodeURIComponent(deviceId) + '/notices';
      var diagUrl = '/api/frame/' + encodeURIComponent(deviceId) + '/diag';
      var agendaUrl = '/api/frame/' + encodeURIComponent(deviceId) + '/agenda';
      var noticeEl = document.getElementById('notice');
      var notices = [];
      var agenda = { items: [], locale: 'en', widget: false };
      var agendaLoaded = false; // wait for it once, so the pill does not flash before the widget appears
      var noticeIndex = -1;
      var noticeKey = '';
      var widgetEl = document.getElementById('agenda-widget');
      var widgetHtml = '';
      var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      var agendaWords = {
        ko: {
          today: '오늘', tomorrow: '내일', allDay: '종일', listTitle: '오늘의 일정', noEvents: '일정 없음',
          days: ['일', '월', '화', '수', '목', '금', '토'],
          monthTitle: function (month) { return (month + 1) + '월'; },
          rainStarted: '비가 내리기 시작했어요', rainStopped: '비가 그쳤어요',
          rainLevels: ['빗방울이 떨어져요', '약한 비', '보통 비', '강한 비', '매우 강한 비'],
          rainRate: function (mm) { return '시간당 ' + mm + 'mm'; },
          rainToday: function (mm) { return '오늘 ' + mm + 'mm'; }
        },
        en: {
          today: 'Today', tomorrow: 'Tomorrow', allDay: 'All day', listTitle: "Today's events", noEvents: 'No events',
          days: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
          monthTitle: function (month) { return months[month]; },
          rainStarted: 'It started raining', rainStopped: 'The rain stopped',
          rainLevels: ['A few drops', 'Light rain', 'Moderate rain', 'Heavy rain', 'Very heavy rain'],
          rainRate: function (mm) { return mm + ' mm/h'; },
          rainToday: function (mm) { return mm + ' mm today'; }
        }
      };
      var iframe = document.getElementById('renderer');
      var previewMode = ${JSON.stringify(previewMode)};
      var lastVersion = 0;
      var lastRendererUrl = '';
      var playbackState = 'playing';
      var rendererSuspended = false;
      var pollTimer = null;
      var pollIntervalMs = ${Math.max(previewMode ? 60 : 5, device.pollIntervalSeconds) * 1000};
      var frameVideoMuted = true;
      var desiredVideoMuted = null; // the controller's Kiosk Video Mute state, reapplied whenever the renderer loads
      var keyMap = {
        next: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
        previous: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
        play: { key: 'P', code: 'KeyP', keyCode: 80, shiftKey: true },
        pause: { key: 'p', code: 'KeyP', keyCode: 80, shiftKey: false },
        'play-pause': { key: ' ', code: 'Space', keyCode: 32 },
        'mute-toggle': { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 }
      };

      function bindRendererLoad(target) {
        target.addEventListener('load', function () {
          if (previewMode) return;
          try { target.contentWindow && target.contentWindow.focus(); } catch (error) {}
          if (playbackState === 'paused') {
            setTimeout(function () { applyPlaybackState('paused'); }, 0);
          }
          // A fresh renderer (page reload, screen off and on) starts with immich-kiosk's own mute default
          if (desiredVideoMuted !== null) {
            setTimeout(function () { applyVideoMutedState(desiredVideoMuted); }, 1500);
          }
          watchRendererVideos(target);
        });
      }

      // Weak frame hardware (MediaTek decoders behind WebView 74) copes badly with overlapping videos and sometimes
      // stalls: the picture freezes while the sound plays on. WebView frees a removed video's decoder only after
      // garbage collection, so free it as soon as immich-kiosk swaps the video out.
      function releaseVideo(video) {
        try {
          video.pause();
          video.removeAttribute('src');
          Array.prototype.forEach.call(video.querySelectorAll('source'), function (source) {
            source.removeAttribute('src');
          });
          video.load();
        } catch (error) {}
      }

      function watchRendererVideos(target) {
        var doc;
        try { doc = target.contentWindow.document; } catch (error) { return; }
        if (!doc || !doc.body || !window.MutationObserver) return;
        new MutationObserver(function (mutations) {
          mutations.forEach(function (mutation) {
            Array.prototype.forEach.call(mutation.removedNodes, function (node) {
              if (node.nodeType !== 1) return;
              var videos = node.tagName === 'VIDEO' ? [node] : Array.prototype.slice.call(node.querySelectorAll('video'));
              videos.forEach(function (video) {
                // Moved nodes come straight back; only free videos that really left the page
                setTimeout(function () { if (!doc.contains(video)) releaseVideo(video); }, 0);
              });
            });
          });
        }).observe(doc.body, { childList: true, subtree: true });
      }

      // Tells the controller log what the renderer looked like when a watchdog stepped in.
      function reportDiag(reason) {
        var doc = iframeDocument();
        var body = { reason: reason, frames: 0, videos: [], bodyClass: '', shownForSec: Math.round((Date.now() - shownSince) / 1000) };
        if (doc) {
          body.frames = doc.querySelectorAll('.frame').length;
          body.kioskChildren = doc.getElementById('kiosk') ? doc.getElementById('kiosk').children.length : null;
          body.frameList = Array.prototype.slice.call(doc.querySelectorAll('.frame'), -4).map(function (frame) {
            var style = window.getComputedStyle ? doc.defaultView.getComputedStyle(frame) : null;
            return {
              cls: String(frame.className).slice(0, 60),
              media: frameMediaKey(frame),
              text: String(frame.innerText || '').replace(/\\s+/g, ' ').slice(0, 80),
              opacity: style ? style.opacity : null,
              z: style ? style.zIndex : null
            };
          });
          body.bodyClass = String(doc.body && doc.body.className || '').slice(0, 200);
          body.videos = Array.prototype.slice.call(doc.querySelectorAll('video'), 0, 4).map(function (video) {
            return {
              paused: video.paused,
              ended: video.ended,
              time: Math.round(video.currentTime * 10) / 10,
              readyState: video.readyState,
              networkState: video.networkState,
              error: video.error ? video.error.code : null,
              decoded: typeof video.webkitDecodedFrameCount === 'number' ? video.webkitDecodedFrameCount : null
            };
          });
        }
        try {
          var request = new XMLHttpRequest();
          request.open('POST', diagUrl, true);
          request.setRequestHeader('content-type', 'application/json');
          request.send(JSON.stringify(body));
        } catch (error) {}
      }

      // Watchdog for a wedged renderer: if immich-kiosk shows the same asset for longer than an asset plus the longest
      // allowed video, reload the renderer. Skipped while the slideshow is paused.
      // What a frame shows, for telling assets apart: its video or image source (often a long data URI).
      function frameMediaKey(frame) {
        var media = frame && frame.querySelector('video source[src], video[src], img');
        var src = media ? String(media.getAttribute('src') || '') : '';
        return src.length + ':' + src.replace(/\\?.*$/, '').slice(-24);
      }

      var shownFrame = null;
      var shownSince = Date.now();
      var piledSince = 0;
      var lastOddReport = 0;
      var blindSince = 0;
      var stuckReloads = 0;

      // A page reload drops what a renderer reload cannot: an iframe left on a network error page, and dead
      // connections the browser still waits on (they hold its six per host, so the slideshow starves). Reload only
      // right after the controller answered, because a failed page load leaves the kiosk browser on its own error
      // screen, out of reach of every watchdog here.
      function reloadPageWhenReachable(reason) {
        if (reloadingPage) return;
        reportDiag(reason);
        var probe = new XMLHttpRequest();
        probe.open('GET', stateUrl, true);
        probe.timeout = 90000; // may wait behind the event stream, which reopens after 70 s of silence
        probe.onload = function () {
          if (probe.status !== 200 || reloadingPage) return;
          reloadingPage = true;
          window.location.reload();
        };
        probe.send();
      }

      function rendererSameOrigin() {
        try {
          return new URL(lastRendererUrl, window.location.href).origin === window.location.origin;
        } catch (error) {
          return false;
        }
      }

      function stuckLimitMs() {
        var params = {};
        (lastRendererUrl.split('?')[1] || '').split('&').forEach(function (pair) {
          var parts = pair.split('=');
          params[decodeURIComponent(parts[0])] = decodeURIComponent(parts[1] || '');
        });
        var duration = Number(params.duration) || 60;
        var longestVideo = Number(params.exclude_videos_over) || 300;
        return (duration + longestVideo + 30) * 1000;
      }

      function checkRendererStuck() {
        if (rendererSuspended) return;
        var doc = iframeDocument();
        if (!doc) {
          // A same-origin renderer goes unreadable when a reload ends on an error page (seen after a night of
          // flaky VPN: black screen until morning). A cross-origin one is never readable, so leave it alone.
          if (!iframe || !rendererSameOrigin()) return;
          blindSince = blindSince || Date.now();
          if (Date.now() - blindSince > 60000) {
            blindSince = 0;
            reloadPageWhenReachable('renderer-unreadable');
          }
          return;
        }
        blindSince = 0;
        var frames = doc.querySelectorAll('.frame');
        var current = frames.length ? frameMediaKey(frames[frames.length - 1]) : null;
        // immich-kiosk normally holds one frame (two during a transition). Old frames piling up means the
        // swap is wedged and a stale frame may stay on top, so report it and reload after 30 s.
        if (frames.length > 2) {
          if (Date.now() - lastOddReport > 60000) {
            lastOddReport = Date.now();
            reportDiag('frames-piling-up');
          }
          piledSince = piledSince || Date.now();
          if (Date.now() - piledSince > 30000) {
            piledSince = 0;
            reportDiag('frames-piled-up-reload');
            triggerKioskCommand('reload');
            return;
          }
        } else {
          piledSince = 0;
        }
        if (current !== shownFrame || readPlaybackState() === 'paused') {
          if (current && current !== shownFrame) stuckReloads = 0; // a blank renderer is not progress
          shownFrame = current;
          shownSince = Date.now();
          return;
        }
        if (Date.now() - shownSince < stuckLimitMs()) return;
        shownSince = Date.now();
        if (stuckReloads++) {
          reloadPageWhenReachable('renderer-stuck-page-reload');
          return;
        }
        reportDiag('renderer-stuck');
        triggerKioskCommand('reload');
      }

      // Watchdog for a stuck decoder or stream. immich-kiosk skips a video that never starts, but waits forever for one
      // that freezes midway. Stuck means the clock runs with no new frames for 4 s (picture frozen, sound playing on),
      // or the clock itself stands still for 8 s. Restart that video once; if it sticks again, skip to the next asset.
      var stall = { video: null, frames: 0, time: 0, frozen: 0, still: 0, restarted: null };

      function checkVideoStall() {
        var doc = rendererSuspended ? null : iframeDocument();
        var video = null;
        if (doc) {
          Array.prototype.forEach.call(doc.querySelectorAll('video'), function (candidate) {
            if (!candidate.paused && !candidate.ended && candidate.currentTime > 0) video = candidate;
          });
        }
        if (!video) {
          stall.video = null;
          return;
        }
        var frames = typeof video.webkitDecodedFrameCount === 'number' ? video.webkitDecodedFrameCount : -1;
        var same = video === stall.video;
        stall.frozen = same && frames >= 0 && frames === stall.frames && video.currentTime > stall.time + 0.5 ? stall.frozen + 1 : 0;
        stall.still = same && video.currentTime === stall.time ? stall.still + 1 : 0;
        stall.video = video;
        stall.frames = frames;
        stall.time = video.currentTime;
        if (stall.frozen < 2 && stall.still < 4) return;
        stall.frozen = 0;
        stall.still = 0;
        if (stall.restarted === video) {
          reportDiag('video-stuck-skip');
          triggerKioskCommand('next');
          return;
        }
        reportDiag('video-stuck-restart');
        stall.restarted = video;
        var at = video.currentTime;
        video.addEventListener('loadedmetadata', function () {
          try { video.currentTime = at; } catch (error) {}
          video.play().catch(function () {});
        }, { once: true });
        video.load();
      }

      function createRenderer() {
        if (iframe && iframe.isConnected) return iframe;
        iframe = document.createElement('iframe');
        iframe.id = 'renderer';
        iframe.title = 'Immich frame renderer';
        iframe.referrerPolicy = 'no-referrer';
        bindRendererLoad(iframe);
        document.body.insertBefore(iframe, document.getElementById('fallback'));
        return iframe;
      }

      function suspendRenderer() {
        rendererSuspended = true;
        if (iframe) {
          iframe.remove();
          iframe = null;
        }
        document.body.className = 'suspended';
        return true;
      }

      function resumeRenderer() {
        rendererSuspended = false;
        var target = createRenderer();
        if (lastRendererUrl && target.getAttribute('src') !== lastRendererUrl) {
          target.src = lastRendererUrl;
          document.body.className = '';
        } else if (!lastRendererUrl) {
          document.body.className = 'empty';
        }
        return Boolean(target);
      }

      function applyState(state) {
        if (!state) return;
        // After a controller update the frame picks up the new page by itself, without a kiosk-browser reload
        if (state.pageVersion && state.pageVersion !== pageVersion && !previewMode) {
          if (!reloadingPage) {
            reloadingPage = true;
            window.location.reload();
          }
          return;
        }
        if (state.version && state.version < lastVersion) return;
        var stateChanged = Boolean(state.version && state.version > lastVersion);
        if (state.version) lastVersion = state.version;
        if (state.rendererUrl) lastRendererUrl = state.rendererUrl;
        if (state.playbackState === 'playing' || state.playbackState === 'paused') {
          playbackState = state.playbackState;
        }
        if (typeof state.kioskVideoMuted === 'boolean') desiredVideoMuted = state.kioskVideoMuted;
        if (state.rendererSuspended) {
          suspendRenderer();
          return;
        }
        var target = createRenderer();
        rendererSuspended = false;
        if (!lastRendererUrl) {
          document.body.className = 'empty';
          return;
        }
        if (target.getAttribute('src') === lastRendererUrl) {
          document.body.className = '';
          if (stateChanged) applyPlaybackState(playbackState);
          return;
        }
        target.src = lastRendererUrl;
        document.body.className = '';
      }

      function iframeDocument() {
        try {
          return iframe && iframe.contentWindow && iframe.contentWindow.document;
        } catch (error) {
          return null;
        }
      }

      function iframeWindow() {
        try {
          return iframe && iframe.contentWindow;
        } catch (error) {
          return null;
        }
      }

      function kioskVideoApi() {
        var win = iframeWindow();
        try {
          return win && win.immichKiosk && win.immichKiosk.video;
        } catch (error) {
          return null;
        }
      }

      function triggerKioskApi(command) {
        var win = iframeWindow();
        if (!win || !win.kiosk) return false;
        try {
          if (command === 'next' && typeof win.kiosk.triggerNewAsset === 'function') {
            win.kiosk.triggerNewAsset();
            return true;
          }
        } catch (error) {}
        return false;
      }

      function clickKioskControl(command) {
        var doc = iframeDocument();
        if (!doc) return false;
        var selector = null;
        if (command === 'next') selector = '.navigation--next-asset, [aria-label="Next"], [title="Next"]';
        if (command === 'previous') selector = '.navigation--prev-asset, [aria-label="Previous"], [title="Previous"]';
        if (command === 'play-pause') selector = '.navigation--play-pause, [aria-label="Play"], [aria-label="Pause"], [title="Play/Pause"]';
        if (command === 'mute-toggle') selector = '.navigation--mute, [aria-label="Mute"], [aria-label="Unmute"], [title="Mute"], [title="Unmute"], .mute, .unmute';
        if (!selector) return false;
        var control = doc.querySelector(selector);
        if (!control || typeof control.click !== 'function') return false;
        control.click();
        return true;
      }

      function readKioskMutedState() {
        var api = kioskVideoApi();
        if (api && typeof api.getMuted === 'function') {
          try {
            return Boolean(api.getMuted());
          } catch (error) {}
        }
        var doc = iframeDocument();
        var win = iframeWindow();
        var control = doc && doc.querySelector('.navigation--mute');
        if (control) return control.classList.contains('is-muted');
        try {
          var stored = win && win.localStorage && win.localStorage.getItem('kioskVideoIsMuted');
          if (stored === 'true') return true;
          if (stored === 'false') return false;
        } catch (error) {}
        return frameVideoMuted;
      }

      function setVideoMutedWithApi(muted) {
        var api = kioskVideoApi();
        if (!api || typeof api.setMuted !== 'function') return false;
        try {
          var result = api.setMuted(muted);
          if (typeof result === 'boolean' && result !== muted) return false;
          frameVideoMuted = muted;
          return true;
        } catch (error) {
          return false;
        }
      }

      function applyVideoMutedState(muted) {
        if (setVideoMutedWithApi(muted)) return true;
        var doc = iframeDocument();
        if (!doc) return false;
        var videos = Array.prototype.slice.call(doc.querySelectorAll('video'));
        var control = doc.querySelector('.navigation--mute');
        if (control && control.classList && control.classList.contains('is-muted') !== muted && typeof control.click === 'function') {
          control.click();
        }
        var win = iframeWindow();
        try {
          if (win && win.localStorage) {
            win.localStorage.setItem('kioskVideoIsMuted', JSON.stringify(muted));
          }
        } catch (error) {}
        videos.forEach(function (video) {
          video.muted = muted;
          if (!muted) video.volume = 1;
        });
        frameVideoMuted = muted;
        return Boolean(control || videos.length);
      }

      function syncVideoMutedFromKiosk() {
        return applyVideoMutedState(readKioskMutedState());
      }

      function toggleVideoMutedDirectly() {
        var muted = !readKioskMutedState();
        var win = iframeWindow();
        try {
          if (win && win.localStorage) {
            win.localStorage.setItem('kioskVideoIsMuted', JSON.stringify(muted));
          }
        } catch (error) {}
        return applyVideoMutedState(muted);
      }

      function toggleVideoMuted() {
        var api = kioskVideoApi();
        if (api && typeof api.toggleMuted === 'function') {
          try {
            var muted = api.toggleMuted();
            if (typeof muted === 'boolean') frameVideoMuted = muted;
            return true;
          } catch (error) {}
        }
        return clickKioskControl('mute-toggle') || toggleVideoMutedDirectly() || dispatchKioskKey('mute-toggle');
      }

      function dispatchKioskKey(command) {
        var target = keyMap[command];
        var doc = iframeDocument();
        var win = iframeWindow();
        if (!target || !doc || !win) return false;
        var eventInit = {
          key: target.key,
          code: target.code,
          keyCode: target.keyCode,
          which: target.keyCode,
          shiftKey: Boolean(target.shiftKey),
          bubbles: true,
          cancelable: true
        };
        var nodes = [doc.body, doc.documentElement, doc, win].filter(Boolean);
        nodes.forEach(function (node) {
          node.dispatchEvent(new KeyboardEvent('keydown', eventInit));
          node.dispatchEvent(new KeyboardEvent('keyup', eventInit));
        });
        return true;
      }

      function readPlaybackState() {
        var doc = iframeDocument();
        if (!doc || !doc.body) return 'unknown';
        return doc.body.classList.contains('polling-paused') ? 'paused' : 'playing';
      }

      function applyPlaybackState(targetState) {
        var current = readPlaybackState();
        if (current === targetState) {
          playbackState = targetState;
          return true;
        }
        if (current === 'unknown') return false;
        var command = targetState === 'paused' ? 'pause' : 'play';
        clickKioskControl('play-pause');
        if (readPlaybackState() !== targetState) dispatchKioskKey(command);
        var applied = readPlaybackState();
        if (applied !== targetState) return false;
        playbackState = applied;
        return true;
      }

      function togglePlaybackState() {
        var current = readPlaybackState();
        if (current === 'unknown') return false;
        return applyPlaybackState(current === 'paused' ? 'playing' : 'paused');
      }

      function previousAssetAvailable() {
        var doc = iframeDocument();
        if (!doc) return false;
        var history = doc.querySelectorAll('.kiosk-history--entry');
        if (history.length < 2) return false;
        return !history[0].value || history[0].value.charAt(0) !== '*';
      }

      function triggerKioskCommand(command) {
        if (command === 'diag') {
          reportDiag('requested');
          return true;
        }
        if (command === 'renderer-suspend') return suspendRenderer();
        if (command === 'renderer-resume') return resumeRenderer();
        if (rendererSuspended) return false;
        if (command === 'reload') {
          try {
            if (iframe && iframe.contentWindow) iframe.contentWindow.location.reload();
            return true;
          } catch (error) {
            if (lastRendererUrl) createRenderer().src = lastRendererUrl;
            return false;
          }
        }
        if (command === 'play') return applyPlaybackState('playing');
        if (command === 'pause') return applyPlaybackState('paused');
        if (command === 'play-pause') return togglePlaybackState();
        if (command === 'previous' && !previousAssetAvailable()) return false;
        if (command === 'mute-on') {
          return applyVideoMutedState(true);
        }
        if (command === 'mute-off') {
          return applyVideoMutedState(false);
        }
        if (command === 'mute-toggle') {
          return toggleVideoMuted();
        }
        return triggerKioskApi(command) || clickKioskControl(command) || dispatchKioskKey(command);
      }

      function acknowledgeCommand(payload, success, error) {
        if (!payload || !payload.commandId || !payload.ackToken) return;
        var body = {
          commandId: payload.commandId,
          ackToken: payload.ackToken,
          success: Boolean(success),
          playbackState: readPlaybackState(),
          rendererSuspended: rendererSuspended
        };
        if (error) body.error = String(error);
        var serialized = JSON.stringify(body);
        try {
          var request = new XMLHttpRequest();
          request.open('POST', ackUrl, true);
          request.setRequestHeader('content-type', 'application/json');
          request.send(serialized);
          return;
        } catch (xhrError) {}
        try {
          fetch(ackUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: serialized,
            cache: 'no-store'
          }).catch(function () {});
        } catch (fetchError) {}
      }

      window.__immichFrameCommand = function (command, payload) {
        try {
          var result = triggerKioskCommand(command);
          acknowledgeCommand(payload, result, result ? undefined : 'Command was not supported by the current renderer state.');
          return result;
        } catch (error) {
          acknowledgeCommand(payload, false, error);
          return false;
        }
      };

      if (iframe) bindRendererLoad(iframe);

      document.addEventListener('keyup', function (event) {
        if (previewMode) return;
        if (event.key === 'ArrowRight') {
          if (triggerKioskCommand('next')) event.preventDefault();
        } else if (event.key === 'ArrowLeft') {
          if (triggerKioskCommand('previous')) event.preventDefault();
        } else if (event.key === ' ' || event.key === 'Spacebar') {
          if (triggerKioskCommand('play-pause')) event.preventDefault();
        }
      });

      // All-day events come as YYYY-MM-DD and mean local midnight, not UTC
      function eventDate(value, allDay) {
        return allDay ? new Date(value + 'T00:00:00') : new Date(value);
      }

      function midnight(date) {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
      }

      function pad(value) {
        return value < 10 ? '0' + value : String(value);
      }

      function eventEnd(item) {
        if (item.end) return eventDate(item.end, item.allDay);
        return new Date(eventDate(item.start, item.allDay).getTime() + (item.allDay ? 86400000 : 3600000));
      }

      // What rotates through the pill: notices first, then the next few calendar events
      function agendaWordsFor() {
        return agendaWords[String(agenda.locale).split('-')[0]] || agendaWords.en;
      }

      function escapeText(value) {
        return String(value).replace(/[&<>"]/g, function (c) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
      }

      function noticeItems() {
        var now = Date.now();
        return notices
          .filter(function (notice) { return !notice.until || Date.parse(notice.until) > now; })
          .map(function (notice) { return { key: 'n' + notice.id + notice.text, text: notice.text }; });
      }

      // The next few events that have not ended, with a day chip and a time
      function eventItems() {
        var now = new Date();
        var words = agendaWordsFor();
        var list = [];
        agenda.items
          .filter(function (item) { return eventEnd(item).getTime() > now.getTime(); })
          .slice(0, 5)
          .forEach(function (item) {
            var start = eventDate(item.start, item.allDay);
            var days = Math.round((midnight(start) - midnight(now)) / 86400000);
            var day = days <= 0 ? words.today : days === 1 ? words.tomorrow
              : (start.getMonth() + 1) + '/' + start.getDate() + ' ' + words.days[start.getDay()];
            list.push({
              key: 'a' + item.start + item.title + day,
              chip: day,
              today: days <= 0,
              time: item.allDay ? words.allDay : pad(start.getHours()) + ':' + pad(start.getMinutes()),
              text: item.title
            });
          });
        return list;
      }

      // Rain, while it lasts and for half an hour after: "started" for its first 15 minutes, then the
      // intensity (KMA's classes on mm/h) with the last 2 hours as bars.
      var RAIN_FRESH_MS = 15 * 60000;
      var RAIN_AFTER_MS = 30 * 60000;

      function rainRate(rain) {
        var recent = rain.recent || [];
        var last20 = (recent[recent.length - 1] || 0) + (recent[recent.length - 2] || 0);
        // the hour lags at the start, the last 20 minutes don't; the radar sees rain a 0.5 mm gauge has yet to count
        return Math.max(rain.hour || 0, last20 * 3, rain.radar || 0);
      }

      function rainLevel(rate) {
        return rate < 0.5 ? 0 : rate < 3 ? 1 : rate < 15 ? 2 : rate < 30 ? 3 : 4;
      }

      function mm(value) {
        return String(Math.round(value * 10) / 10);
      }

      function rainItem() {
        var rain = agenda.rain;
        if (!rain) return null;
        var words = agendaWordsFor();
        var now = Date.now();
        if (rain.raining) {
          var rate = rainRate(rain);
          var level = rainLevel(rate);
          var fresh = rain.started && now - Date.parse(rain.started) < RAIN_FRESH_MS;
          var text = fresh ? words.rainStarted : words.rainLevels[level] + (level ? ' · ' + words.rainRate(mm(rate)) : '');
          return { key: 'r' + text + (fresh ? '' : (rain.recent || []).join(',') + (rain.wet || []).join(',')), rain: rain, level: level, bars: !fresh, text: text };
        }
        if (rain.stopped && now - Date.parse(rain.stopped) < RAIN_AFTER_MS) {
          var after = words.rainStopped + (rain.today >= 0.5 ? ' · ' + words.rainToday(mm(rain.today)) : '');
          return { key: 'r' + after, rain: rain, level: -1, bars: true, text: after };
        }
        return null;
      }

      var RAIN_FALL_SECONDS = [2, 1.3, 0.9, 0.6, 0.42]; // per level: drops .. very heavy rain

      function renderRain(item) {
        if (item.level >= 0) { // after the rain only its bars stay
          var icon = document.createElement('span');
          icon.className = 'rain-icon lv' + item.level;
          var streaks = 3 + item.level;
          var seconds = RAIN_FALL_SECONDS[item.level];
          for (var i = 0; i < streaks; i++) {
            var streak = document.createElement('i');
            // Even phases keep some streaks in view at any moment; a shuffled order looks less mechanical
            streak.style.left = (0.15 + ((i * 2) % streaks) * 2.3 / streaks).toFixed(2) + 'vmin';
            streak.style.animationDuration = seconds + 's';
            streak.style.animationDelay = (-seconds * i / streaks).toFixed(2) + 's';
            icon.appendChild(streak);
          }
          noticeEl.appendChild(icon);
        }
        noticeEl.appendChild(document.createTextNode(item.text));
        var recent = item.rain.recent || [];
        if (!item.bars || !recent.length) return;
        var bars = document.createElement('span');
        bars.className = 'rain-bars';
        recent.forEach(function (value, i) {
          var bar = document.createElement('i');
          var wet = value > 0 || (item.rain.wet || [])[i] > 0;
          // Square root, so drizzle still shows; full height at 5 mm in 10 minutes (30 mm/h)
          bar.style.height = Math.max(wet ? 14 : 6, Math.round(Math.sqrt(Math.min(value, 5) / 5) * 100)) + '%';
          bar.style.left = (i * 0.8) + 'vmin';
          if (!wet) bar.className = 'dry';
          bars.appendChild(bar);
        });
        noticeEl.appendChild(bars);
      }

      function renderNotice(item) {
        noticeEl.textContent = '';
        if (item.rain) {
          renderRain(item);
          return;
        }
        if (item.chip) {
          var chip = document.createElement('span');
          chip.className = item.today ? 'chip today' : 'chip';
          chip.textContent = item.chip;
          var time = document.createElement('span');
          time.className = 'time';
          time.textContent = item.time;
          noticeEl.appendChild(chip);
          noticeEl.appendChild(time);
        }
        noticeEl.appendChild(document.createTextNode(item.text));
      }

      // This month with today marked and dots on days with events, beside today's notices and events.
      function renderWidget() {
        var words = agendaWordsFor();
        var now = new Date();
        var year = now.getFullYear();
        var month = now.getMonth();
        var marked = {};
        agenda.items.forEach(function (item) {
          var day = new Date(midnight(eventDate(item.start, item.allDay)));
          var end = eventEnd(item).getTime();
          for (var i = 0; i < 62 && day.getTime() < end; i++) {
            if (day.getFullYear() === year && day.getMonth() === month) marked[day.getDate()] = true;
            day.setDate(day.getDate() + 1);
          }
        });
        var cells = words.days.map(function (name, i) {
          return '<span class="wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') + '">' + name + '</span>';
        });
        var first = new Date(year, month, 1).getDay();
        var count = new Date(year, month + 1, 0).getDate();
        for (var blank = 0; blank < first; blank++) cells.push('<span></span>');
        for (var d = 1; d <= count; d++) {
          var weekday = (first + d - 1) % 7;
          cells.push('<span class="day' + (d === now.getDate() ? ' today' : '') + (marked[d] ? ' has' : '')
            + (weekday === 0 ? ' sun' : weekday === 6 ? ' sat' : '') + '"><b>' + d + '</b></span>');
        }
        // Under "Today's events" today's items need only their time; later days keep their day chip
        var rows = eventItems().map(function (item) {
          return '<div class="row">'
            + (item.chip && !item.today ? '<span class="chip">' + escapeText(item.chip) + '</span>' : '')
            + (item.chip ? '<span class="time">' + escapeText(item.time) + '</span>' : '')
            + escapeText(item.text) + '</div>';
        });
        var html = '<div class="cal"><div class="label">' + escapeText(words.monthTitle(month)) + '</div>'
          + '<div class="cal-grid">' + cells.join('') + '</div></div>'
          + '<div class="cal-list"><div class="label">' + escapeText(words.listTitle) + '</div>'
          + (rows.length ? rows.join('') : '<div class="row empty">' + escapeText(words.noEvents) + '</div>') + '</div>';
        if (html !== widgetHtml) {
          widgetHtml = html;
          widgetEl.innerHTML = html;
        }
        widgetEl.className = 'show';
      }

      // The widget sits 11vmin up, clear of immich-kiosk's date line, and the pill just above the widget when it
      // shows. A photo with a description (shown in the metadata block at the bottom) lifts both above that block.
      function placeOverlays() {
        var vmin = Math.min(window.innerWidth, window.innerHeight) / 100;
        var bottom = 11 * vmin;
        var doc = rendererSuspended ? null : iframeDocument();
        var frames = doc ? doc.querySelectorAll('.frame') : [];
        var description = frames.length && frames[frames.length - 1].querySelector('.asset--metadata--description');
        var block = description && description.offsetHeight ? description.closest('.asset--metadata') : null;
        if (block) {
          var top = block.getBoundingClientRect().top + iframe.getBoundingClientRect().top;
          bottom = Math.max(bottom, window.innerHeight - top + 2 * vmin);
        }
        var widgetBottom = Math.round(bottom) + 'px';
        var noticeBottom = Math.round(agenda.widget ? bottom + widgetEl.offsetHeight + 1.5 * vmin : bottom) + 'px';
        if (widgetEl.style.bottom !== widgetBottom) widgetEl.style.bottom = widgetBottom;
        if (noticeEl.style.bottom !== noticeBottom) noticeEl.style.bottom = noticeBottom;
      }

      // Keeps the widget current and rotates the pill (fading out before swapping). With the widget on, the
      // pill carries only notices and sits just above the widget; without it, events take turns too.
      function showNextNotice() {
        if (!agendaLoaded) return;
        if (agenda.widget) {
          renderWidget();
        } else {
          widgetEl.className = '';
        }
        placeOverlays();
        var rain = rainItem();
        var items = (rain ? [rain] : []).concat(noticeItems(), agenda.widget ? [] : eventItems());
        if (!items.length) {
          noticeEl.className = '';
          noticeKey = '';
          return;
        }
        noticeIndex = (noticeIndex + 1) % items.length;
        var item = items[noticeIndex];
        if (noticeEl.className === 'show' && noticeKey === item.key) return;
        if (noticeEl.className === 'show' && item.rain && noticeKey.charAt(0) === 'r') { // new numbers: no fade
          noticeKey = item.key;
          renderNotice(item);
          return;
        }
        var delay = noticeEl.className === 'show' ? 600 : 0;
        noticeEl.className = '';
        noticeKey = item.key;
        setTimeout(function () {
          renderNotice(item);
          noticeEl.className = 'show';
        }, delay);
      }

      function setNotices(items) {
        notices = items || [];
        noticeIndex = -1;
        showNextNotice();
      }

      function setAgenda(value) {
        agenda = value && value.items ? value : { items: [], locale: 'en', widget: false };
        agendaLoaded = true;
        noticeIndex = -1;
        showNextNotice();
      }

      function loadAgenda() {
        return fetch(agendaUrl, { cache: 'no-store' })
          .then(function (response) { return response.json(); })
          .then(function (payload) {
            setAgenda(payload && payload.success ? payload.data : null);
          })
          .catch(function () {
            if (!agendaLoaded) setAgenda(null);
          });
      }

      function loadNotices() {
        return fetch(noticesUrl, { cache: 'no-store' })
          .then(function (response) { return response.json(); })
          .then(function (payload) {
            if (payload && payload.success) setNotices(payload.data.items);
          })
          .catch(function () {});
      }

      function loadState() {
        return fetch(stateUrl, { cache: 'no-store' })
          .then(function (response) { return response.json(); })
          .then(function (payload) {
            if (payload && payload.success) applyState(payload.data);
          })
          .catch(function () {});
      }

      function startPolling() {
        if (pollTimer) return;
        pollTimer = setInterval(loadState, pollIntervalMs);
      }

      // A controller restart (add-on update) can drop the event stream without telling the browser. The dead
      // connection then keeps one of the browser's six connections to this host, and a few of them stall every
      // request from the frame. The controller sends a heartbeat every 25 s, so reopen the stream after 70 s of silence.
      var events = null;
      var lastEventAt = Date.now();

      function connectEvents() {
        try { if (events) events.close(); } catch (error) {}
        var source = events = new EventSource(eventsUrl);
        lastEventAt = Date.now();
        function listen(name, handler) {
          source.addEventListener(name, function (event) {
            lastEventAt = Date.now();
            try { handler(JSON.parse(event.data)); } catch (error) {}
          });
        }
        listen('heartbeat', function () {});
        listen('state', applyState);
        listen('notices', function (data) { setNotices(data.items); });
        listen('agenda', setAgenda);
        listen('command', function (payload) {
          if (payload && payload.command) window.__immichFrameCommand(payload.command, payload);
        });
        source.onerror = function () {
          startPolling();
        };
      }

      function startEvents() {
        if (previewMode || !window.EventSource) {
          startPolling();
          return;
        }
        try {
          connectEvents();
          setInterval(function () {
            if (Date.now() - lastEventAt > 70000) connectEvents();
          }, 15000);
        } catch (error) {
          startPolling();
        }
      }

      loadState().then(function () {
        startEvents();
        startPolling();
      });
      loadNotices();
      loadAgenda();
      setInterval(showNextNotice, 8000);
      setInterval(placeOverlays, 1000); // photos change under the pill between rotations
      if (!previewMode) {
        setInterval(checkVideoStall, 2000);
        setInterval(checkRendererStuck, 5000);
      }
      setInterval(function () { // safety net next to the live notices and agenda events
        loadNotices();
        loadAgenda();
      }, 60000);
    })();
  </script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
