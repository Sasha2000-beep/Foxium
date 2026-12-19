import base64
import io
import re
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

image_path, source, backup = map(Path, sys.argv[1:])
theme = Path("chrome/app/theme")
original = Image.open(image_path).convert("RGBA")
# Frame the supplied mark for small Windows and browser icons.
margin = 0 if original.getextrema()[3][0] == 0 else round(original.width * .17)
icon = original.crop((margin, margin, original.width-margin, original.height-margin))

def install(relative, content):
    dest = source / relative
    saved = backup / relative
    if not saved.exists():
        saved.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(dest, saved)
    if dest.read_bytes() != content:
        dest.write_bytes(content)

def encode(image, fmt="PNG", **kwargs):
    buffer = io.BytesIO()
    image.save(buffer, fmt, **kwargs)
    return buffer.getvalue()

def scaled(size):
    return icon.resize((size, size), Image.Resampling.LANCZOS)

for size in (16, 24, 48, 64, 128, 256):
    install(theme / f"chromium/product_logo_{size}.png", encode(scaled(size)))
windows_icon = icon
if original.getextrema()[3][0] == 0:
    # Match the Chrome taskbar icon's visible diameter at the same DPI.
    left, top, right, bottom = icon.getchannel("A").point(
        lambda value: 255 if value >= 128 else 0
    ).getbbox()
    side = max(right - left, bottom - top)
    x = (left + right - side) // 2
    y = (top + bottom - side) // 2
    windows_icon = icon.crop((x, y, x + side, y + side))
install(theme / "chromium/win/chromium.ico", encode(
    windows_icon.resize((256, 256), Image.Resampling.LANCZOS), "ICO",
    sizes=[(n,n) for n in (16, 24, 32, 48, 64, 128, 256)]))
payload = base64.b64encode(encode(scaled(256))).decode("ascii")
install(theme / "chromium/product_logo.svg",
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><image width="256" height="256" href="data:image/png;base64,{payload}"/></svg>'.encode())
for scale in (1, 2):
    folder = theme / f"default_{scale * 100}_percent/chromium"
    for size in (16, 32):
        relative = folder / f"product_logo_{size}.png"
        with Image.open(source / relative) as old:
            install(relative, encode(scaled(old.width)))
    for suffix, color in (("", "#30343b"), ("_white", "#ffffff")):
        relative = folder / f"product_logo_name_22{suffix}.png"
        with Image.open(source / relative) as old:
            size = old.size
        image = Image.new("RGBA", size)
        height = size[1]
        image.paste(scaled(height), (0, 0))
        font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", round(height * .76))
        ImageDraw.Draw(image).text((height+4*scale, height/2), "Foxium",
                                  font=font, fill=color, anchor="lm")
        install(relative, encode(image))
branding = theme / "chromium/BRANDING"
data = (source / branding).read_bytes()
install(branding, re.sub(rb"(?m)^(PRODUCT_[A-Z_]+=)Chromium\b", rb"\1Foxium", data))
strings = Path("chrome/app/chromium_strings.grd")
data = (source / strings).read_bytes()
data = re.sub(rb'(<message name="IDS_(?:SHORT_)?PRODUCT_NAME"[^>]*>\s*)Chromium(\s*</message>)',
              rb'\1Foxium\2', data)
install(strings, data)
