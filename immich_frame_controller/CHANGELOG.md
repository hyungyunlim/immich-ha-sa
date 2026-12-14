# Changelog

## 0.1.127

- Each frame has a photo-only image URL, `/frame/<device-id>/image` (or `/f/<alias>/image`), for clients that show a picture instead of a web page, such as Kiosk Satellite's Image URL screensaver, e-ink frames, or ESPHome displays ([#3](https://github.com/hyungyunlim/immich-ha-sa/issues/3)). Every request answers one JPEG that immich-kiosk picks with the frame's current albums, people, filters, and orientation, so profile and filter changes from Home Assistant apply to the next photo without a new URL. The controller adds the kiosk password, so the client never sees it. Clock, weather, notices, and other overlays stay on the web frame page. See [Kiosk Satellite and Image URL](https://immich-frame.junlim.org/en/guide/other-clients). Add-on update only.

## 0.1.126

- Home Assistant no longer logs *Failed to load services.yaml for integration: immich_frame* at each start after the frames have moved to `immich_frame_controller`. The old `immich_frame.*` action names now carry their own description, which says what each one is renamed to. Integration update only.
- The [update guide](https://immich-frame.junlim.org/en/guide/integration-install#updating-from-0-1-124-or-older) starts the move from its **Add integration** button. A controller that was paired with a code is not discovered, so most installs never saw the discovered card that 0.1.125's notes pointed to.

## 0.1.125

- The Home Assistant integration is renamed from `immich_frame` to `immich_frame_controller` ([#2](https://github.com/hyungyunlim/immich-ha-sa/issues/2)). The ImmichFrame integration installs to the same `custom_components/immich_frame` folder, so only one of the two could be installed, and the Home Assistant Marketplace refused to update this one (*The immich_frame directory belongs to mpross512/ha-immich-frame*). Update both the add-on and the integration and restart. Then add the integration again with the button in the [update guide](https://immich-frame.junlim.org/en/guide/integration-install#updating-from-0-1-124-or-older): it lists your frames and moves them. Moved frames keep their devices and entities, with the same entity IDs, names, areas and history. Actions are now `immich_frame_controller.*`; the old `immich_frame.*` names keep working for now and raise a repair issue that names the action to change. The Marketplace needs the integration uninstalled and installed again: see [Updating from 0.1.124 or older](https://immich-frame.junlim.org/en/guide/integration-install#updating-from-0-1-124-or-older).

## 0.1.124

- Rain on frames gives the radar's rate when the rain gauge has yet to count light rain. Some stations' gauges count only 0.5 mm, so in light rain the pill used to say *A few drops* or a far lower rate while the radar had 2 mm/h. Needs [KMA AWS Weather](https://github.com/hyungyunlim/ha-kma-aws) 0.1.2, which adds the radar reading. Update both the add-on and the integration.

## 0.1.123

- A photo's description sits in the middle of the bottom edge. On screens wider than the description's 72rem limit, such as a browser on a large monitor, it hugged the left edge. A short description now fits its text, and a long one wraps at the same width with its lines still left-aligned. Add-on update only.

## 0.1.122

- Frames can show rain. In the Frames panel, the Calendar tab (now *Calendar & rain*) picks a rain sensor per frame, and the pill then says when rain starts, how hard it falls (with streaks that fall faster in heavier rain and bars for the last 2 hours), and when it stops. It works best with the new [KMA AWS Weather](https://github.com/hyungyunlim/ha-kma-aws) integration, which reads the minute rainfall of the nearest Korea Meteorological Administration station. Update both the add-on and the integration.

## 0.1.121

- A frame that stopped showing photos overnight recovers by itself. After a night of flaky VPN, a remote frame kept only the calendar on a black screen until morning: its renderer had ended on a network error page that the watchdog could not read, so the watchdog did nothing, and the browser was still waiting on dead connections that left it one usable connection to the controller. The frame page now reloads itself when the renderer has been unreadable for a minute, or when a renderer reload still shows nothing new, which also frees those connections. It reloads only right after the controller answers, so a page load never lands on the kiosk browser's own error screen.

## 0.1.120

- After a volume change on a FreeKiosk frame (slider, Volume Up/Down, swipes), Home Assistant shows the new volume instead of the old one until the next poll. FreeKiosk reports a new volume about a quarter of a second after setting it, so the controller now waits 0.4 s before answering a volume change; quick repeated Volume Up presses also build on the right value.

## 0.1.119

- Home Assistant shows the result of a frame button (Volume Up/Down, Screen On/Off, Device Mute Toggle, ...) right after the press instead of at the next 30-second poll, and repeated presses or slider moves refresh at most once a second instead of every 10 seconds. A kiosk overlay that shows a volume bar from Home Assistant's volume now shows it right away.

## 0.1.118

- Volume Up/Down on a FreeKiosk frame reached over REST now steps the media volume by 10 % from the volume the device reports, instead of pressing a volume key. FreeKiosk reported the key as executed, but Android dropped it while nothing was playing (8 presses moved a Toss Front 2 of 15 steps); a muted frame now comes back up too.

## 0.1.117

- After Previous, Pause holds and Play resumes again. The slideshow kept a second progress timer running after going back a photo, so Pause stopped only one of them: Play was reported as failed, and the leftover timer moved on to the next photo by itself a few seconds later.

## 0.1.116

- The first frame is set up without a pairing code too. When the controller runs as a Home Assistant add-on, it offers itself to Home Assistant through Supervisor discovery: **Settings → Devices & services** shows *Discovered: Immich Frame Controller*, and **Configure** goes straight to choosing a frame. Update both the add-on and the integration.
- Controllers already paired with a code are left as they are and send no discovery. The standalone Docker controller still pairs with a code.

## 0.1.115

- Adding another frame from a controller that already has one in Home Assistant no longer asks for a pairing code. The integration reuses the controller token it already holds, prefills the controller URL, and lists only the frames not added yet. If that token stops working (for example after the add-on's data is reset), it asks for a pairing code as before.
- Integration-only change; the controller is unchanged apart from the version.

## 0.1.114

- Long photo descriptions scroll again on frames with a recent Android WebView (Chromium 97 and later). The caption's slide-up animation ran, but a leftover style held the text in place, so only older WebViews such as the Lenovo Smart Frame's showed it moving.

## 0.1.113

- Devices whose id has uppercase letters, such as one created from `default_frame_id: FireHD`, can be edited and deleted in the setup console again. Editing and deleting looked the id up in lowercase and reported *Device not found*. ([#1](https://github.com/hyungyunlim/immich-ha-sa/issues/1))

## 0.1.112

- A frame whose screen is off turns it on when a call is answered, so the *On call* pill shows, and turns it off again when the call ends. Like the call volume from 0.1.111, it goes back however the call ends.

## 0.1.111

- Calls can be heard on muted frames: Screen Off sets a frame's media volume to 0, and calls play at that volume. When a call starts on a frame below 40%, the controller raises it to 70% and puts it back when Frame Mic reports the call idle (hang-up, the caller leaving, or a dropped connection).

## 0.1.110

- Notices and the calendar widget move up above a photo's description (the scrolling caption at the bottom) while it shows, and back down for photos without one, instead of covering it.
- Frames pick up the new page by themselves.

## 0.1.109

- Notices can go to several frames at once: the Frames panel's notice form picks frames with buttons (**All frames**, or any number of frames) instead of a one-frame list, both for new notices and when editing.
- Integration-only change; the controller is unchanged apart from the version.

## 0.1.108

- Edit posted notices: the Frames panel's **Notices** tab has an **Edit** button that loads a notice into the form to change its text, frame, or how long it stays. API: `PATCH /api/notices/:id` with any of `text`, `deviceIds`, `until` (`null` keeps it until deleted).
- Calendars per frame: the **Calendar** tab picks a frame at the top, and each frame keeps its own calendars, number of days, and widget setting. `PUT /api/agenda` now takes `{frames: {deviceId: {items, widget}}, locale}`; the old `{items, deviceIds, widget}` form from earlier integrations still works, and the stored agenda and the integration's settings carry over to each frame that was chosen.
- Update the add-on and the integration together: the 0.1.108 integration sends the new agenda form, which older controllers reject.

## 0.1.107

- Frames reopen their event stream after 70 seconds without a message (the controller sends a heartbeat every 25 seconds). A controller restart can drop the stream silently, and a few dead connections were enough to stall every request from the frame, leaving immich-kiosk on "Trying to reconnect" until the frame rebooted.
- Fix the renderer watchdog and the `diag` command added in 0.1.105: a lost backslash in the frame page made one of their regular expressions invalid.
- Frames on a 0.1.106 page reload by themselves to pick this up.

## 0.1.106

- Frames update themselves: the frame page knows the controller build it came from and reloads when the controller runs a newer one, so frame page fixes no longer wait for a kiosk-browser reload. The frame page is also served with `Cache-Control: no-store`.
- Reload the frames once more so they pick up this page; later updates arrive by themselves.

## 0.1.105

- The renderer watchdog compares the picture or video a frame shows instead of the element, so it also notices immich-kiosk staying on one asset while it reuses or adds elements.
- New `diag` frame command (`POST /api/frames/:deviceId/command` with `{"command":"diag"}`): the frame posts a snapshot of the renderer (frames, what each shows, video states) to the controller log as a `frame watchdog report`.
- Reload the frames so they pick up the new frame page.

## 0.1.104

- The renderer watchdog also reloads immich-kiosk when old frames pile up (more than two for 30 seconds), which can leave a stale picture on top while new assets load behind it, and reports such states to the controller log.
- Reload the frames so they pick up the new frame page.

## 0.1.103

- A renderer watchdog reloads immich-kiosk when it shows the same asset for longer than an asset plus the longest allowed video (on the dev frame, kiosk kept requesting new assets for minutes without showing them after a video froze). It does nothing while the slideshow is paused.
- Frame watchdogs report what the renderer looked like when they stepped in (`POST /api/frame/:deviceId/diag`, logged as `frame watchdog report`, at most one per frame every 5 seconds).
- Reload the frames so they pick up the new frame page.

## 0.1.102

- The video watchdog also catches a video whose whole playback stalls midway (its clock stands still for 8 seconds). immich-kiosk only skips videos that never start, so such a video kept the frame on its last picture until someone pressed Next.
- Reload the frames so they pick up the new frame page.

## 0.1.101

- Steadier video on weak frames: the frame page frees a video's hardware decoder as soon as immich-kiosk swaps it out (WebView otherwise keeps it until garbage collection, so two or three decoders overlapped), and restarts a video whose picture stops while its sound plays on, skipping to the next asset if it sticks again.
- Reload the frames so they pick up the new frame page.

## 0.1.100

- Keep frame videos unmuted after a reload: the frame page reapplies the **Kiosk Video Mute** state whenever the renderer loads, including after Screen Off and On. Before, a reloaded renderer fell back to immich-kiosk's muted default until the switch was toggled again.
- Reload the frames so they pick up the new frame page.

## 0.1.99

- With the calendar widget on, notices keep their own pill again, placed just above the widget so the two never overlap; the widget lists only calendar events.
- Includes 0.1.98: a lighter, slightly less transparent widget card.
- Reload the frames so they pick up the new frame page; update the integration for the new hint text in the Calendar tab.

## 0.1.98

- The calendar widget card is a lighter charcoal and slightly less transparent.
- Reload the frames so they pick up the new frame page.

## 0.1.97

- The calendar widget is smaller and quieter: muted colors, today circled in translucent white, and a small *Today's events* label in place of the date heading. Today's events show just their time; later ones keep their day.
- Frames no longer flash the notice pill for a moment before the widget appears.
- Reload the frames so they pick up the new frame page.

## 0.1.96

- Add a calendar widget, switched on and off in the Frames panel's **Calendar** tab. With it on, the chosen frames show a card near the bottom with this month's calendar (today circled, dots on days with events) next to today's date and the notices and upcoming events, in place of the pill. It also works without calendars, as a month calendar with the notices.
- Restart Home Assistant Core after updating the integration, and reload the frames so they pick up the new frame page.

## 0.1.95

- Add a **Calendar** tab to the Frames panel. Pick Home Assistant calendars (Google Calendar, Remote Calendar, local) and the frames that show them; frames show the next events between notices as *[Today] 19:00 Swimming*. The integration rereads the calendars every 15 minutes and drops events that two subscribed copies of a calendar repeat.
- Calls from outside the home: every call now gets Cloudflare's public STUN server, and with a Cloudflare Realtime TURN key in the new `turn_key_id` / `turn_key_api_token` add-on options, short-lived TURN credentials that relay calls direct connections cannot carry. Needs Frame Mic 0.7 (attached to the release).
- New controller endpoints: `GET /api/calls/ice-servers`, `GET`/`PUT /api/agenda`, and `GET /api/frame/:deviceId/agenda` (the frame page also receives live `agenda` events).
- Restart Home Assistant Core after updating the integration, and reload the frames (or wait for their next reload) so they pick up the new frame page.

## 0.1.94

- The **Frame Call** sidebar panel becomes **Frames**, with a **Calls** tab and a new **Notices** tab.
- Add family notices: short lines that frames show as a small pill above the photo date, on every frame or a chosen one, until tonight, tomorrow night, for an hour, a week, or until deleted. Several notices take turns every 8 seconds. Notices work on every frame, without the Frame Mic app.
- Add the `immich_frame.show_notice` service (`message`, optional `duration` in minutes and `device_id`) so automations can post notices.
- New controller endpoints: `GET`/`POST /api/notices`, `DELETE /api/notices/:id`, and `GET /api/frame/:deviceId/notices` for the frame page, which also receives live `notices` events.
- Restart Home Assistant Core after updating the integration so the renamed panel loads.

## 0.1.93

- Add **Frame Call**, a sidebar panel for two-way calls with frames. The frame answers by itself like an intercom and shows a small *On call* pill. Audio flows directly over WebRTC, so the delay is a fraction of a second. Calls need Frame Mic 0.6 (attached to the release), the Frame Mic Stream switch on, Home Assistant opened over HTTPS, and a device on the home network or a VPN that reaches the frame.
- New controller endpoints: `POST`/`DELETE /api/frames/:deviceId/call`.
- Restart Home Assistant Core after updating the integration so the panel loads.

## 0.1.92

- **Immich Frame Mic** in the media browser shows frames as tiles: ready, *LIVE* while someone listens, and greyed out while the switch is off. Frames use their Home Assistant device names, including names you set, and are sorted by name.

## 0.1.91

- Listen to frame microphones inside Home Assistant: **Media** > **Immich Frame Mic** lists each frame with a Frame Mic key and plays its live stream in the browser. Home Assistant relays the audio with its own login, so it works on HTTPS dashboards and in the companion app away from home. The Frame Mic Stream switch still has to be on.
- Restart Home Assistant Core after updating the integration so the media source loads.

## 0.1.90

- **Frame Mic Stream** `stream_url` is now a live AAC stream that players such as nPlayer and VLC treat as internet radio; the lossless WAV stream moved to `wav_url`. Needs Frame Mic 0.5 (attached to the release).
- Add a **Frame Mic Notification** switch (on by default) that shows or hides the listener in the frame's Android notification.
- Frame Mic 0.5: a new listener takes the mic over instead of getting `409`, which fixes players that reconnect with `Range` requests and stopped after a few seconds. The app also restarts itself after an update, so `adb install -r` needs no visit to the frame.
- Restart Home Assistant Core after updating the integration so the new switch loads.

## 0.1.89

- Route immich-kiosk 0.45+ `/health` checks through the kiosk proxy. Unproxied they hit the controller root, failed, and made frames show **Reconnecting**.

## 0.1.88

- Add a **Frame Speaker** media player per frame. It plays audio from the Home Assistant media browser, local media, or `tts.speak` on the frame speaker through FreeKiosk, with stop and volume control.
- Add a **Frame Mic Stream** switch and the **Frame Mic** companion app (APK attached to the release). Listening stays off until the switch is on, the microphone opens only while someone plays the stream URL, and each app install has its own key, entered under **Frame Mic Key** in the controller console. Frames without a key show the switch as unavailable.
- New controller endpoints: `GET`/`PUT /api/frames/:deviceId/mic`, `POST /api/frames/:deviceId/audio`, and `POST /api/frames/:deviceId/audio/stop`.
- Restart Home Assistant Core after updating the integration so the new entities load.

## 0.1.87

- Send the **Show More Info** setting as immich-kiosk's `more_info_display` parameter as well as the legacy `show_more_info`, so frames that hide the More Info overlay keep it hidden on immich-kiosk 0.44 and newer.

## 0.1.86

- Send frame command acknowledgements with `XMLHttpRequest`, with a plain Fetch fallback, so older Android WebViews can confirm Play, Pause, Previous, and renderer suspend/resume commands.

## 0.1.85

- Stop Immich/NAS image traffic while a frame is off by unmounting the immich-kiosk iframe before FreeKiosk screen-off, then recreate it after screen-on.
- Add acknowledged frame commands so Home Assistant reports a failure when a connected browser did not actually apply next, previous, play, pause, reload, or mute.
- Add explicit **Play** and **Pause** buttons and stateful media-player controls while retaining **Play/Pause** for existing dashboards and automations.
- Report slideshow `playing`, `paused`, `idle`, and `off` states from confirmed renderer state; Previous now reports failure when no earlier asset exists.
- After upgrading, refresh the FreeKiosk frame page once (or restart the app) so an already-open WebView loads the acknowledged command bridge.

## 0.1.84

- Explicitly support whitespace-separated values in **Custom CSS Class**, normalizing tabs, line breaks, and repeated spaces before sending multiple classes to immich-kiosk.
- Correct the CSS examples to target immich-kiosk's renderer container without assuming the custom classes are attached to the `<body>` element, and document single, combined, profile-specific, and clearing behavior.

## 0.1.83

- Add a Home Assistant **Custom CSS Class** text entity and `customCssClass` renderer option. The value is sent to immich-kiosk as `custom_css_class` and is included in saved frame profiles, allowing album/profile-specific CSS such as an `art-gallery` layout.
- Add a FreeKiosk accelerometer-backed **X-Axis Dominant** diagnostic binary sensor. It reports whether the device's X or Y axis is dominant while upright, exposes raw `x`, `y`, and `z` values as attributes, and stays unavailable while flat or near the diagonal transition.

## 0.1.82

- Restore immich-kiosk slideshow auto-advance when served through the controller proxy by restarting polling for early or proxied asset lifecycle events from current immich-kiosk releases.

## 0.1.81

- Add stateful Home Assistant control for immich-kiosk video mute using the browser video API exposed by current immich-kiosk releases. The existing mute button remains available as a quick toggle, while the new switch can explicitly turn kiosk video mute on or off.

## 0.1.80

- Show whether the real-time telemetry push is active: the setup console MQTT Bridge section now reports a "Real-time push" pill plus a per-frame `push` badge, and `/api/mqtt/status` exposes `telemetrySubscribers` counts. This lets you confirm at a glance that the Home Assistant integration is consuming the live stream rather than falling back to polling.

## 0.1.79

- Push FreeKiosk telemetry to Home Assistant in real time over a new controller SSE stream (`/api/frames/<id>/telemetry/events`): motion, screen state, and online/offline now reach Home Assistant in about a second instead of waiting for the 30-second poll, making camera-based presence automations practical. The integration keeps polling as a fallback and reconnects automatically; older controllers without the stream degrade gracefully to polling.

## 0.1.78

- Fix device management (add/edit/delete, MQTT bind/unbind) failing from the Home Assistant ingress panel: the console now builds API request URLs from the `X-Ingress-Path` header the Supervisor provides, so they route back to the add-on instead of resolving against the panel URL and never arriving. Direct LAN access is unchanged.

## 0.1.77

- Prefer the FreeKiosk REST API for hardware commands (screen, brightness, volume) whenever the controller can reach the device; MQTT now carries commands only for broker-only remote frames or as a safe retry. REST confirms real execution and keeps local frames working even when a FreeKiosk release regresses an MQTT command (e.g. screen power). Telemetry, presence, and motion still come over MQTT.
- Reject binding the same MQTT topic to more than one frame (409 `MQTT_TOPIC_BOUND`) so two frames can no longer mirror one device's telemetry and fight over commands.
- Send `Cache-Control: no-store` on the setup console and frame-claim pages so the Home Assistant ingress iframe always reflects live state after bind/unbind/save instead of serving a cached copy.

## 0.1.76

- Add an optional FreeKiosk MQTT bridge: the controller subscribes to `freekiosk/<topic>/availability` and `/state` on a user-provided broker for push telemetry and device online/offline tracking, and publishes `set/*` hardware commands (screen, brightness, volume, reload) with REST fallback in both directions.
- Auto-detect the Mosquitto add-on broker through the Supervisor MQTT service (`mqtt_broker_url` stays blank), with manual `mqtt_*` add-on options and `MQTT_*` env vars for standalone Docker.
- Add an MQTT Bridge section to the setup console that lists FreeKiosk devices seen on the broker and binds them to frames in one click (IP-based suggestions included); MQTT state also keeps the REST auto-discovery IP fresh after DHCP changes.
- Add Home Assistant entities for frame device online/offline (connectivity), camera motion, battery level, battery charging, and WiFi signal, sourced from FreeKiosk telemetry over MQTT or REST.
- Serve `remote/status` from the MQTT cache when the FreeKiosk REST API is unreachable, and shorten REST timeouts while MQTT reports the device offline.

## 0.1.75

- Add Home Assistant weather detail override selects for immich-kiosk weather forecast, humidity, wind, wind direction, visibility, temperature range, and rounded temperature URL queries.
- Preserve existing immich-kiosk `config.yaml` weather location behavior with an explicit `Use Kiosk Config` inherit state for each weather detail override.

## 0.1.74

- Add a Home Assistant Album Order select for immich-kiosk `album_order` values.
- Add Home Assistant profile save and delete controls and services.

## 0.1.73

- Hide the immich-kiosk text metadata icon for image descriptions while preserving date and location metadata icons.

## 0.1.72

- Add a configurable image description scroll speed and calculate long-description animation duration from measured overflow distance.
- Treat image description scroll duration as the maximum cycle duration for very long descriptions.

## 0.1.71

- Add a configurable image description start delay and extra top padding for the slide-up description area.

## 0.1.70

- Stabilize image description slide-up rendering by avoiding visible re-measure toggles, clipping long text before the helper runs, and scrolling only the overflow distance instead of moving the whole caption off-screen.

## 0.1.69

- Scroll image descriptions only when the text exceeds the configured visible area and long-text threshold.
- Make the image description scroll duration, visible area height, overlay opacity, and long-text threshold configurable from the Home Assistant integration and `set_renderer_options`.
- Reduce the default description overlay opacity and keep long descriptions clipped inside their own metadata row so date and location metadata remain separate.

## 0.1.68

- Add a controller-side immich-kiosk description overlay treatment that widens image descriptions and scrolls long text upward inside the lower overlay.

## 0.1.51

- Add mute and volume support to the Home Assistant Slideshow media player entity.

## 0.1.50

- Add a Home Assistant Slideshow media player entity that groups previous, play/pause, and next controls for each frame.

## 0.1.49

- Add a Home Assistant Display light entity for FreeKiosk frames, combining screen on/off and display brightness control.

## 0.1.48

- Add a Home Assistant Current People sensor that mirrors the active Immich person filter and exposes the selected person IDs as attributes.

## 0.1.47

- Add Home Assistant FreeKiosk screen and device-mute status binary sensors.
- Add Home Assistant Screen and Device Mute switches backed by FreeKiosk remote status and commands.
- Keep Media Volume as a stateful number entity while reporting device mute from `audio.muted` when available, falling back to `audio.volume == 0`.

## 0.1.46

- Stream proxied immich-kiosk video range responses instead of buffering each byte-range response in the controller.
- Preserve upstream `Content-Length` for binary and HEAD proxy responses to improve Android WebView media playback stability.

## 0.1.45

- Rename the Home Assistant Album select's no-album state from `All Photos` to `No Album Filter` so person-only filtering is explicit.
- Allow the Albums text entity to clear album selection with `none`, `no filter`, `no album filter`, or `all photos`.

## 0.1.44

- Keep unnamed Immich face groups out of the Home Assistant Person select while still allowing direct person IDs through the People text entity and services.

## 0.1.43

- Add Immich person cache refresh alongside albums, including controller health/setup status.
- Add Home Assistant person filtering with a single-person select, comma-separated People text entity, Refresh People button, and `immich_frame.set_people` / `immich_frame.refresh_people` services.
- Add `require_all_people` support through the renderer URL and a Home Assistant Require All People switch for multi-person filters.

## 0.1.42

- Add Home Assistant media content and orientation selects that map to immich-kiosk `show_videos` and `layout` URL overrides.
- Add a Max Video Length number entity backed by the immich-kiosk `exclude_videos_over` URL override.

## 0.1.41

- Add a dedicated Home Assistant D-pad Up button backed by the FreeKiosk `/api/remote/up` REST endpoint, separate from the diagnostic kiosk mute command.

## 0.1.40

- Add controller-version cache busting and no-store headers for proxied immich-kiosk CSS/JS so fixed-URL Android WebView frames pick up controller-side rendering patches after an add-on update.

## 0.1.39

- Add a proxied immich-kiosk CSS compatibility patch so legacy Android WebView devices keep the blurred background layer filling the whole frame when `image_fit=contain`.

## 0.1.38

- Add a Home Assistant Image Fit select so each frame can switch immich-kiosk between `contain`, `cover`, and `none` from the device UI.

## 0.1.37

- Show `All Photos` in the Home Assistant Album select when no album filter is active instead of leaving the entity as unknown.
- Show `Multiple Albums` in the Album select when the frame is controlled by the multi-album text entity or service.
- Clarify that physical frame pairing uses the controller `/pair` URL, while the add-on root URL opens the setup console.

## 0.1.36

- Show configured frame cards as a vertical list instead of auto-fitting them into horizontal columns.
- Keep the frame pairing code and instructions centered in portrait frame browsers.
- Show `Saved` after device setting updates and clear the message automatically instead of immediately reloading the console.

## 0.1.35

- Resolve add-on console API requests relative to the current page so device save/delete actions work under Home Assistant Ingress as well as direct controller URLs.
- Show the HTTP status when a console API request receives a non-JSON response instead of only showing a generic `Request failed` message.

## 0.1.34

- Replace preview orientation text toggles with visual frame-shape choices for landscape and portrait.
- Keep the same `previewOrientation` form values so existing device and claim flows continue to work unchanged.

## 0.1.33

- Add physical frame pairing from the controller root URL on external hosts and `/pair` on local hosts.
- Add short-code claim APIs and add-on console UI for creating a device from the code shown on the frame.
- Add stable `/f/:alias` frame paths with alias support on devices while keeping `/frame/:deviceId` compatibility.

## 0.1.32

- Clarify that External Frame URL is generated from External Controller URL, not External Kiosk Renderer URL.
- Add an inline copy action for mistaken renderer URLs so they can be moved into External Controller URL before saving.
- Move FreeKiosk remote-control documentation into a compact info tooltip to keep the device settings grid aligned.

## 0.1.31

- Add per-device preview orientation controls for landscape and portrait frame thumbnails.
- Make frame URL previews update immediately while editing local or external controller URLs.
- Collapse detailed frame diagnostics into a closed-by-default Frame Details section.
- Add FreeKiosk documentation and GitHub links near remote control settings.

## 0.1.30

- Simplify the add-on device creation form so only essential fields are visible by default.
- Move inherited URL, external URL, password override, and polling controls into an advanced section with explicit inherited defaults.
- Add lazy frame thumbnails to the device list using each frame's local controller URL.
- Automatically use FreeKiosk remote control when a Remote API URL is provided from the console form.

## 0.1.29

- Add an authenticated read-only integration device list endpoint.
- Update the Home Assistant config flow to choose a controller device from a dropdown after pairing.
- Keep manual device ID entry as a fallback when the controller device list cannot be loaded.

## 0.1.28

- Add a Home Assistant Show Archived switch that passes `show_archived` to immich-kiosk.
- Support archive-only Immich albums, such as direct-upload collections whose assets have `visibility=archive`.

## 0.1.27

- Add automatic Immich album cache refresh in the controller, configured by `album_refresh_interval_seconds`.
- Keep the Home Assistant Refresh Albums button and `immich_frame.refresh_albums` service as immediate manual refresh paths.
- Include the configured album refresh interval in controller health output.

## 0.1.26

- Add FreeKiosk REST proxy endpoints for remote device status, display brightness, and media volume.
- Add Home Assistant display brightness and media volume number entities backed by FreeKiosk's direct 0-100 APIs.
- Add a Home Assistant light level sensor and auto-brightness active diagnostic binary sensor from FreeKiosk status.
- Keep auto-brightness write control version-tolerant because FreeKiosk 1.2.16 reports auto-brightness state but does not expose the documented REST toggle endpoints.

## 0.1.25

- Fix binary kiosk proxy streaming so immich-kiosk static assets such as the loading spinner are delivered with their response body intact.
- Add regression coverage for non-range proxied binary assets.

## 0.1.24

- Fix proxied immich-kiosk slideshow polling by rewriting JavaScript `/asset/` route checks to the controller proxy path.
- Stream full binary kiosk proxy responses instead of buffering them behind the controller, while preserving buffered range responses for media seeking.

## 0.1.23

- Add Home Assistant controls for immich-kiosk clock, weather selection, font size, background blur amount, and image metadata URL overrides.
- Switch weather control to the current immich-kiosk `weather` query behavior while keeping `show_weather` for older kiosk compatibility.
- Document that weather detail fields such as humidity, wind, visibility, and temperature range are configured per immich-kiosk weather location.

## 0.1.22

- Add a Home Assistant Date Filter Preset select for common immich-kiosk date filters.
- Add Filter Start Date and Filter End Date picker entities that write custom `filter_date` ranges.

## 0.1.21

- Add Home Assistant controls for immich-kiosk `filter_date` and `filter_newest` renderer filters.
- Include date/newest filters in frame state, renderer URL generation, profiles, services, and the add-on console diagnostics.

## 0.1.20

- Add a one-time Home Assistant entity registry migration that disables existing legacy Kiosk Mute Toggle entities after the diagnostic demotion.

## 0.1.19

- Demote Kiosk Mute Toggle to a diagnostic, default-disabled Home Assistant entity because Android Device Mute Toggle is the reliable frame-wide audio control path.

## 0.1.18

- Add a Home Assistant Device Mute Toggle button that sends Android `KEYCODE_VOLUME_MUTE` through FreeKiosk.
- Keep Kiosk Mute Toggle separate from Android device audio mute because browser video unmute may be blocked without a real user gesture.

## 0.1.17

- Make Kiosk Mute Toggle click immich-kiosk's real `.navigation--mute` control before falling back to direct video mute state updates.
- Stop relying on the Up Arrow keyboard shortcut as the primary mute path.

## 0.1.16

- Show live frame event connection counts in the add-on console and health/device APIs.
- Fall back to the configured FreeKiosk REST remote endpoint when iframe event commands, including Kiosk Mute Toggle, have no connected frame browser.

## 0.1.15

- Add kiosk password diagnostics and optional per-device kiosk password overrides in the add-on console.
- Add a Home Assistant Kiosk Mute Toggle button and Up/Down Arrow Action selects for immich-kiosk.

## 0.1.14

- Show separate Local Frame URL and External Frame URL values in the add-on console.
- Clarify that remote frames should use a controller tunnel hostname, not the Immich server or direct immich-kiosk hostname.

## 0.1.13

- Preserve `Accept-Ranges` and `Content-Range` headers for proxied immich-kiosk video playback.

## 0.1.12

- Add Home Assistant volume up and volume down buttons for FreeKiosk frame devices.
- Route volume commands through FreeKiosk keyboard media key endpoints.
- Add a Show Videos switch that passes `show_videos` to immich-kiosk renderer URLs.

## 0.1.11

- Handle `text/javascript` kiosk assets with the JavaScript-safe proxy rewriter.
- Make frame commands try the proxied kiosk API and navigation controls before falling back to keyboard events.

## 0.1.10

- Fix kiosk proxy rewriting so JavaScript regular expressions are not modified.

## 0.1.9

- Proxy immich-kiosk through the controller origin for frame pages.
- Bridge Home Assistant next, previous, play/pause, and reload commands into the renderer iframe instead of relying on FreeKiosk key events.
- Keep FreeKiosk REST control for screen on and screen off.

## 0.1.5

- Add FreeKiosk REST remote-control support per frame device.
- Add Home Assistant buttons for next, previous, play/pause, reload, screen on, and screen off.
- Add remote-control settings to the add-on console device editor.

## 0.1.4

- Add local-console device management for multiple frame endpoints.
- Group Home Assistant entities under one Home Assistant device per frame device ID.
- Add a writable Albums text entity and album-name service fields for multi-album frame selection.

## 0.1.3

- Redesign the add-on Web UI into a denser operations console.
- Add Home Assistant controls and URL overrides for immich-kiosk transitions, layouts, image effects, frame UI, progress bar, and burn-in protection.
- Keep offline mode out of frame profiles because it requires persistent assets and has URL override limitations.

## 0.1.2

- Handle the Home Assistant ingress root path when it is forwarded as `//`.

## 0.1.1

- Fix add-on Web UI routing for `/`, `/setup`, and `//setup`.
- Expand the Web UI into an operational console with frame URLs, renderer diagnostics, and sleep override state.
- Add Home Assistant sleep controls for immich-kiosk URL overrides.

## 0.1.0

- Initial Home Assistant add-on packaging.
- Runs the existing Immich Frame Controller Docker image.
- Adds add-on configuration UI, Web UI link, Ingress entry, health watchdog, and default port mapping.
