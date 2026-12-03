"""Startet den geschwärzten Stream für go2rtc (exec-Quelle).

Aufruf durch go2rtc: privacy_run.py <rtsp-quelle> <masken.json> <cuda|cpu> <ausgabe-url>
Ermittelt die echte Auflösung des Rohstreams, zeichnet die Privatsphäre-Masken passgenau als PNG und
ersetzt sich dann durch ffmpeg (Overlay + Neukodierung). Bewusst ohne Abhängigkeit vom camspire-Paket.
"""
import json
import os
import subprocess
import sys


def probe(src: str) -> tuple[int, int]:
    for _ in range(3):
        try:
            out = subprocess.run(["ffprobe", "-v", "error", "-rtsp_transport", "tcp", "-timeout", "8000000",
                                  "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", src],
                                 capture_output=True, text=True, timeout=20).stdout
            s = json.loads(out)["streams"][0]
            return int(s["width"]), int(s["height"])
        except Exception:
            pass
    return 1920, 1080


def main() -> None:
    src, spec, mode, output = sys.argv[1:5]
    import cv2
    import numpy as np
    polys = json.load(open(spec))
    w, h = probe(src)
    img = np.zeros((h, w, 4), np.uint8)
    for poly in polys:
        if len(poly) >= 3:
            cv2.fillPoly(img, [np.array([[x * w, y * h] for x, y in poly], np.int32)], (0, 0, 0, 255))
    png = spec[:-5] + f"-{w}x{h}.png"
    cv2.imwrite(png, img)
    cuda = mode == "cuda"
    enc = (["-c:v", "h264_nvenc", "-preset", "p4", "-tune", "ll", "-rc", "vbr", "-cq", "23", "-g", "25", "-bf", "0"] if cuda else
           ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-crf", "23", "-g", "25", "-bf", "0"])
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-rtsp_transport", "tcp"]
    if cuda:
        cmd += ["-hwaccel", "cuda"]
    cmd += ["-i", src, "-loop", "1", "-i", png,
            "-filter_complex", "[0:v][1:v]overlay=shortest=1,format=yuv420p[out]",
            "-map", "[out]", "-map", "0:a?", "-c:a", "copy", *enc, "-f", "rtsp", output]
    os.execvp("ffmpeg", cmd)


if __name__ == "__main__":
    main()
