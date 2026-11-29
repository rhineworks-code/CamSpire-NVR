"""Konstanten der CamSpire-Integration."""
DOMAIN = "camspire"
CONF_URL = "url"
CONF_TOKEN = "token"
CONF_VERIFY_SSL = "verify_ssl"
CONF_RTSP_HOST = "rtsp_host"
CONF_RTSP_PORT = "rtsp_port"
CONF_RTSP = "rtsp"
DEFAULT_RTSP_PORT = 8554
SCAN_INTERVAL = 15
EVENT_CAMSPIRE = "camspire_event"
SIGNAL_EVENT = "camspire_event_{}"        # .format(entry_id)
EVENT_TYPES = ["person", "vehicle", "animal", "package", "package_taken", "doorbell"]
PROXY_URL = "/api/camspire/{entry_id}/{path}"
CARD_URL = "/camspire_static/camspire-card.js"
