"""
Makes src/lib/paper/fonts.ts: the app's own typeface, Archivo, as three plain fonts that can go inside a PDF.

A PDF cannot use the variable web fonts in src/app/fonts, so this fixes their weight and width, joins the parts they
are split into, and keeps the letters that names here are written with. Run it again only to change the typeface:

  npm pack @fontsource-variable/archivo && tar xzf fontsource-variable-archivo-*.tgz
  pip install fonttools brotli
  python scripts/fonts.py package/files
"""

import base64
import io
import sys
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

PARTS = ["archivo-latin-standard-normal", "archivo-latin-ext-standard-normal", "archivo-vietnamese-standard-normal"]
STYLES = {"TEXT": (400, 100), "STRONG": (640, 100), "NARROW": (650, 78)}
WANTED = [
    *range(0x20, 0x7F),
    *range(0xA0, 0x180),
    *range(0x1E00, 0x1EFA),
    *(0x300, 0x301, 0x302, 0x303, 0x304, 0x308, 0x30C, 0x323, 0x329),
    *map(ord, "–—‘’‚“”„•…‹›−×÷€₦£™"),
]


def fixed(path, weight, width, wanted):
    """One part of the family at one weight and width, with figures that are all equally wide."""
    font = instancer.instantiateVariableFont(TTFont(path), {"wght": weight, "wdth": width})
    if "GSUB" in font:
        gsub = font["GSUB"].table
        for record in gsub.FeatureList.FeatureRecord:
            if record.FeatureTag != "tnum":
                continue
            for index in record.Feature.LookupListIndex:
                for table in gsub.LookupList.Lookup[index].SubTable:
                    swap = getattr(table, "ExtSubTable", table).mapping
                    for cmap in font["cmap"].tables:
                        cmap.cmap = {code: swap.get(name, name) for code, name in cmap.cmap.items()}
    options = subset.Options(
        layout_features=[], hinting=False, notdef_outline=True, name_IDs=[1, 2, 4, 6], drop_tables=["GSUB", "GPOS", "GDEF", "STAT", "DSIG", "MVAR", "HVAR", "avar"]
    )
    cut = subset.Subsetter(options)
    cut.populate(unicodes=wanted)
    cut.subset(font)
    out = io.BytesIO()
    font.flavor = None
    font.save(out)
    out.seek(0)
    return out


def main(folder):
    lines = [
        "// Archivo, by Omnibus-Type, under the SIL Open Font License in src/app/fonts/OFL.txt.",
        "// Made by scripts/fonts.py. Do not change it by hand.",
    ]
    for style, (weight, width) in STYLES.items():
        left, parts = set(WANTED), []
        for part in PARTS:
            path = f"{folder}/{part}.woff2"
            mine = left & set(TTFont(path).getBestCmap())
            left -= mine
            parts.append(fixed(path, weight, width, mine))
        merged = Merger().merge(parts)
        out = io.BytesIO()
        merged.save(out)
        data = out.getvalue()
        widths = {merged["hmtx"][merged.getBestCmap()[ord(d)]][0] for d in "0123456789"}
        print(f"{style}: {len(data):,} bytes, {len(merged.getBestCmap())} letters, figures {widths}, missing {len(left)}")
        lines.append(f'export const {style} =\n  "{base64.b64encode(data).decode()}";')
    open("src/lib/paper/fonts.ts", "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")


main(sys.argv[1])
