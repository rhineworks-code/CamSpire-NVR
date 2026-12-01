import sys, json, numpy as np, torch, onnxruntime as ort
sys.argv = [sys.argv[0], "/tmp/out"]
exec(open("/tmp/export_audio.py").read().split("# Gegenprobe")[0])
sess = ort.InferenceSession(str(out / "audio.onnx"), providers=["CPUExecutionProvider"])
labels = json.load(open(out / "audio.json"))["labels"]
rng = np.random.default_rng(0)
t = np.arange(rate * 2) / rate
tests = {
  "sine1k": (0.3 * np.sin(2 * np.pi * 1000 * t)),
  "noise": rng.normal(0, 0.1, rate * 2),
  "beeps": (0.4 * np.sin(2 * np.pi * 3200 * t) * ((t * 2) % 1 < 0.5)),   # Rauchmelder-artig
  "sine1k_1s": (0.3 * np.sin(2 * np.pi * 1000 * t))[:rate],
}
model.eval()
for name, w in tests.items():
    x = w.astype(np.float32)[None]
    o = sess.run(None, {"waveform": x})[0][0]
    with torch.no_grad():
        p = model(torch.from_numpy(x))["clipwise_output"][0].numpy()
    top = lambda s: [(labels[i], round(float(s[i]), 3)) for i in np.argsort(-s)[:4]]
    print(name, "| onnx", top(o), "| torch", top(p), "| maxdiff", round(float(np.abs(o - p).max()), 4), "at", labels[int(np.argmax(np.abs(o - p)))])
