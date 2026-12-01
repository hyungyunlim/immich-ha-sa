from __future__ import annotations

from datetime import timedelta
import logging
from typing import Any

from homeassistant.helpers.debounce import Debouncer
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.core import HomeAssistant

from .api import ImmichFrameApiError, ImmichFrameClient
from .const import DOMAIN

LOGGER = logging.getLogger(__name__)


class ImmichFrameCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    def __init__(self, hass: HomeAssistant, client: ImmichFrameClient) -> None:
        super().__init__(
            hass,
            LOGGER,
            name=DOMAIN,
            update_interval=timedelta(seconds=30),
            # A press or slider change refreshes at most once a second instead of HA's default 10 s, so its result
            # (e.g. the volume a kiosk overlay shows as a bar) reaches HA right away even for repeated presses.
            request_refresh_debouncer=Debouncer(hass, LOGGER, cooldown=1, immediate=True),
        )
        self.client = client
        self.profile_name_draft = ""
        self.profile_id_draft = ""

    async def _async_update_data(self) -> dict[str, Any]:
        state = await self.client.frame_state()
        albums = await self.client.albums()
        people = await self.client.people()
        profiles = await self.client.profiles()
        remote_status: dict[str, Any] | None = None
        try:
            remote_status = await self.client.remote_status()
        except ImmichFrameApiError as err:
            LOGGER.debug("Unable to update FreeKiosk remote status: %s", err.message)
        mic: dict[str, Any] | None = None
        try:
            mic = await self.client.mic_status()
        except ImmichFrameApiError as err:
            # MIC_NOT_CONFIGURED is the normal case for frames without the Frame Mic app
            LOGGER.debug("Frame Mic status unavailable: %s", err.message)
        return {
            "state": state,
            "albums": albums,
            "people": people,
            "profiles": profiles,
            "remote_status": remote_status,
            "mic": mic,
        }
