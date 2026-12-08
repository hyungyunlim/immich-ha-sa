"""Brings frames over from `immich_frame`, this integration's domain before 0.1.125.

A config entry cannot change its domain. So each frame set up under the old domain gets a twin
entry here, and the twin takes over its device and entities before its own platforms load: the
entity IDs, names, areas and history carry on. The old entry is then removed.

The ImmichFrame integration uses `immich_frame` as well. Only entries that hold a controller URL
are this integration's, and only a folder whose manifest names this repository is its old copy.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
import shutil
from types import MappingProxyType

from homeassistant.config_entries import SOURCE_IMPORT, ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.loader import IntegrationNotFound, async_get_integration

from .const import CONF_CONTROLLER_URL, CONF_DEVICE_ID, DOMAIN, LEGACY_DOMAIN

LOGGER = logging.getLogger(__name__)

# In the data of a twin entry until it has taken over the legacy entry with this ID
CONF_LEGACY_ENTRY_ID = "legacy_entry_id"
REPOSITORY = "hyungyunlim/immich-ha-sa"


def legacy_entries(hass: HomeAssistant) -> list[ConfigEntry]:
    """Frames still set up under the old domain that have no entry here yet."""
    here = {
        (entry.data.get(CONF_CONTROLLER_URL), entry.data.get(CONF_DEVICE_ID))
        for entry in hass.config_entries.async_entries(DOMAIN)
    }
    return [
        entry
        for entry in hass.config_entries.async_entries(LEGACY_DOMAIN)
        if CONF_CONTROLLER_URL in entry.data
        and (entry.data[CONF_CONTROLLER_URL], entry.data.get(CONF_DEVICE_ID)) not in here
    ]


async def async_move_legacy_entries(hass: HomeAssistant) -> int:
    """Gives every legacy frame a twin entry here, and returns how many moved."""
    moved = 0
    for legacy in legacy_entries(hass):
        disabled_by = legacy.disabled_by
        # Setting up the twin takes over the legacy entry: async_adopt_legacy_entry
        result = await hass.config_entries.flow.async_init(
            DOMAIN,
            context={"source": SOURCE_IMPORT},
            data={CONF_LEGACY_ENTRY_ID: legacy.entry_id},
        )
        if result["type"] is not FlowResultType.CREATE_ENTRY:
            LOGGER.warning("Frame %s stays under %s: %s", legacy.title, LEGACY_DOMAIN, result.get("reason"))
            continue
        moved += 1
        if disabled_by:
            await hass.config_entries.async_set_disabled_by(result["result"].entry_id, disabled_by)
    await _async_remove_legacy_copy(hass)
    return moved


async def async_adopt_legacy_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Hands the legacy entry's device and entities to its twin; run before the twin's platforms load."""
    legacy_id = entry.data.get(CONF_LEGACY_ENTRY_ID)
    if legacy_id is None:
        return
    legacy = hass.config_entries.async_get_entry(legacy_id)
    if legacy is not None and legacy.domain == LEGACY_DOMAIN:
        # Entities change platform only while they are not loaded
        if not await hass.config_entries.async_unload(legacy.entry_id):
            raise HomeAssistantError(f"Could not unload {legacy.title} to move it from {LEGACY_DOMAIN}")
        # Entities first: a device that changes entry drops the entities its old entry left on it
        entities = er.async_get(hass)
        for entity in er.async_entries_for_config_entry(entities, legacy.entry_id):
            # Older Home Assistant (2026.3) takes a leftover state for a loaded entity
            hass.states.async_remove(entity.entity_id)
            entities.async_update_entity_platform(
                entity.entity_id, DOMAIN, new_config_entry_id=entry.entry_id
            )
        devices = dr.async_get(hass)
        for device in dr.async_entries_for_config_entry(devices, legacy.entry_id):
            identifiers = {(DOMAIN, key) for _, key in device.identifiers}
            try:
                devices.async_update_device(
                    device.id, new_config_entry_id=entry.entry_id, new_identifiers=identifiers
                )
            except TypeError:
                # Older Home Assistant (2026.6): a device belongs to both entries until one is removed
                devices.async_update_device(
                    device.id, add_config_entry_id=entry.entry_id, new_identifiers=identifiers
                )
        # Without its discovery keys the removal does not make the add-on's old offer come up again
        hass.config_entries.async_update_entry(legacy, discovery_keys=MappingProxyType({}))
        await hass.config_entries.async_remove(legacy.entry_id)
        LOGGER.info("Frame %s moved from %s to %s", entry.title, LEGACY_DOMAIN, DOMAIN)
    hass.config_entries.async_update_entry(
        entry, data={key: value for key, value in entry.data.items() if key != CONF_LEGACY_ENTRY_ID}
    )


async def async_legacy_domain_is_free(hass: HomeAssistant) -> bool:
    """Whether `immich_frame` is unused or this integration's old copy, not another integration."""
    try:
        integration = await async_get_integration(hass, LEGACY_DOMAIN)
    except IntegrationNotFound:
        return True
    return REPOSITORY in str(integration.documentation)


async def _async_remove_legacy_copy(hass: HomeAssistant) -> None:
    """Deletes the old folder, which HACS leaves in place when the domain changes."""
    if hass.config_entries.async_entries(LEGACY_DOMAIN):
        return
    folder = Path(hass.config.path("custom_components", LEGACY_DOMAIN))

    def remove() -> bool:
        try:
            manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
            if REPOSITORY not in str(manifest.get("documentation")):
                return False
            shutil.rmtree(folder)
        except (OSError, ValueError, AttributeError):
            return False
        return True

    if await hass.async_add_executor_job(remove):
        LOGGER.info("Removed %s, the integration's folder before it was renamed", folder)
