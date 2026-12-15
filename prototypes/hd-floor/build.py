"""Build the HD test floor page.

usage: python -I prototypes/hd-floor/build.py
  writes out/index.html (a full document, for the local preview server) and out/artifact.html (for publishing;
  the artifact platform adds the document skeleton). Models live in out/models/ and are published alongside.
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "..", "src", "js")
IMPORTS = '''<script type="importmap">
{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.165.0/examples/jsm/"}}
</script>'''


def main():
    shell = open(os.path.join(HERE, "shell.html"), encoding="utf-8").read().rstrip()
    mods = "\n".join(open(os.path.join(SRC, f), encoding="utf-8").read().rstrip() for f in ["layout.js", "campus.js", "people.js"])
    hd = open(os.path.join(HERE, "hd.js"), encoding="utf-8").read().rstrip()
    # Kenney models (CC0) inlined as base64, so the page needs no binary files beside it
    import base64, json, re
    names = re.findall(r"'(\w+)'", re.search(r"const KIT_NAMES = \[(.*?)\];", hd, re.S).group(1))
    mdir = os.path.join(HERE, "out", "models")
    kit = {n: base64.b64encode(open(os.path.join(mdir, n + ".glb"), "rb").read()).decode() for n in names}
    # lab props made in Blender (blender/props.py), when they have been built
    bdir = os.path.join(HERE, "blender", "out")
    for n in ["oscilloscope", "powerSupply", "testChamber", "probeStation", "serverRack", "waferPod"]:
        f = os.path.join(bdir, n + ".glb")
        if os.path.exists(f):
            kit[n] = base64.b64encode(open(f, "rb").read()).decode()
    mods += "\n// Kenney Furniture Kit models (CC0, www.kenney.nl), base64 GLB\nconst KIT_DATA = " + json.dumps(kit) + ";"
    for name, src in [("modules", mods), ("hd.js", hd)]:
        if "</script" in src.lower():
            raise SystemExit(f"{name} contains </script")
    page = f"{shell}\n\n{IMPORTS}\n<script>\n\"use strict\";\n{mods}\n</script>\n<script type=\"module\">\n{hd}\n</script>\n"
    out = os.path.join(HERE, "out")
    os.makedirs(out, exist_ok=True)
    open(os.path.join(out, "artifact.html"), "w", encoding="utf-8", newline="\n").write(page)
    doc = '<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' + page + "</html>\n"
    open(os.path.join(out, "index.html"), "w", encoding="utf-8", newline="\n").write(doc)
    print(f"wrote out/index.html and out/artifact.html ({len(page)//1024} KB)")


main()
