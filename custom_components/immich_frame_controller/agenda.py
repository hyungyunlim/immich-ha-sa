"""Calendar agenda for the frames: upcoming events from chosen Home Assistant calendars, and rain.

Any calendar entity works (Google Calendar, Remote Calendar, local calendars). Each frame has its own
calendars, number of days and widget choice. Every 15 minutes, and whenever the settings change in the
Frames panel, the integration reads the upcoming events and pushes each frame's list to the controller.
A frame shows them between family notices, or, with the widget on, in a card with this month's calendar.

A frame can also follow a rain binary sensor (KMA AWS Weather's has the rainfall in its attributes).
Its changes go out at once with the cached events, so the pill says when rain starts and how hard it falls.
"""

from __future__ import annotations

from datetime import timedelta
import logging
from typing import Any

from aiohttp import ClientError

from homeassistant.core import CALLBACK_TYPE, Event, EventStateChangedData, HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .api import ImmichFrameApiError, ImmichFrameClient
from .const import DOMAIN, LEGACY_DOMAIN

_LOGGER = logging.getLogger(__name__)

REFRESH_INTERVAL = timedelta(minutes=15)
MAX_ITEMS = 100  # the controller's limit
ERRORS = (HomeAssistantError, ImmichFrameApiError, ClientError, TimeoutError)


class AgendaManager:
    """Keeps each frame's agenda settings and pushes its upcoming events and rain to the controller."""

    def __init__(self, hass: HomeAssistant, client: Any) -> None:
        self.hass = hass
        self._client = client  # () -> ImmichFrameClient | None
        self._store: Store[dict[str, Any]] = Store(hass, 1, f"{DOMAIN}.agenda")
        # {"frames": {device_id: {"calendars": [...], "days": 3, "widget": False, "rain": "binary_sensor.x"}}}
        self.settings: dict[str, Any] = {"frames": {}}
        self.items: dict[str, list[dict[str, Any]]] = {}  # device_id -> events shown there
        self.error: str | None = None
        self._pushed_rain: dict[str, Any] | None = None
        self._unsub_rain: CALLBACK_TYPE | None = None

    async def async_start(self) -> None:
        stored = await self._store.async_load()
        if stored is None:  # saved under the domain before 0.1.125
            legacy: Store[dict[str, Any]] = Store(self.hass, 1, f"{LEGACY_DOMAIN}.agenda")
            stored = await legacy.async_load()
            # Another integration uses that domain too: only this shape is ours to move
            if stored and ("frames" in stored or "device_ids" in stored):
                await self._store.async_save(stored)
                await legacy.async_remove()
            else:
                stored = None
        stored = stored or {}
        if "device_ids" in stored:  # before 0.1.108 the chosen frames shared one setting
            shared = {key: stored.get(key, default) for key, default in (("calendars", []), ("days", 3), ("widget", False))}
            stored = {"frames": {device_id: dict(shared) for device_id in stored["device_ids"]}}
        self.settings.update(stored)
        async_track_time_interval(self.hass, self._async_tick, REFRESH_INTERVAL)
        async_at_started(self.hass, self._async_tick)  # calendars set up after this integration
        self._track_rain()

    async def _async_tick(self, *_: Any) -> None:
        await self.async_refresh()

    async def async_update(self, device_id: str, calendars: list[str], days: int, widget: bool, rain: str = "") -> None:
        frames = self.settings["frames"]
        if calendars or widget or rain:
            frames[device_id] = {"calendars": calendars, "days": days, "widget": widget, "rain": rain}
        else:
            frames.pop(device_id, None)
        await self._store.async_save(self.settings)
        self._track_rain()
        await self.async_refresh()

    async def async_refresh(self) -> None:
        if self._client() is None:
            return
        frames: dict[str, dict[str, Any]] = self.settings["frames"]
        try:
            calendars = sorted({c for frame in frames.values() for c in frame["calendars"]})
            days = max((frame["days"] for frame in frames.values() if frame["calendars"]), default=1)
            events = await self._async_events(calendars, days) if calendars else {}
            self.items = {
                device_id: _frame_items(events, frame["calendars"], frame["days"]) for device_id, frame in frames.items()
            }
        except ERRORS as err:
            self._fail(err)
            return
        await self._async_push()

    async def _async_push(self, rain_changed_only: bool = False) -> None:
        """Sends the cached events with the current rain; for a rain update, only if what a frame shows changed."""
        client: ImmichFrameClient | None = self._client()
        if client is None:
            return
        frames: dict[str, dict[str, Any]] = self.settings["frames"]
        rain = {device_id: _rain(self.hass, frame.get("rain")) for device_id, frame in frames.items()}
        if rain_changed_only and rain == self._pushed_rain:
            return
        # The widget shows the month and notices even without calendars, so such frames go along too
        payload = {
            device_id: {"items": self.items.get(device_id, []), "widget": frame["widget"]}
            | ({"rain": rain[device_id]} if rain[device_id] else {})
            for device_id, frame in frames.items()
        }
        try:
            await client.set_agenda(payload, self.hass.config.language)
        except ERRORS as err:
            self._fail(err)
            return
        self._pushed_rain = rain
        self.error = None

    def _fail(self, err: Exception) -> None:
        self.error = str(getattr(err, "message", err))
        _LOGGER.warning("Could not update the frame agenda: %s", self.error)

    def _track_rain(self) -> None:
        if self._unsub_rain:
            self._unsub_rain()
            self._unsub_rain = None
        entities = sorted({frame["rain"] for frame in self.settings["frames"].values() if frame.get("rain")})
        if entities:
            self._unsub_rain = async_track_state_change_event(self.hass, entities, self._async_rain_changed)

    async def _async_rain_changed(self, _event: Event[EventStateChangedData]) -> None:
        await self._async_push(rain_changed_only=True)

    async def _async_events(self, calendars: list[str], days: int) -> dict[str, list[dict[str, Any]]]:
        """Events per calendar, from the start of today for `days` days."""
        start = dt_util.start_of_local_day()  # keeps today's all-day and ongoing events
        response = await self.hass.services.async_call(
            "calendar",
            "get_events",
            {"entity_id": calendars, "start_date_time": start, "end_date_time": start + timedelta(days=days)},
            blocking=True,
            return_response=True,
        )
        events: dict[str, list[dict[str, Any]]] = {}
        for entity_id, result in (response or {}).items():
            for event in result.get("events", []):
                title = str(event.get("summary") or "").strip()[:140]
                if not title:
                    continue
                item = {"title": title, "start": event["start"], "allDay": "T" not in event["start"]}
                if event.get("end"):
                    item["end"] = event["end"]
                events.setdefault(entity_id, []).append(item)
        return events


def _rain(hass: HomeAssistant, entity_id: str | None) -> dict[str, Any] | None:
    """A rain binary sensor as the controller takes it; attributes it lacks are left empty."""
    state = hass.states.get(entity_id) if entity_id else None
    if state is None or state.state not in ("on", "off"):
        return None  # unavailable: the frame shows nothing rather than stale rain
    attrs = state.attributes

    def mm(value: Any) -> float | None:
        return float(value) if isinstance(value, (int, float)) and 0 <= value <= 1000 else None

    def time(value: Any) -> str | None:
        parsed = dt_util.parse_datetime(value) if isinstance(value, str) else None
        return parsed.isoformat() if parsed and parsed.tzinfo else None

    def series(value: Any, top: float) -> list[float]:
        return [v for v in value if isinstance(v, (int, float)) and 0 <= v <= top][:24] if isinstance(value, list) else []

    return {
        "raining": state.state == "on",
        "started": time(attrs.get("started")),
        "stopped": time(attrs.get("stopped")),
        "hour": mm(attrs.get("rain_60m")),
        "radar": mm(attrs.get("radar")),  # mm/h on the radar there (KMA AWS Weather 0.1.2+)
        "today": mm(attrs.get("rain_today")),
        "recent": series(attrs.get("recent"), 1000),
        "wet": [int(v) for v in series(attrs.get("wet"), 60)],
    }


def _frame_items(events: dict[str, list[dict[str, Any]]], calendars: list[str], days: int) -> list[dict[str, Any]]:
    """One frame's events: from its calendars and within its days, sorted, without duplicates."""
    cutoff = (dt_util.start_of_local_day() + timedelta(days=days)).date().isoformat()
    items: dict[tuple[str, str], dict[str, Any]] = {}
    for calendar in calendars:
        for item in events.get(calendar, []):
            # Starts are local, so their dates compare as text
            if item["start"][:10] < cutoff:
                # The same calendar subscribed from two accounts would show every event twice
                items.setdefault((item["title"], item["start"]), item)
    # On each day all-day events come first
    ordered = sorted(items.values(), key=lambda i: (i["start"][:10], not i["allDay"], i["start"]))
    return ordered[:MAX_ITEMS]
