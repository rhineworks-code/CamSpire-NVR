"""Exportiert die Modelle für die Freitextsuche nach ONNX (läuft nur im Docker-Build).

Bild:  openai/clip-vit-base-patch32 (Bild-Encoder + Projektion, 512-d, normiert)
Text:  sentence-transformers/clip-ViT-B-32-multilingual-v1 (50+ Sprachen inkl. Deutsch,
       in denselben Bildraum trainiert), danach int8-quantisiert (läuft auf der CPU).
Prüft am Ende, dass ONNX und PyTorch dasselbe liefern und Deutsch/Englisch zusammenpassen.
"""
import sys

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from sentence_transformers import SentenceTransformer
from transformers import CLIPModel

out = sys.argv[1] if len(sys.argv) > 1 else "."
torch.set_grad_enabled(False)


def export(model, args, path, names, axes):
    kw = dict(input_names=names[0], output_names=names[1], dynamic_axes=axes, opset_version=17, do_constant_folding=True)
    try:
        torch.onnx.export(model, args, path, dynamo=False, **kw)
    except TypeError:
        torch.onnx.export(model, args, path, **kw)


class Vision(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, pixel_values):
        e = self.m.get_image_features(pixel_values=pixel_values)
        return e / e.norm(dim=-1, keepdim=True)


clip = CLIPModel.from_pretrained("openai/clip-vit-base-patch32").eval()
vis = Vision(clip).eval()
x = torch.randn(2, 3, 224, 224)
export(vis, (x,), f"{out}/clip_vision.onnx", (["pixel_values"], ["embeds"]),
       {"pixel_values": {0: "n"}, "embeds": {0: "n"}})
ref = vis(x).numpy()
got = ort.InferenceSession(f"{out}/clip_vision.onnx").run(None, {"pixel_values": x.numpy()})[0]
cv = float((ref * got).sum(1).min())
print("Bild-Encoder Übereinstimmung:", cv)
assert cv > 0.999, cv

st = SentenceTransformer("sentence-transformers/clip-ViT-B-32-multilingual-v1", device="cpu").eval()
print("Text-Modell:", [type(m).__name__ for m in st])


class Text(torch.nn.Module):
    def __init__(self, st):
        super().__init__()
        self.mods = torch.nn.ModuleList(list(st))

    def forward(self, input_ids, attention_mask):
        f = {"input_ids": input_ids, "attention_mask": attention_mask}
        for m in self.mods:
            f = m(f)
        e = f["sentence_embedding"]
        return e / e.norm(dim=-1, keepdim=True)


tok = st.tokenizer
txt = Text(st).eval()
enc = tok(["ein roter Transporter", "a person with a backpack"], padding=True, return_tensors="pt")
ids, mask = enc["input_ids"], enc["attention_mask"]
export(txt, (ids, mask), f"{out}/clip_text_fp32.onnx", (["input_ids", "attention_mask"], ["embeds"]),
       {"input_ids": {0: "n", 1: "t"}, "attention_mask": {0: "n", 1: "t"}, "embeds": {0: "n"}})
quantize_dynamic(f"{out}/clip_text_fp32.onnx", f"{out}/clip_text.onnx", weight_type=QuantType.QInt8)
ref = txt(ids, mask).numpy()
sess = ort.InferenceSession(f"{out}/clip_text.onnx")
got = sess.run(None, {"input_ids": ids.numpy(), "attention_mask": mask.numpy()})[0]
ct = float((ref * got).sum(1).min())
print("Text-Encoder Übereinstimmung (int8):", ct)
assert ct > 0.97, ct
tok.save_pretrained(f"{out}/clip_tok")

# Plausibilität: Deutsch und Englisch landen nah beieinander, Unsinn weiter weg
def emb(s):
    e = tok([s], return_tensors="np")
    return sess.run(None, {"input_ids": e["input_ids"].astype(np.int64), "attention_mask": e["attention_mask"].astype(np.int64)})[0][0]

de, en, other = emb("ein Hund auf der Wiese"), emb("a dog on the grass"), emb("ein rotes Auto in der Einfahrt")
print("de~en:", float(de @ en), " de~anderes:", float(de @ other))
assert de @ en > de @ other
