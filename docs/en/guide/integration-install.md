# Integration Installation (HACS)

The integration provides the Home Assistant entities and services. It is installed from this repository as a HACS custom repository.

## 1. Add the custom repository

[![Open repository in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=hyungyunlim&repository=immich-ha-sa&category=integration)

Or manually: open **HACS**, go to **Custom repositories**, and add `https://github.com/hyungyunlim/immich-ha-sa` with category **Integration**.

## 2. Download and restart

Download **Immich Frame Controller**, then restart Home Assistant.

::: info Versioning
HACS installs the latest tagged GitHub release. Restart Home Assistant after every update so new entities and the **Frames** sidebar panel load.
:::

The integration adds a **Frames** panel to the sidebar for [calls](./speaker-mic#calls), [family notices, and the calendar](./notices) on your frames.

## 3. Add the integration

::: tip Running the add-on?
After the restart, **Settings → Devices & services** shows **Discovered: Immich Frame Controller**. Select **Configure**, confirm, and pick a frame: no URL or [pairing code](./pairing) needed.
:::

[![Add integration to my Home Assistant](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=immich_frame_controller)

Or go to **Settings → Devices & services → Add integration → Immich Frame Controller**, then enter:

- **Controller URL** — keep the prefilled `http://homeassistant.local:8082` for the add-on, or your standalone Docker host URL
- **Device ID** — `lenovo` by default. After pairing, the config flow reads the controller's device list and shows the available devices as choices; if the list cannot be loaded, enter the ID manually.

The config flow then continues to the [pairing step](./pairing).

The **Controller API token** field is an optional fallback. Leave it blank unless you configured `controller_api_token` / `CONTROLLER_API_TOKEN` on the controller.

## Multiple frames

Add the integration once per frame device ID. Entities for the same device ID are grouped under one Home Assistant device page, so `lenovo`, `kitchen`, and `office` can each be adjusted independently. Devices themselves are created in the [controller console](./controller-setup#device-management).

## Updating from 0.1.124 or older

0.1.125 renamed the integration from `immich_frame` to `immich_frame_controller`, and its folder to `custom_components/immich_frame_controller`. The [ImmichFrame integration](https://github.com/mpross512/ha-immich-frame) uses the old name, and Home Assistant holds one integration per name, so the two could not be installed together ([#2](https://github.com/hyungyunlim/immich-ha-sa/issues/2)).

Frames set up under the old name are moved, not added again. A moved frame keeps its device and entities, with the same entity IDs, names, areas and history.

### With HACS

1. Update the integration in HACS, update the add-on, and restart Home Assistant. HACS leaves the old folder in place, so the frames keep running on 0.1.124 until the next step.
2. Add the integration again with this button. It lists the frames to move; submit.

   [![Add integration to my Home Assistant](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=immich_frame_controller)

   Use the button, not the **Add integration** list, which still shows the old copy under the same name. If the add-on set up your first frame without a pairing code, **Settings → Devices & services** also shows a discovered **Immich Frame Controller**, and **Configure** on it does the same.
3. Restart Home Assistant.

The move also deletes the old `custom_components/immich_frame` folder. It leaves the folder alone if it holds another integration.

### With the Home Assistant Marketplace

The Marketplace does not follow a renamed integration. It reports that the repository *changed its domain from immich_frame to immich_frame_controller, uninstall it and install it again*, and it refuses to uninstall while frames are set up.

1. In **Settings → Devices & services → Immich Frame Controller**, delete each frame.
2. Uninstall the integration in the Marketplace, install it again, and restart Home Assistant.
3. Add the frames again, as in [step 3](#_3-add-the-integration).

The entities come back with their default entity IDs. Entity IDs you renamed, custom names and areas have to be set again.

To keep them, copy `custom_components/immich_frame_controller` from the [release's source archive](https://github.com/hyungyunlim/immich-ha-sa/releases/latest) into `/config/custom_components` by hand and restart. Move the frames as in step 2 of the HACS list. Then uninstall the integration in the Marketplace and install it again.

### After the update

- Actions are named `immich_frame_controller.*`. The old `immich_frame.*` names keep working for now, and each use raises a repair issue that names the action to change. They do not work while another integration is installed as `immich_frame`.
- In YAML, rename the `immich_frame:` key to `immich_frame_controller:`.
- A frame microphone saved from the media browser (`media-source://immich_frame/...`) has to be picked again.

## YAML import (advanced)

For controlled deployments, YAML configuration is also supported:

```yaml
immich_frame_controller:
  controller_url: http://<controller-host>:8082
  api_token: !secret immich_frame_controller_token
  device_id: lenovo
```
