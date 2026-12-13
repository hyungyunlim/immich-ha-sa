"""Frames set up under `immich_frame` move to `immich_frame_controller` (0.1.125).

Runs 0.1.124's integration and the current one side by side in a real Home Assistant core, against
a controller started from this checkout. Not part of `npm test`; run it after `npm ci` with

    uv run --python 3.14 --with pytest-homeassistant-custom-component --with home-assistant-frontend \
        pytest test/ha -p no:cacheprovider -o asyncio_mode=auto

The harness version picks the Home Assistant version: `pytest-homeassistant-custom-component==0.13.320`
is 2026.3.4, the oldest that hacs.json allows. The registries this move relies on change between
Home Assistant releases, so run it on the oldest and the newest.
"""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import urllib.request

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import (
    device_registry as dr,
    entity_registry as er,
    issue_registry as ir,
)
from homeassistant.helpers.service import SERVICE_DESCRIPTION_CACHE
from homeassistant.helpers.service_info.hassio import HassioServiceInfo

OLD = "immich_frame"
NEW = "immich_frame_controller"

pytestmark = pytest.mark.usefixtures("enable_custom_integrations", "socket_enabled")


@pytest.fixture
def expected_lingering_timers() -> bool:
    return True  # the agenda's 15-minute refresh is never cancelled


@pytest.fixture
def expected_lingering_tasks() -> bool:
    return True


@pytest.fixture(name="URL")
def url_fixture(controller_url: str) -> str:
    return controller_url


async def setup_legacy(hass: HomeAssistant, url: str, *device_ids: str) -> list[MockConfigEntry]:
    entries = []
    for device_id in device_ids:
        entry = MockConfigEntry(
            domain=OLD,
            title=f"Immich Frame {device_id}",
            data={"controller_url": url, "device_id": device_id},
            unique_id=f"{url}:{device_id}",
        )
        entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(entry.entry_id)
        entries.append(entry)
    await hass.async_block_till_done()
    assert all(entry.state is ConfigEntryState.LOADED for entry in entries)
    return entries


def snapshot(hass: HomeAssistant, entries) -> dict:
    entities = er.async_get(hass)
    devices = dr.async_get(hass)
    return {
        "entities": {
            entity.id: (entity.entity_id, entity.unique_id, entity.name, entity.device_id, entity.disabled_by)
            for entry in entries
            for entity in er.async_entries_for_config_entry(entities, entry.entry_id)
        },
        "devices": {
            device.id: (device.area_id, device.name_by_user)
            for entry in entries
            for device in dr.async_entries_for_config_entry(devices, entry.entry_id)
        },
    }


async def test_frames_move_with_their_devices_and_entities(hass: HomeAssistant, URL: str) -> None:
    legacy = await setup_legacy(hass, URL, "kitchen", "toss-front")
    entities = er.async_get(hass)
    devices = dr.async_get(hass)

    # What a user customizes: an entity's ID and name, a device's name and area
    some = next(
        entity
        for entity in er.async_entries_for_config_entry(entities, legacy[0].entry_id)
        if entity.domain == "switch"
    )
    entities.async_update_entity(some.entity_id, new_entity_id="switch.my_own_id", name="My own name")
    device = dr.async_entries_for_config_entry(devices, legacy[0].entry_id)[0]
    devices.async_update_device(device.id, name_by_user="Kitchen wall", area_id="kitchen_area")
    await hass.async_block_till_done()

    before = snapshot(hass, legacy)
    assert len(before["entities"]) > 40 and len(before["devices"]) == 2
    assert hass.states.get("switch.my_own_id") is not None

    result = await hass.config_entries.flow.async_init(NEW, context={"source": "user"})
    assert result["type"] is FlowResultType.FORM and result["step_id"] == "migrate"
    assert result["description_placeholders"] == {
        "count": "2",
        "frames": "Immich Frame kitchen, Immich Frame toss-front",
    }
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.ABORT and result["reason"] == "migrated"
    assert result["description_placeholders"] == {"count": "2"}
    await hass.async_block_till_done()

    assert hass.config_entries.async_entries(OLD) == []
    moved = hass.config_entries.async_entries(NEW)
    assert [entry.title for entry in moved] == ["Immich Frame kitchen", "Immich Frame toss-front"]
    assert [entry.unique_id for entry in moved] == [f"{URL}:kitchen", f"{URL}:toss-front"]
    assert all(entry.state is ConfigEntryState.LOADED for entry in moved)
    assert all(dict(entry.data) == {"controller_url": URL, "device_id": entry.title.split()[-1]} for entry in moved)

    # The same registry entries, now this integration's
    after = snapshot(hass, moved)
    assert after == before
    for registry_id, (entity_id, *_rest) in before["entities"].items():
        entity = entities.async_get(entity_id)
        assert entity.id == registry_id and entity.platform == NEW
        if not entity.disabled:
            state = hass.states.get(entity_id)
            assert state is not None and not state.attributes.get("restored"), entity_id
    assert not [entity.entity_id for entity in entities.entities.values() if entity.entity_id.endswith("_2")]
    assert hass.states.get("switch.my_own_id").name == "My own name"
    for device_id in before["devices"]:
        device = devices.async_get(device_id)
        assert {domain for domain, _ in device.identifiers} == {NEW}
        owners = {device.config_entry_id} if hasattr(device, "config_entry_id") else device.config_entries
        assert owners <= {entry.entry_id for entry in moved}
    assert devices.async_get(device.id) is not None
    assert len(devices.devices) == 2

    # The panel is this integration's, and both action names work
    panel = hass.data[frontend.DATA_PANELS]["immich-frame"]
    assert panel.config["_panel_custom"]["name"] == "immich-frame-controller-panel"
    assert panel.config["_panel_custom"]["module_url"].startswith(f"/{NEW}_static/panel.js")
    assert hass.services.has_service(NEW, "show_notice")
    await hass.services.async_call(OLD, "show_notice", {"message": "moved"}, blocking=True)
    notices = json.loads(urllib.request.urlopen(f"{URL}/api/notices").read())["data"]
    assert "moved" in json.dumps(notices)
    issue = ir.async_get(hass).async_get_issue(NEW, "legacy_action_show_notice")
    assert issue.translation_placeholders == {"old": f"{OLD}.show_notice", "new": f"{NEW}.show_notice"}
    await hass.services.async_call(NEW, "show_notice", {"message": "new name"}, blocking=True)
    # The old names carry their own description: with the old folder gone, Home Assistant has no
    # `immich_frame` integration to ask for one, and logs an error for each start
    described = hass.data[SERVICE_DESCRIPTION_CACHE]
    assert all((OLD, name) in described for name in hass.services.async_services_for_domain(OLD))
    assert described[(OLD, "show_notice")]["description"] == f"Renamed to {NEW}.show_notice."

    # Nothing left to move: the next start is the ordinary form
    result = await hass.config_entries.flow.async_init(NEW, context={"source": "user"})
    assert result["step_id"] == "user"


async def test_addon_offer_moves_frames_first(hass: HomeAssistant, URL: str) -> None:
    await setup_legacy(hass, URL, "kitchen")
    offer = HassioServiceInfo(
        config={"url": URL, "api_token": "token"},
        name="Immich Frame Controller",
        slug="e2ffcf58_immich_frame_controller",
        uuid="1234",
    )
    result = await hass.config_entries.flow.async_init(NEW, context={"source": "hassio"}, data=offer)
    assert result["step_id"] == "migrate"
    # A manual start waits on the same step and goes away with it
    manual = await hass.config_entries.flow.async_init(NEW, context={"source": "user"})
    assert manual["step_id"] == "migrate"
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["reason"] == "migrated"
    await hass.async_block_till_done()
    assert hass.config_entries.flow.async_progress() == []
    assert [entry.domain for entry in hass.config_entries.async_entries()] == [NEW]
    # With a frame set up, the add-on's next offer has nothing to do
    result = await hass.config_entries.flow.async_init(NEW, context={"source": "hassio"}, data=offer)
    assert result["reason"] == "already_configured"


async def test_another_integrations_entries_stay(hass: HomeAssistant) -> None:
    """ImmichFrame uses the old domain too; its entries hold a host, not a controller URL."""
    other = MockConfigEntry(domain=OLD, title="frame.local", data={"host": "frame.local"})
    other.add_to_hass(hass)
    result = await hass.config_entries.flow.async_init(NEW, context={"source": "user"})
    assert result["step_id"] == "user"
    assert hass.config_entries.async_entries(OLD) == [other]


async def test_no_old_action_names_beside_another_integration(hass: HomeAssistant, URL: str) -> None:
    other = SimpleNamespace(documentation="https://github.com/mpross512/ha-immich-frame")
    with patch(f"custom_components.{NEW}.legacy.async_get_integration", return_value=other):
        entry = MockConfigEntry(domain=NEW, data={"controller_url": URL, "device_id": "kitchen"})
        entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert hass.services.has_service(NEW, "show_notice")
    assert not hass.services.has_service(OLD, "show_notice")


async def test_disabled_frame_stays_disabled(hass: HomeAssistant, URL: str) -> None:
    (legacy,) = await setup_legacy(hass, URL, "kitchen")
    await hass.config_entries.async_set_disabled_by(legacy.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    before = snapshot(hass, [legacy])

    result = await hass.config_entries.flow.async_init(NEW, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["reason"] == "migrated"
    await hass.async_block_till_done()

    (moved,) = hass.config_entries.async_entries(NEW)
    assert moved.disabled_by is ConfigEntryDisabler.USER and moved.state is ConfigEntryState.NOT_LOADED
    assert hass.config_entries.async_entries(OLD) == []
    assert snapshot(hass, [moved]) == before

    await hass.config_entries.async_set_disabled_by(moved.entry_id, None)
    await hass.async_block_till_done()
    assert moved.state is ConfigEntryState.LOADED
    assert hass.states.get("select.kitchen_frame_album").state != "unavailable"


@pytest.mark.parametrize(
    ("documentation", "removed"),
    [
        ("https://github.com/hyungyunlim/immich-ha-sa", True),
        ("https://github.com/mpross512/ha-immich-frame", False),
    ],
)
async def test_old_folder_goes_only_if_it_is_ours(
    hass: HomeAssistant, URL: str, tmp_path: Path, documentation: str, removed: bool
) -> None:
    await setup_legacy(hass, URL, "kitchen")
    folder = tmp_path / "custom_components" / OLD
    folder.mkdir(parents=True)
    (folder / "manifest.json").write_text(json.dumps({"domain": OLD, "documentation": documentation}))
    hass.config.config_dir = str(tmp_path)

    result = await hass.config_entries.flow.async_init(NEW, context={"source": "user"})
    await hass.config_entries.flow.async_configure(result["flow_id"], {})
    await hass.async_block_till_done()
    assert folder.exists() is not removed


async def test_agenda_settings_move(hass: HomeAssistant, URL: str, hass_storage: dict) -> None:
    frames = {"frames": {"kitchen": {"calendars": [], "days": 3, "widget": True, "rain": ""}}}
    hass_storage[f"{OLD}.agenda"] = {"version": 1, "minor_version": 1, "key": f"{OLD}.agenda", "data": frames}
    entry = MockConfigEntry(domain=NEW, data={"controller_url": URL, "device_id": "kitchen"})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert hass_storage[f"{NEW}.agenda"]["data"] == frames
    assert f"{OLD}.agenda" not in hass_storage
