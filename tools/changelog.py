#!/usr/bin/env python3
"""Erzeugt die Versionsgeschichte (camspire/web/changelog.json) aus der Git-Historie von main.

Jeder Squash-Commit auf main ist eine Änderung; gruppiert wird nach der Version in camspire/__init__.py.
Betreffs mit „[intern]“ und die unten aufgeführten Nummern erscheinen nicht. Aufruf (im Repo, volle Historie):

    python3 tools/changelog.py > camspire/web/changelog.json
"""
import json
import re
import subprocess
import sys

# Pull-Request-Nummern, die nicht in die Versionsgeschichte gehören
SKIP = {4, 67, 68, 69}
# Betreffs, die für die Versionsgeschichte anders formuliert werden
REWORD = {
    0: "Erster Stand",
    34: "Verlauf: rote Zeitmarke zum Ziehen, Ansicht scrollt am Rand mit",
    35: "Verlauf: gelbe Aktivitäts-Balken, Ereignis-Bänder, Vorschaubild beim Ziehen",
    70: "Update-Hinweise blenden interne Änderungen aus",
}


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def version_at(sha: str) -> str:
    try:
        src = git("show", f"{sha}:camspire/__init__.py")
    except subprocess.CalledProcessError:
        return "0.1.0"
    m = re.search(r'__version__\s*=\s*"([^"]+)"', src)
    return m.group(1) if m else "0.1.0"


def items(subject: str, pr: int) -> list[str]:
    s = REWORD.get(pr, subject)
    s = re.sub(r"\s*\(#\d+\)\s*$", "", s)
    s = re.sub(r"\s*\((?:Version )?\d+\.\d+\.\d+\)\s*$", "", s)      # „(1.28.2)“ am Ende
    s = re.sub(r",?\s*Version \d+\.\d+\.\d+\s*$", "", s)
    parts = [p.strip() for p in re.split(r";\s+", s) if p.strip()]
    return [p[0].upper() + p[1:] for p in parts]


def main() -> None:
    log = git("log", "--first-parent", "--reverse", "--format=%H%x1f%cI%x1f%s", "HEAD").strip().splitlines()
    versions: list[dict] = []
    for i, line in enumerate(log):
        sha, date, subject = line.split("\x1f")
        m = re.search(r"\(#(\d+)\)\s*$", subject)
        pr = int(m.group(1)) if m else (0 if i == 0 else -1)
        ver = version_at(sha)
        if not versions or versions[-1]["version"] != ver:
            versions.append({"version": ver, "date": date, "sha": sha[:7], "changes": []})
        v = versions[-1]
        if pr in SKIP or subject.lower().startswith("[intern]"):
            continue
        v["date"], v["sha"] = date, sha[:7]                       # Stand der Version = letzter gezeigter Commit
        v["changes"].extend(items(subject, pr))
    out = [v for v in reversed(versions) if v["changes"]]
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
