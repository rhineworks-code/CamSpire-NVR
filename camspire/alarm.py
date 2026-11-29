"""Scharf/unscharf: entscheidet, ob Push-Meldungen mit „nur wenn scharf“ gerade gesendet werden.

Modi:  always   – immer scharf
       manual   – per Schalter (Web, App, Home Assistant über MQTT)
       schedule – scharf in den Zeitfenstern des Wochenplans
"""
from __future__ import annotations

import logging
import threading
import time

log = logging.getLogger("camspire.alarm")


def _in_window(now: time.struct_time, start: str, end: str, days: list[int]) -> bool:
    hm = time.strftime("%H:%M", now)
    wd = now.tm_wday
    if start == end:
        return wd in days
    if start < end:
        return wd in days and start <= hm < end
    # über Mitternacht: Beginn zählt zum Starttag, der Rest zum Folgetag
    return (wd in days and hm >= start) or (((wd - 1) % 7) in days and hm < end)


class Alarm:
    def __init__(self, ctx) -> None:
        self.ctx = ctx
        self._last: bool | None = None
        threading.Thread(target=self._watch, name="alarm", daemon=True).start()

    @property
    def cfg(self):
        return self.ctx.cfg.alarm

    def armed(self) -> bool:
        a = self.cfg
        if a.mode == "always":
            return True
        if a.mode == "manual":
            return a.armed
        now = time.localtime()
        return any(_in_window(now, s.start, s.end, s.days) for s in a.schedule)

    def state(self) -> dict:
        return {"armed": self.armed(), "mode": self.cfg.mode}

    def set(self, armed: bool) -> dict:
        """Manuell schalten – wechselt dazu in den Modus „manual“."""
        new = self.ctx.cfg.model_copy(deep=True)
        new.alarm.mode = "manual"
        new.alarm.armed = bool(armed)
        self.ctx.apply_config(new)
        log.info("Alarm %s", "scharf" if armed else "unscharf")
        self._changed()
        return self.state()

    def _changed(self) -> None:
        st = self.armed()
        if st == self._last:
            return
        self._last = st
        self.ctx.hub.publish({"type": "alarm", **self.state()})
        if self.ctx.mqtt:
            self.ctx.mqtt.armed_state(st)

    def _watch(self) -> None:
        """Wechsel durch den Wochenplan an Oberfläche und Home Assistant melden."""
        while True:
            try:
                self._changed()
            except Exception:
                log.exception("Alarm")
            time.sleep(20)
