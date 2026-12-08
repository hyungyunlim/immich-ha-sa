DOMAIN = "immich_frame_controller"
# The domain before 0.1.125. The ImmichFrame integration installs to the same folder name,
# so the integration moved out; legacy.py brings the frames set up under it along.
LEGACY_DOMAIN = "immich_frame"

CONF_CONTROLLER_URL = "controller_url"
CONF_API_TOKEN = "api_token"
CONF_PAIRING_CODE = "pairing_code"
CONF_DEVICE_ID = "device_id"

DEFAULT_DEVICE_ID = "lenovo"

DATA_CLIENT = "client"
DATA_COORDINATOR = "coordinator"
DATA_HTTP_REGISTERED = f"{DOMAIN}_http_registered"
DATA_AGENDA = f"{DOMAIN}_agenda"

SERVICE_SET_ALBUM = "set_album"
SERVICE_SET_PEOPLE = "set_people"
SERVICE_SET_PROFILE = "set_profile"
SERVICE_SAVE_PROFILE = "save_profile"
SERVICE_DELETE_PROFILE = "delete_profile"
SERVICE_REFRESH_ALBUMS = "refresh_albums"
SERVICE_REFRESH_PEOPLE = "refresh_people"
SERVICE_SET_RENDERER_OPTIONS = "set_renderer_options"
SERVICE_SHOW_NOTICE = "show_notice"
SERVICE_SET_NETWORK_MODE = "set_network_mode"
