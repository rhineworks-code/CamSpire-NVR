"""Kamerasuche im Netzwerk – gründlicher als reines WS-Discovery per Multicast.

Drei Wege gleichzeitig, damit es auch im Docker-Bridge-Netz (Docker Desktop unter Windows) klappt:
  1. WS-Discovery per Multicast (239.255.255.250:3702) – nur mit Host-Netzwerk
  2. WS-Discovery per Unicast an jede Adresse im Netz (UDP 3702) – geht auch durch das Docker-NAT
  3. TCP-Scan der üblichen ONVIF-Ports und Prüfung mit einer echten ONVIF-Anfrage (GetSystemDateAndTime)
Zusätzlich werden Geräte mit offenem RTSP-Port gemeldet (Kamera ohne/mit abgeschaltetem ONVIF).
"""
from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import re
import socket
import time
import uuid
from urllib.parse import unquote, urlparse

import httpx

log = logging.getLogger("camspire.discovery")

# Ports, auf denen Kameras ONVIF anbieten (Hersteller in Klammern)
ONVIF_PORTS = [
    80,     # Standard (Hikvision, Dahua, Axis, Uniview, Amcrest, Imou, Annke …)
    8000,   # Reolink, Annke, Wansview
    8080,   # viele günstige Kameras, CamHi, Instar
    8899,   # Hi35xx-/XMeye-Kameras, Jooan, Sannce
    2020,   # TP-Link Tapo / VIGI
    5000,   # Ezviz, diverse
    8081, 81, 82, 85, 88, 888,   # Foscam (88/888), diverse
    8001, 8088, 8999, 10080, 9000, 6688, 7080, 1018, 18080,
    443, 8443,  # ONVIF über HTTPS
]
RTSP_PORTS = [554, 8554, 10554, 5543]
WSD_PORT = 3702
WSD_ADDR = "239.255.255.250"
MAX_HOSTS = 1024          # höchstens /22 pro Suche

_PROBE = ('<?xml version="1.0" encoding="UTF-8"?>'
          '<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" '
          'xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" '
          'xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" '
          'xmlns:dn="http://www.onvif.org/ver10/network/wsdl">'
          '<e:Header><w:MessageID>uuid:{id}</w:MessageID>'
          '<w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>'
          '<w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>'
          '</e:Header><e:Body><d:Probe>{types}</d:Probe></e:Body></e:Envelope>')
_SOAP = ('<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" '
         'xmlns:tds="http://www.onvif.org/ver10/device/wsdl"><s:Body>{body}</s:Body></s:Envelope>')


def _probes() -> list[bytes]:
    return [_PROBE.format(id=uuid.uuid4(), types=t).encode() for t in
            ("<d:Types>dn:NetworkVideoTransmitter</d:Types>", "")]   # manche Kameras antworten nur ohne Typ


# ---------------------------------------------------------------------------- Netze
def _routes() -> list[tuple[str, ipaddress.IPv4Network]]:
    """Direkt angebundene Netze aus /proc/net/route (Schnittstelle, Netz)."""
    out = []
    try:
        with open("/proc/net/route") as f:
            next(f)
            for line in f:
                p = line.split()
                if len(p) < 8 or p[2] != "00000000":          # nur ohne Gateway = direkt angebunden
                    continue
                dest = socket.inet_ntoa(bytes.fromhex(p[1])[::-1])
                mask = socket.inet_ntoa(bytes.fromhex(p[7])[::-1])
                net = ipaddress.IPv4Network(f"{dest}/{mask}", strict=False)
                if net.prefixlen >= 16 and not net.is_loopback:
                    out.append((p[0], net))
    except (OSError, ValueError, StopIteration):
        pass
    return out


def _is_container_net(iface: str, net: ipaddress.IPv4Network) -> bool:
    if iface.startswith(("docker", "br-", "veth", "virbr", "cni", "flannel", "cali", "tun", "wg", "tailscale", "zt")):
        return True
    in_docker = os.path.exists("/.dockerenv")
    docker_like = net.subnet_of(ipaddress.IPv4Network("172.16.0.0/12")) or \
        net.subnet_of(ipaddress.IPv4Network("192.168.65.0/24"))     # Docker Desktop intern
    return in_docker and docker_like


def _to24(ip: str) -> ipaddress.IPv4Network | None:
    try:
        a = ipaddress.IPv4Address(ip)
    except ValueError:
        return None
    if not a.is_private or a.is_loopback:
        return None
    return ipaddress.IPv4Network(f"{a}/24", strict=False)


def _cams(cfg):
    c = cfg.cameras
    return list(c.values()) if isinstance(c, dict) else list(c)


def _host_of(url: str) -> str:
    try:
        return urlparse(url).hostname or ""
    except ValueError:
        return ""


def guess_networks(cfg) -> list[str]:
    """Netze, die durchsucht werden sollten – auch wenn CamSpire im Docker-Bridge-Netz läuft."""
    nets: list[ipaddress.IPv4Network] = []

    def add(n):
        if n is None:
            return
        if n.num_addresses > MAX_HOSTS:   # große Netze auf /24 um die eigene Adresse begrenzen
            return
        if not any(n == x or n.subnet_of(x) for x in nets):
            nets.append(n)

    for iface, net in _routes():
        if not _is_container_net(iface, net):
            add(net if net.num_addresses <= MAX_HOSTS else None)
    # Hinweise aus der Konfiguration: WebRTC-Adresse (setzt der Windows-Installer) und vorhandene Kameras
    for c in getattr(cfg.webrtc, "candidates", []) or []:
        add(_to24(str(c).split(":")[0].strip().strip('"')))
    for cam in _cams(cfg):
        for u in (cam.main, cam.sub or ""):
            add(_to24(_host_of(u)))
    env = os.environ.get("CAMSPIRE_LAN", "")
    for part in re.split(r"[,\s]+", env):
        if part:
            try:
                add(ipaddress.IPv4Network(part, strict=False))
            except ValueError:
                pass
    return [str(n) for n in nets]


def parse_networks(text: str) -> list[ipaddress.IPv4Network]:
    """'192.168.1.0/24, 10.0.5.0/24' oder einzelne Adressen / Bereiche '192.168.1.20-60'."""
    out = []
    for part in re.split(r"[,;\s]+", text or ""):
        if not part:
            continue
        m = re.fullmatch(r"(\d+\.\d+\.\d+\.)(\d+)-(\d+)", part)
        if m:
            a, b = sorted((int(m[2]), int(m[3])))
            out.extend(ipaddress.IPv4Network(f"{m[1]}{i}/32") for i in range(a, min(b, 255) + 1))
            continue
        if "/" not in part and re.fullmatch(r"\d+\.\d+\.\d+\.\d+", part):
            part += "/32"
        try:
            n = ipaddress.IPv4Network(part, strict=False)
        except ValueError:
            raise ValueError(f"Ungültiges Netz: {part}")
        if n.num_addresses > MAX_HOSTS:
            raise ValueError(f"{part} ist zu groß – höchstens /22 (1024 Adressen)")
        out.append(n)
    return out


def _hosts(nets: list[ipaddress.IPv4Network]) -> list[str]:
    seen, out = set(), []
    for n in nets:
        for h in (n.hosts() if n.num_addresses > 2 else [n.network_address]):
            s = str(h)
            if s not in seen:
                seen.add(s)
                out.append(s)
    return out[: MAX_HOSTS * 4]


# ---------------------------------------------------------------------------- WS-Discovery
def _wsd(hosts: list[str], wait: float = 3.0) -> dict[str, dict]:
    """Multicast- und Unicast-Probe; Antwort je IP: {xaddrs, scopes}."""
    found: dict[str, dict] = {}
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        sock.bind(("", 0))
        sock.setblocking(False)
    except OSError as e:
        log.debug("WS-Discovery nicht möglich: %s", e)
        return found
    probes = _probes()
    targets = [WSD_ADDR] + hosts

    def recv_all():
        while True:
            try:
                data, (ip, _) = sock.recvfrom(65535)
            except (BlockingIOError, OSError):
                return
            txt = data.decode("utf-8", "replace")
            if "ProbeMatch" not in txt:
                continue
            xa = " ".join(re.findall(r"<[^>]*XAddrs[^>]*>([^<]+)<", txt)).split()
            sc = " ".join(re.findall(r"<[^>]*Scopes[^>]*>([^<]+)<", txt)).split()
            d = found.setdefault(ip, {"xaddrs": [], "scopes": []})
            d["xaddrs"] += [x for x in xa if x not in d["xaddrs"]]
            d["scopes"] += [s for s in sc if s not in d["scopes"]]

    try:
        for rnd in range(2):                     # zweimal senden – UDP geht gern mal verloren
            for t in targets:
                for p in probes:
                    try:
                        sock.sendto(p, (t, WSD_PORT))
                    except OSError:
                        pass
                recv_all()
            time.sleep(0.3)
        end = time.monotonic() + wait
        while time.monotonic() < end:
            recv_all()
            time.sleep(0.05)
    finally:
        sock.close()
    return found


def _scope(scopes: list[str], key: str) -> str:
    for s in scopes:
        m = re.search(rf"onvif://www\.onvif\.org/{key}/(.+)$", s)
        if m:
            return unquote(m.group(1)).replace("_", " ").strip()
    return ""


# ---------------------------------------------------------------------------- Port-Scan
async def _open(ip: str, port: int, sem: asyncio.Semaphore, timeout: float) -> bool:
    async with sem:
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection(ip, port), timeout)
        except (OSError, asyncio.TimeoutError):
            return False
        w.close()
        try:
            await w.wait_closed()
        except OSError:
            pass
        return True


async def _onvif_check(client: httpx.AsyncClient, ip: str, port: int, path: str = "/onvif/device_service") -> dict | None:
    """Echte ONVIF-Antwort? Liefert Hersteller/Modell, falls die Kamera das ohne Anmeldung verrät."""
    scheme = "https" if port in (443, 8443) else "http"
    url = f"{scheme}://{ip}:{port}{path}"
    hdr = {"Content-Type": "application/soap+xml; charset=utf-8"}
    try:
        r = await client.post(url, content=_SOAP.format(body="<tds:GetSystemDateAndTime/>").encode(), headers=hdr)
    except httpx.HTTPError:
        return None
    t = r.text
    if "Envelope" not in t or not re.search(r"GetSystemDateAndTimeResponse|Fault|SystemDateAndTime", t):
        # manche Kameras verlangen schon hier eine Anmeldung, antworten aber per HTTP 401 auf dem ONVIF-Pfad
        if r.status_code == 401 and "onvif" in path:
            return {"port": port, "path": path, "auth": True}
        return None
    info = {"port": port, "path": path}
    try:
        r2 = await client.post(url, content=_SOAP.format(body="<tds:GetDeviceInformation/>").encode(), headers=hdr)
        mf = re.search(r"<[^>]*Manufacturer>([^<]*)<", r2.text)
        md = re.search(r"<[^>]*Model>([^<]*)<", r2.text)
        if mf or md:
            info["info"] = " ".join(x.group(1).strip() for x in (mf, md) if x and x.group(1).strip())
    except httpx.HTTPError:
        pass
    return info


async def scan(nets: list[ipaddress.IPv4Network], known_hosts: set[str], exclude: set[str] = frozenset(),
               timeout: float = 0.8) -> dict:
    t0 = time.monotonic()
    hosts = [h for h in _hosts(nets) if h not in exclude]   # nicht den eigenen Rechner (RTSP-Restream)
    loop = asyncio.get_running_loop()
    wsd_task = loop.run_in_executor(None, _wsd, hosts)

    sem = asyncio.Semaphore(600)
    ports = ONVIF_PORTS + RTSP_PORTS
    pairs = [(ip, p) for ip in hosts for p in ports]
    res = await asyncio.gather(*(_open(ip, p, sem, timeout) for ip, p in pairs))
    open_ports: dict[str, list[int]] = {}
    for (ip, p), ok in zip(pairs, res):
        if ok:
            open_ports.setdefault(ip, []).append(p)

    wsd = await wsd_task

    # ONVIF-Prüfung: offene HTTP-Ports + Adressen aus WS-Discovery
    checks: list[tuple[str, int, str]] = []
    for ip, d in wsd.items():
        for xa in d["xaddrs"]:
            u = urlparse(xa)
            if u.port or u.scheme:
                checks.append((ip, u.port or (443 if u.scheme == "https" else 80), u.path or "/onvif/device_service"))
    for ip, ps in open_ports.items():
        for p in ps:
            if p not in RTSP_PORTS:
                checks.append((ip, p, "/onvif/device_service"))
    checks = list(dict.fromkeys(checks))
    async with httpx.AsyncClient(timeout=3, verify=False) as client:
        sem2 = asyncio.Semaphore(40)

        async def chk(c):
            async with sem2:
                return c, await _onvif_check(client, *c)
        results = await asyncio.gather(*(chk(c) for c in checks))

    devices: dict[str, dict] = {}
    for (ip, port, path), info in results:
        if not info:
            continue
        d = devices.get(ip)
        # pro Kamera nur einen Eintrag: bevorzugt Port aus WS-Discovery, sonst ohne Anmeldepflicht, sonst kleinster
        if d and not (info.get("info") and not d.get("info")):
            continue
        devices[ip] = {**(d or {}), **info}
    for ip, d in wsd.items():                 # Discovery-Antwort, aber kein Port prüfbar -> trotzdem melden
        if ip not in devices and d["xaddrs"]:
            u = urlparse(d["xaddrs"][0])
            devices[ip] = {"port": u.port or 80, "path": u.path or "/onvif/device_service"}

    out = []
    for ip, d in sorted(devices.items(), key=lambda kv: tuple(int(x) for x in kv[0].split("."))):
        sc = wsd.get(ip, {}).get("scopes", [])
        name = _scope(sc, "name")
        hw = _scope(sc, "hardware")
        info = " · ".join(x for x in (name, d.get("info") or hw) if x) or "ONVIF-Kamera"
        path = d.get("path") or "/onvif/device_service"
        url = f"onvif://user:pass@{ip}:{d['port']}" + ("" if path == "/onvif/device_service" else path)
        out.append({"ip": ip, "port": d["port"], "name": f"{ip}:{d['port']}", "info": info, "url": url,
                    "via": ("WS-Discovery + Port" if ip in wsd and ip in open_ports else "WS-Discovery" if ip in wsd else "Port-Scan"),
                    "auth": bool(d.get("auth")), "known": ip in known_hosts,
                    "ports": sorted(open_ports.get(ip, []))})
    onvif_ips = {d["ip"] for d in out}
    rtsp = [{"ip": ip, "port": next(p for p in RTSP_PORTS if p in ps), "known": ip in known_hosts}
            for ip, ps in sorted(open_ports.items(), key=lambda kv: tuple(int(x) for x in kv[0].split(".")))
            if ip not in onvif_ips and any(p in RTSP_PORTS for p in ps)]
    return {"networks": [str(n) for n in nets], "hosts": len(hosts), "devices": out, "rtsp": rtsp,
            "ports": ONVIF_PORTS, "seconds": round(time.monotonic() - t0, 1)}


def own_hosts(cfg) -> set[str]:
    """Adressen von CamSpire selbst (sonst taucht der eigene RTSP-Restream als „Kamera“ auf)."""
    own = {str(c).split(":")[0].strip().strip('"') for c in (getattr(cfg.webrtc, "candidates", []) or [])}
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        own.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    return own


def known_hosts(cfg) -> set[str]:
    return {h for cam in _cams(cfg) for h in (_host_of(cam.main), _host_of(cam.sub or "")) if h}
