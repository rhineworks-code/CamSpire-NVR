"""Geräusch-Erkennung: PANNs Cnn14 (AudioSet, 527 Klassen) -> ONNX.

Läuft im Docker-Build (eigener Stage mit torch). Ergebnis in <out>/audio/:
  audio.onnx   Eingabe "waveform" float32 (1, Samples) mono; Ausgabe "scores" (1, 527) Werte 0..1
  audio.json   {"sample_rate": 16000, "labels": [...], "model": "..."}
Quelle: https://github.com/qiuqiangkong/audioset_tagging_cnn (Kong et al., PANNs), Gewichte von Zenodo.
"""
import csv
import importlib.util
import io
import json
import sys
import types
import urllib.request
from pathlib import Path

import torch

out = Path(sys.argv[1]) / "audio"
out.mkdir(parents=True, exist_ok=True)

# models.py aus panns_inference laden, OHNE das Paket zu importieren (dessen __init__ lädt beim Import Dateien nach)
spec = importlib.util.find_spec("panns_inference")
pkg_dir = Path(spec.submodule_search_locations[0])
pkg = types.ModuleType("panns_inference")
pkg.__path__ = [str(pkg_dir)]
sys.modules["panns_inference"] = pkg
sys.modules.setdefault("matplotlib", types.ModuleType("matplotlib"))
sys.modules.setdefault("matplotlib.pyplot", types.ModuleType("matplotlib.pyplot"))
for name in ("pytorch_utils", "models"):
    s = importlib.util.spec_from_file_location(f"panns_inference.{name}", pkg_dir / f"{name}.py")
    m = importlib.util.module_from_spec(s)
    sys.modules[f"panns_inference.{name}"] = m
    s.loader.exec_module(m)
Cnn14 = sys.modules["panns_inference.models"].Cnn14

ZENODO = "https://zenodo.org/records/3987831/files/{}?download=1"
VARIANTS = [  # (Datei, sample_rate, window, hop, mel_bins, fmin, fmax)
    ("Cnn14_16k_mAP%3D0.438.pth", 16000, 512, 160, 64, 50, 8000),
    ("Cnn14_mAP%3D0.431.pth", 32000, 1024, 320, 64, 50, 14000),
]


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "camspire-build"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


model = None
for fname, sr, win, hop, mels, fmin, fmax in VARIANTS:
    for url in (ZENODO.format(fname), ZENODO.format(fname).replace("/records/", "/record/")):
        try:
            print("lade", url, flush=True)
            data = fetch(url)
            ckpt = torch.load(io.BytesIO(data), map_location="cpu", weights_only=False)
            m = Cnn14(sample_rate=sr, window_size=win, hop_size=hop, mel_bins=mels, fmin=fmin, fmax=fmax, classes_num=527)
            m.load_state_dict(ckpt["model"])
            model, rate, used = m, sr, fname
            break
        except Exception as e:  # nächste Quelle/Variante probieren
            print("  fehlgeschlagen:", e, flush=True)
    if model is not None:
        break
if model is None:
    raise SystemExit("Kein PANNs-Modell geladen")
model.eval()


class Wrap(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, waveform):
        return self.m(waveform)["clipwise_output"]


dummy = torch.zeros(1, rate * 2)
wrapped = Wrap(model).eval()          # eval: sonst setzt der Export danach den Trainingsmodus (Dropout) zurück
torch.onnx.export(wrapped, dummy, str(out / "audio.onnx"), input_names=["waveform"], output_names=["scores"],
                  dynamic_axes={"waveform": {1: "samples"}}, opset_version=17, dynamo=False)

labels = None
for url in ("https://raw.githubusercontent.com/qiuqiangkong/audioset_tagging_cnn/master/metadata/class_labels_indices.csv",
            "http://storage.googleapis.com/us_audioset/youtube_corpus/v1/csv/class_labels_indices.csv"):
    try:
        rows = list(csv.reader(io.StringIO(fetch(url).decode())))
        labels = [r[2] for r in rows[1:]]
        if len(labels) == 527:
            break
    except Exception as e:
        print("Labels:", url, e, flush=True)
if not labels or len(labels) != 527:
    raise SystemExit("AudioSet-Labels nicht geladen")
(out / "audio.json").write_text(json.dumps({"sample_rate": rate, "labels": labels, "model": used.replace("%3D", "=")}))

# Gegenprobe mit ONNX Runtime
import numpy as np
import onnxruntime as ort
sess = ort.InferenceSession(str(out / "audio.onnx"), providers=["CPUExecutionProvider"])
t = np.arange(rate * 2) / rate
tone = (0.3 * np.sin(2 * np.pi * 1000 * t)).astype(np.float32)[None]
onnx_out = sess.run(None, {"waveform": tone})[0]
wrapped.eval()
with torch.no_grad():
    torch_out = wrapped(torch.from_numpy(tone)).numpy()
print("Abweichung ONNX/torch:", float(np.abs(onnx_out - torch_out).max()))
top = np.argsort(-onnx_out[0])[:3]
print("Test 1 kHz-Ton ->", [(labels[i], round(float(onnx_out[0][i]), 3)) for i in top])
print("fertig:", used, rate, "Hz")
