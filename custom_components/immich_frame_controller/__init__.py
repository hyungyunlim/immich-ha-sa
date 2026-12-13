from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import timedelta
import logging

from aiohttp import ClientError
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ConfigEntryAuthFailed, ConfigEntryNotReady, HomeAssistantError
from homeassistant.helpers import aiohttp_client, config_validation as cv, issue_registry as ir
from homeassistant.helpers.service import async_set_service_schema
from homeassistant.util import dt as dt_util

from .api import ImmichFrameApiError, ImmichFrameClient, TelemetryStreamUnsupported
from .const import (
    CONF_API_TOKEN,
    CONF_CONTROLLER_URL,
    CONF_DEVICE_ID,
    DATA_CLIENT,
    DATA_COORDINATOR,
    DATA_HTTP_REGISTERED,
    DEFAULT_DEVICE_ID,
    DOMAIN,
    LEGACY_DOMAIN,
    SERVICE_REFRESH_ALBUMS,
    SERVICE_REFRESH_PEOPLE,
    SERVICE_DELETE_PROFILE,
    SERVICE_SAVE_PROFILE,
    SERVICE_SET_ALBUM,
    SERVICE_SET_PEOPLE,
    SERVICE_SET_NETWORK_MODE,
    SERVICE_SET_PROFILE,
    SERVICE_SET_RENDERER_OPTIONS,
    SERVICE_SHOW_NOTICE,
)
from .coordinator import ImmichFrameCoordinator
from .legacy import async_adopt_legacy_entry, async_legacy_domain_is_free
from .panel import async_register_panel, controller_client
from .media_source import ImmichFrameMicStreamView
from .profile_helpers import (
    existing_profile_for_id,
    profile_from_frame_state,
    profile_id_for_delete,
    profile_id_for_save,
    profile_name_for_save,
)

LOGGER = logging.getLogger(__name__)

TELEMETRY_BACKOFF_START = 5
TELEMETRY_BACKOFF_MAX = 60

PLATFORMS = [
    Platform.BINARY_SENSOR,
    Platform.SELECT,
    Platform.NUMBER,
    Platform.BUTTON,
    Platform.DATE,
    Platform.LIGHT,
    Platform.MEDIA_PLAYER,
    Platform.SENSOR,
    Platform.SWITCH,
    Platform.TEXT,
]

CONFIG_SCHEMA = vol.Schema(
    {
        DOMAIN: vol.Schema(
            {
                vol.Required(CONF_CONTROLLER_URL): cv.url,
                vol.Optional(CONF_API_TOKEN): cv.string,
                vol.Optional(CONF_DEVICE_ID, default=DEFAULT_DEVICE_ID): cv.string,
            }
        )
    },
    extra=vol.ALLOW_EXTRA,
)


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    hass.data.setdefault(DOMAIN, {})
    _register_services(hass, await async_legacy_domain_is_free(hass))

    conf = config.get(DOMAIN)
    if conf:
        hass.async_create_task(
            hass.config_entries.flow.async_init(
                DOMAIN,
                context={"source": config_entries.SOURCE_IMPORT},
                data={
                    CONF_CONTROLLER_URL: conf[CONF_CONTROLLER_URL],
                    CONF_API_TOKEN: conf.get(CONF_API_TOKEN),
                    CONF_DEVICE_ID: conf[CONF_DEVICE_ID],
                },
            )
        )

    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    # A frame moved from the old domain keeps its device and entities; before the platforms load
    await async_adopt_legacy_entry(hass, entry)

    session = aiohttp_client.async_get_clientsession(hass)
    client = ImmichFrameClient(
        session,
        entry.data[CONF_CONTROLLER_URL],
        entry.data.get(CONF_DEVICE_ID, DEFAULT_DEVICE_ID),
        entry.data.get(CONF_API_TOKEN),
    )
    coordinator = ImmichFrameCoordinator(hass, client)

    try:
        await coordinator.async_config_entry_first_refresh()
    except ImmichFrameApiError as err:
        if err.code in {"401", "403", "UNAUTHORIZED"}:
            raise ConfigEntryAuthFailed(err.message) from err
        raise ConfigEntryNotReady(err.message) from err
    except (ClientError, TimeoutError, ValueError) as err:
        raise ConfigEntryNotReady("Unable to connect to Immich frame controller") from err

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = {
        DATA_CLIENT: client,
        DATA_COORDINATOR: coordinator,
    }

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    # Frame Mic media browser relay and the Frames panel; registered once for all frames
    # (kept outside hass.data[DOMAIN], whose values are all per-frame runtimes)
    if not hass.data.get(DATA_HTTP_REGISTERED):
        hass.data[DATA_HTTP_REGISTERED] = True
        hass.http.register_view(ImmichFrameMicStreamView())
        await async_register_panel(hass)

    # Push real-time remote-status updates (motion, screen, availability) between
    # the coordinator's periodic polls. Falls back silently to polling when the
    # controller has no telemetry stream.
    entry.async_create_background_task(
        hass,
        _telemetry_push_listener(client, coordinator),
        name=f"{DOMAIN}_telemetry_{entry.entry_id}",
    )
    return True


async def _telemetry_push_listener(client: ImmichFrameClient, coordinator: ImmichFrameCoordinator) -> None:
    backoff = TELEMETRY_BACKOFF_START
    while True:
        try:
            async for payload in client.stream_telemetry():
                if coordinator.data is not None:
                    coordinator.async_set_updated_data({**coordinator.data, "remote_status": payload})
                backoff = TELEMETRY_BACKOFF_START
        except TelemetryStreamUnsupported:
            LOGGER.debug("Controller has no telemetry stream; using polling only")
            return
        except asyncio.CancelledError:
            raise
        except (ClientError, TimeoutError) as err:
            LOGGER.debug("Telemetry stream disconnected (%s); reconnecting in %ss", err, backoff)
        except Exception:  # noqa: BLE001 - keep the listener alive across unexpected errors
            LOGGER.exception("Unexpected telemetry stream error; reconnecting in %ss", backoff)
        await asyncio.sleep(backoff)
        backoff = min(backoff * 2, TELEMETRY_BACKOFF_MAX)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        hass.data[DOMAIN].pop(entry.entry_id)
    return unload_ok


def _register_services(hass: HomeAssistant, legacy_actions: bool) -> None:
    if hass.services.has_service(DOMAIN, SERVICE_SET_ALBUM):
        return

    def register(name: str, handler: Callable[[ServiceCall], Awaitable[None]], schema: vol.Schema) -> None:
        hass.services.async_register(DOMAIN, name, handler, schema=schema)
        if legacy_actions:
            # ponytail: automations written for immich_frame.* keep working; drop with the next breaking release
            hass.services.async_register(LEGACY_DOMAIN, name, _legacy_action(hass, handler), schema=schema)
            # Described here: Home Assistant would otherwise look for an integration named
            # immich_frame to describe it, and log an error once the old folder is gone
            async_set_service_schema(hass, LEGACY_DOMAIN, name, {"description": f"Renamed to {DOMAIN}.{name}."})

    async def set_album(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        album_ids = call.data.get("album_ids")
        album_id = call.data.get("album_id")
        album_names = call.data.get("album_names")
        album_name = call.data.get("album_name")
        if album_names or album_name:
            selected_album_ids = _album_ids_for_names(
                coordinator.data.get("albums", {}).get("items", []),
                album_names or [album_name],
            )
        elif album_ids or album_id:
            selected_album_ids = album_ids or [album_id]
        else:
            raise HomeAssistantError("album_id, album_ids, album_name, or album_names is required")
        await client.update_frame_state({"activeAlbumIds": selected_album_ids})
        await coordinator.async_request_refresh()

    async def set_people(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        person_ids = call.data.get("person_ids")
        person_id = call.data.get("person_id")
        person_names = call.data.get("person_names")
        person_name = call.data.get("person_name")
        if person_names or person_name:
            selected_person_ids = _person_ids_for_names(
                coordinator.data.get("people", {}).get("items", []),
                person_names or [person_name],
            )
        elif person_ids or person_id:
            selected_person_ids = person_ids or [person_id]
        else:
            raise HomeAssistantError("person_id, person_ids, person_name, or person_names is required")
        await client.update_frame_state({"activePersonIds": selected_person_ids})
        await coordinator.async_request_refresh()

    async def set_profile(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        await client.apply_profile(call.data["profile_id"])
        await coordinator.async_request_refresh()

    async def save_profile(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        state = await client.frame_state()
        profiles = await client.profiles()
        requested_name = call.data.get("name")
        requested_profile_id = call.data.get("profile_id")
        name = profile_name_for_save(profiles, state, requested_name, requested_profile_id)
        profile_id = profile_id_for_save(name, requested_profile_id, state, requested_name)
        if not call.data.get("overwrite", True) and existing_profile_for_id(profiles, profile_id):
            raise HomeAssistantError(f"Profile already exists: {profile_id}")
        profile = profile_from_frame_state(state, profile_id, name)
        await client.upsert_profile(profile_id, profile)
        await client.update_frame_state({"activeProfileId": profile_id})
        coordinator.profile_name_draft = name
        coordinator.profile_id_draft = profile_id
        await coordinator.async_request_refresh()

    async def delete_profile(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        state = await client.frame_state()
        profile_id = profile_id_for_delete(call.data.get("profile_id"), state)
        if profile_id == "default":
            raise HomeAssistantError("The default profile cannot be deleted")
        await client.delete_profile(profile_id)
        if coordinator.profile_id_draft == profile_id:
            coordinator.profile_id_draft = ""
        await coordinator.async_request_refresh()

    async def refresh_albums(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        await client.refresh_albums()
        await coordinator.async_request_refresh()

    async def refresh_people(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        await client.refresh_people()
        await coordinator.async_request_refresh()

    async def set_renderer_options(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        patch = {
            key: value
            for key, value in call.data.items()
            if key != CONF_DEVICE_ID and value is not None
        }
        await client.update_frame_state(patch)
        await coordinator.async_request_refresh()

    async def set_network_mode(call: ServiceCall) -> None:
        client, coordinator = _runtime_for_call(hass, call)
        await client.update_frame_state({"networkMode": call.data["network_mode"]})
        await coordinator.async_request_refresh()

    register(
        SERVICE_SET_ALBUM,
        set_album,
        schema=vol.Schema(
            {
                vol.Optional(CONF_DEVICE_ID): cv.string,
                vol.Optional("album_id"): cv.string,
                vol.Optional("album_ids"): vol.All(cv.ensure_list, [cv.string]),
                vol.Optional("album_name"): cv.string,
                vol.Optional("album_names"): vol.All(cv.ensure_list, [cv.string]),
            }
        ),
    )
    register(
        SERVICE_SET_PROFILE,
        set_profile,
        schema=vol.Schema({vol.Optional(CONF_DEVICE_ID): cv.string, "profile_id": cv.string}),
    )
    register(
        SERVICE_SAVE_PROFILE,
        save_profile,
        schema=vol.Schema(
            {
                vol.Optional(CONF_DEVICE_ID): cv.string,
                vol.Optional("profile_id"): cv.string,
                vol.Optional("name"): cv.string,
                vol.Optional("overwrite", default=True): cv.boolean,
            }
        ),
    )
    register(
        SERVICE_DELETE_PROFILE,
        delete_profile,
        schema=vol.Schema(
            {
                vol.Optional(CONF_DEVICE_ID): cv.string,
                vol.Optional("profile_id"): cv.string,
            }
        ),
    )
    register(
        SERVICE_SET_PEOPLE,
        set_people,
        schema=vol.Schema(
            {
                vol.Optional(CONF_DEVICE_ID): cv.string,
                vol.Optional("person_id"): cv.string,
                vol.Optional("person_ids"): vol.All(cv.ensure_list, [cv.string]),
                vol.Optional("person_name"): cv.string,
                vol.Optional("person_names"): vol.All(cv.ensure_list, [cv.string]),
            }
        ),
    )
    register(
        SERVICE_REFRESH_ALBUMS,
        refresh_albums,
        schema=vol.Schema({vol.Optional(CONF_DEVICE_ID): cv.string}),
    )
    register(
        SERVICE_REFRESH_PEOPLE,
        refresh_people,
        schema=vol.Schema({vol.Optional(CONF_DEVICE_ID): cv.string}),
    )
    register(
        SERVICE_SET_RENDERER_OPTIONS,
        set_renderer_options,
        schema=vol.Schema(
            {
                vol.Optional(CONF_DEVICE_ID): cv.string,
                vol.Optional("durationSeconds"): cv.positive_int,
                vol.Optional("imageFit"): vol.In(["contain", "cover", "none"]),
                vol.Optional("customCssClass"): vol.All(cv.string, vol.Length(max=128)),
                vol.Optional("showTime"): cv.boolean,
                vol.Optional("timeFormat"): vol.In(["24", "12"]),
                vol.Optional("showAmPm"): cv.boolean,
                vol.Optional("showSeconds"): cv.boolean,
                vol.Optional("showDate"): cv.boolean,
                vol.Optional("dateFormat"): cv.string,
                vol.Optional("clockSource"): vol.In(["client", "server"]),
                vol.Optional("showWeather"): cv.boolean,
                vol.Optional("weatherLocation"): cv.string,
                vol.Optional("weatherRotationInterval"): vol.All(vol.Coerce(int), vol.Range(min=10, max=3600)),
                vol.Optional("weatherShowForecast"): vol.In(["inherit", "true", "false"]),
                vol.Optional("weatherShowHumidity"): vol.In(["inherit", "true", "false"]),
                vol.Optional("weatherShowWind"): vol.In(["inherit", "true", "false"]),
                vol.Optional("weatherShowWindDirection"): vol.In(["inherit", "true", "false"]),
                vol.Optional("weatherShowVisibility"): vol.In(["inherit", "true", "false"]),
                vol.Optional("weatherShowTemperatureRange"): vol.In(["inherit", "true", "false"]),
                vol.Optional("weatherRoundTemperature"): vol.In(["inherit", "true", "false"]),
                vol.Optional("activePersonIds"): vol.All(cv.ensure_list, [cv.string]),
                vol.Optional("requireAllPeople"): cv.boolean,
                vol.Optional("showVideos"): cv.boolean,
                vol.Optional("kioskVideoMuted"): cv.boolean,
                vol.Optional("excludeVideosOver"): vol.All(vol.Coerce(int), vol.Range(min=0, max=86400)),
                vol.Optional("showArchived"): cv.boolean,
                vol.Optional("filterDate"): cv.string,
                vol.Optional("filterNewest"): vol.All(vol.Coerce(int), vol.Range(min=0, max=50000)),
                vol.Optional("albumOrder"): vol.In(["random", "newest", "oldest"]),
                vol.Optional("transition"): vol.In(["none", "fade", "cross-fade"]),
                vol.Optional("fadeTransitionDuration"): vol.Coerce(float),
                vol.Optional("crossFadeTransitionDuration"): vol.Coerce(float),
                vol.Optional("layout"): vol.In(
                    ["single", "portrait", "landscape", "splitview", "splitview-landscape"]
                ),
                vol.Optional("imageEffect"): vol.In(["none", "zoom", "smart-zoom"]),
                vol.Optional("imageEffectAmount"): cv.positive_int,
                vol.Optional("backgroundBlur"): cv.boolean,
                vol.Optional("backgroundBlurAmount"): vol.All(vol.Coerce(int), vol.Range(min=0, max=100)),
                vol.Optional("fontSize"): vol.All(vol.Coerce(int), vol.Range(min=50, max=250)),
                vol.Optional("frameless"): cv.boolean,
                vol.Optional("disableNavigation"): cv.boolean,
                vol.Optional("hideCursor"): cv.boolean,
                vol.Optional("showProgressBar"): cv.boolean,
                vol.Optional("progressBarPosition"): vol.In(["top", "bottom"]),
                vol.Optional("showImageRating"): cv.boolean,
                vol.Optional("showOwner"): cv.boolean,
                vol.Optional("showAlbumName"): cv.boolean,
                vol.Optional("showPersonName"): cv.boolean,
                vol.Optional("showPersonAge"): cv.boolean,
                vol.Optional("showImageTime"): cv.boolean,
                vol.Optional("imageTimeFormat"): vol.In(["24", "12"]),
                vol.Optional("showImageDate"): cv.boolean,
                vol.Optional("imageDateFormat"): cv.string,
                vol.Optional("showImageDescription"): cv.boolean,
                vol.Optional("imageDescriptionScrollDuration"): vol.All(vol.Coerce(float), vol.Range(min=10, max=240)),
                vol.Optional("imageDescriptionScrollSpeed"): vol.All(vol.Coerce(float), vol.Range(min=0.5, max=20)),
                vol.Optional("imageDescriptionStartDelay"): vol.All(vol.Coerce(float), vol.Range(min=0, max=60)),
                vol.Optional("imageDescriptionAreaHeight"): vol.All(vol.Coerce(float), vol.Range(min=3, max=12)),
                vol.Optional("imageDescriptionOverlayOpacity"): vol.All(vol.Coerce(float), vol.Range(min=0, max=60)),
                vol.Optional("imageDescriptionLongThresholdLines"): vol.All(vol.Coerce(float), vol.Range(min=2, max=10)),
                vol.Optional("showImageCamera"): cv.boolean,
                vol.Optional("showImageExif"): cv.boolean,
                vol.Optional("showImageLocation"): cv.boolean,
                vol.Optional("showImageQr"): cv.boolean,
                vol.Optional("showImageId"): cv.boolean,
                vol.Optional("showUser"): cv.boolean,
                vol.Optional("showMoreInfo"): cv.boolean,
                vol.Optional("burnInInterval"): vol.All(vol.Coerce(int), vol.Range(min=0, max=1440)),
                vol.Optional("burnInDuration"): vol.All(vol.Coerce(int), vol.Range(min=1, max=3600)),
                vol.Optional("burnInOpacity"): vol.All(vol.Coerce(int), vol.Range(min=0, max=100)),
                vol.Optional("sleepStart"): cv.string,
                vol.Optional("sleepEnd"): cv.string,
                vol.Optional("sleepIcon"): cv.boolean,
                vol.Optional("sleepDimScreen"): cv.boolean,
                vol.Optional("disableSleep"): cv.boolean,
            }
        ),
    )
    register(
        SERVICE_SET_NETWORK_MODE,
        set_network_mode,
        schema=vol.Schema(
            {
                vol.Optional(CONF_DEVICE_ID): cv.string,
                "network_mode": vol.In(["auto", "local", "external"]),
            }
        ),
    )

    async def show_notice(call: ServiceCall) -> None:
        """Shows a family notice on every frame, or on device_id, optionally for `duration` minutes."""
        client = controller_client(hass)
        if client is None:
            raise HomeAssistantError("No Immich frame controller is configured")
        minutes = call.data.get("duration")
        until = (dt_util.utcnow() + timedelta(minutes=minutes)).isoformat() if minutes else None
        device_id = call.data.get(CONF_DEVICE_ID)
        try:
            await client.add_notice(call.data["message"], [device_id] if device_id else [], until)
        except ImmichFrameApiError as err:
            raise HomeAssistantError(err.message) from err

    register(
        SERVICE_SHOW_NOTICE,
        show_notice,
        schema=vol.Schema(
            {
                vol.Required("message"): vol.All(cv.string, vol.Length(min=1, max=140)),
                vol.Optional("duration"): vol.All(vol.Coerce(int), vol.Range(min=1, max=525600)),
                vol.Optional(CONF_DEVICE_ID): cv.string,
            }
        ),
    )


def _legacy_action(
    hass: HomeAssistant,
    handler: Callable[[ServiceCall], Awaitable[None]],
) -> Callable[[ServiceCall], Awaitable[None]]:
    """The same action under the domain before 0.1.125, with a repair issue that asks to rename it."""

    async def call_legacy(call: ServiceCall) -> None:
        ir.async_create_issue(
            hass,
            DOMAIN,
            f"legacy_action_{call.service}",
            is_fixable=False,
            severity=ir.IssueSeverity.WARNING,
            translation_key="legacy_action",
            translation_placeholders={
                "old": f"{LEGACY_DOMAIN}.{call.service}",
                "new": f"{DOMAIN}.{call.service}",
            },
        )
        await handler(call)

    return call_legacy


def _runtime_for_call(
    hass: HomeAssistant,
    call: ServiceCall,
) -> tuple[ImmichFrameClient, ImmichFrameCoordinator]:
    device_id = call.data.get(CONF_DEVICE_ID)
    runtimes = hass.data.get(DOMAIN, {})
    if not runtimes:
        raise HomeAssistantError("No Immich frame controller is configured")

    if device_id:
        for runtime in runtimes.values():
            client = runtime[DATA_CLIENT]
            if client.device_id == device_id:
                return client, runtime[DATA_COORDINATOR]
        raise HomeAssistantError(f"No Immich frame controller configured for {device_id}")

    if len(runtimes) > 1:
        raise HomeAssistantError("device_id is required when multiple frames are configured")

    runtime = next(iter(runtimes.values()))
    return runtime[DATA_CLIENT], runtime[DATA_COORDINATOR]


def _album_ids_for_names(albums: list[dict], names: list[str]) -> list[str]:
    selected: list[str] = []
    unknown: list[str] = []
    for name in names:
        normalized = str(name).strip().casefold()
        album = next(
            (
                album
                for album in albums
                if album.get("albumName", "").casefold() == normalized or album.get("id") == name
            ),
            None,
        )
        if album:
            selected.append(album["id"])
        else:
            unknown.append(str(name))

    if unknown:
        raise HomeAssistantError(f"Unknown Immich album: {', '.join(unknown)}")

    return list(dict.fromkeys(selected))


def _person_ids_for_names(people: list[dict], names: list[str]) -> list[str]:
    selected: list[str] = []
    unknown: list[str] = []
    for name in names:
        raw_name = str(name).strip()
        if raw_name == "all":
            selected.append(raw_name)
            continue
        normalized = raw_name.casefold()
        by_id = next((person for person in people if person.get("id") == raw_name), None)
        if by_id:
            selected.append(by_id["id"])
            continue

        matches = [
            person
            for person in people
            if str(person.get("name") or "").strip().casefold() == normalized
        ]
        if len(matches) == 1:
            selected.append(matches[0]["id"])
        elif len(matches) > 1:
            raise HomeAssistantError(f"Ambiguous Immich person name: {raw_name}. Use person_id instead.")
        else:
            unknown.append(raw_name)

    if unknown:
        raise HomeAssistantError(f"Unknown Immich person: {', '.join(unknown)}")

    return list(dict.fromkeys(selected))
