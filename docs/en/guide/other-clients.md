# Kiosk Satellite and Image URL

The frame page at `/frame/<device-id>` runs in any Android kiosk browser. [FreeKiosk](./freekiosk) is the one the controller drives: brightness, volume, screen power, the [Frame Speaker and Mic](./speaker-mic), and calls go through its Remote API. Two other ways to show a frame work too:

- **A website screensaver**, such as Kiosk Satellite's, loading the same frame page.
- **An image URL**, `/frame/<device-id>/image`, for apps and devices that show a picture instead of a web page: Kiosk Satellite's Image URL screensaver, e-ink or ESPHome frames, and similar.

## Choosing a client

| | FreeKiosk | Kiosk Satellite, Website | Image URL |
| --- | --- | --- | --- |
| Photos follow albums, people, profiles, and filters from Home Assistant | Yes | Yes | Yes |
| Clock, weather, photo details, notices, calendar, rain | Yes | Yes | No, photos only |
| Videos | Yes | Yes | Skipped |
| Next, Previous, Pause, Reload buttons | Yes | Yes | No |
| Brightness, volume, and screen from Home Assistant | The controller's [FreeKiosk entities](./freekiosk#what-you-get-in-home-assistant) | Kiosk Satellite's own ESPHome device | The client's own controls |
| Frame Speaker, Frame Mic, calls | Yes | No | No |
| Load on the device | Web page in a WebView | Web page in a WebView | One image per slide, no WebView |

FreeKiosk stays the recommended client: everything in this guide works with it, it is open source (MIT), and it installs from Google Play on Android 8.0 or newer.

[Kiosk Satellite](https://github.com/jxlarrea/kiosk-satellite) suits a tablet that is also a Home Assistant wall panel or voice satellite, and runs on Android 7.0 or newer. Its Image URL screensaver suits devices too slow for a web slideshow. It is free for personal use (CC BY-NC-ND 4.0) and installs as an APK from its website.

## Image URL

Add `/image` to the frame URL from the [controller console](./controller-setup):

```text
http://<controller-host>:8082/frame/<device-id>/image
http://<controller-host>:8082/f/<alias>/image
```

Each request answers one JPEG that immich-kiosk picks with the frame's current settings:

- Albums, people (and **Require All People**), date filter, **Newest Filter**, **Album Order**, and **Show Archived**
- **Frame Orientation**: *Portrait only* or *Landscape only* picks photos of that orientation; the other options take any photo

In an album, *newest* and *oldest* order take the next photo on each request, and random order shows each photo once before repeating. immich-kiosk keeps that place while the client asks again within 5 minutes, or within the frame's **Duration** plus a minute if that is longer. After a longer gap it starts the album over, so for a client that fetches rarely, raise **Duration** to match.

A new album, profile, or filter from Home Assistant applies to the next photo, so the client keeps the same address. The controller adds the kiosk password itself; the image client never sees it.

The image URL leaves out everything that is drawn on the page: clock, weather, photo details and descriptions, transitions (the client does its own), notices, calendar, and rain. The sleep schedule and the Next, Previous, and Pause buttons do not apply either. Turn the screen off at night with the client's own screen control or schedule.

To test it, open the address in a browser: each reload shows another photo. immich-kiosk 0.46 and newer also name the photo's Immich asset in the `X-Immich-Asset-ID` response header. When immich-kiosk does not return a photo, the controller answers `502` with immich-kiosk's HTTP status. A 401 means the kiosk password is wrong.

### Kiosk Satellite

1. In Kiosk Satellite's screensaver settings, choose the **Image URL** mode.
2. Set **Image URL** to the frame's image address.
3. Set **Seconds per photo** (60 by default). Kiosk Satellite fetches the address again for every slide.
4. Pick **Transition** and **Fill the screen** to taste.

If a fetch fails, Kiosk Satellite keeps the current photo and tries again 30 seconds later. See its [screensaver documentation](https://kiosksatellite.com/docs/screensavers/) for the other options.

### Other image clients

Any client that downloads an image from a URL works the same way, such as an e-ink frame or an ESPHome display. Every request picks a new photo, so fetch only as often as you want the photo to change.

## Kiosk Satellite website screensaver

To keep everything the frame page shows, use Kiosk Satellite's **Website** screensaver with the frame's stable URL (`/f/<alias>`) instead of the image URL.

- In the controller console, leave **Remote Control** at `none` for that device: the controller's brightness, volume, and screen entities, the Frame Speaker, and the Frame Mic need FreeKiosk.
- Control the screen, brightness, and volume with the entities of Kiosk Satellite's own ESPHome device in Home Assistant.
- Next, Previous, Pause, and Reload still work, because they reach the frame page itself.
