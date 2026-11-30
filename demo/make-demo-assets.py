"""Synthetic demo media for the offline preview (no real photographs)."""
import os, random, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
random.seed(7)
def font(sz):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]:
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()
def scene(name, w, h, top, bottom, accent, label):
    img = Image.new("RGB", (w, h)); d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h; d.line([(0, y), (w, y)], fill=tuple(int(top[i]*(1-t)+bottom[i]*t) for i in range(3)))
    glow = Image.new("RGB", (w, h), (0, 0, 0)); g = ImageDraw.Draw(glow)
    for _ in range(26):
        r = random.randint(int(h*.04), int(h*.16)); x = random.randint(0, w); y = random.randint(0, int(h*.6))
        c = tuple(min(255, int(accent[i]*random.uniform(.7, 1.1))) for i in range(3)); g.ellipse([x-r, y-r, x+r, y+r], fill=c)
    glow = glow.filter(ImageFilter.GaussianBlur(h*.03)); img = Image.blend(img, Image.composite(glow, img, glow.convert("L")), .55)
    d = ImageDraw.Draw(img); base = int(h*.72)
    x = 0
    while x < w:  # stylised skyline / hall
        bw = random.randint(int(w*.05), int(w*.12)); bh = random.randint(int(h*.12), int(h*.32))
        d.rectangle([x, base-bh, x+bw, h], fill=(12, 40, 28)); x += bw + random.randint(0, 8)
    for i in range(14):  # stylised people silhouettes
        px = int(w*(.08 + i*.064)); ph = random.randint(int(h*.16), int(h*.2)); hr = int(ph*.12)
        d.ellipse([px-hr, h-ph-hr*2, px+hr, h-ph], fill=(6, 22, 15)); d.rounded_rectangle([px-hr*1.6, h-ph, px+hr*1.6, h], radius=hr, fill=(6, 22, 15))
    d.rounded_rectangle([int(w*.04), int(h*.06), int(w*.04)+int(len(label)*h*.022)+40, int(h*.06)+int(h*.07)], radius=14, fill=(255, 255, 255))
    d.text((int(w*.04)+20, int(h*.072)), label, fill=(11, 93, 59), font=font(int(h*.036)))
    img.save(os.path.join(out, name), quality=82, optimize=True)
scene("delegation.jpg", 1600, 900, (33, 92, 140), (240, 196, 120), (255, 214, 140), "DEMO PHOTO · Delegation visit")
scene("ceremony.jpg", 1600, 900, (11, 93, 59), (209, 166, 70), (255, 240, 190), "DEMO PHOTO · Award ceremony")
scene("workshop.jpg", 1200, 1500, (60, 40, 110), (230, 120, 90), (255, 200, 160), "DEMO PHOTO · Workshop")
scene("campus.jpg", 1600, 900, (20, 70, 60), (120, 190, 160), (230, 255, 230), "DEMO PHOTO · Campus tour")
from reportlab.lib.pagesizes import landscape, A4
from reportlab.pdfgen import canvas
c = canvas.Canvas(os.path.join(out, "report.pdf"), pagesize=landscape(A4))
for n, (t, sub) in enumerate([("Quarterly accreditation report", "Demo document · page 1"), ("Key milestones", "Demo document · page 2")], 1):
    c.setFillColorRGB(.04, .36, .23); c.rect(0, 0, 842, 70, fill=1, stroke=0)
    c.setFillColorRGB(.82, .65, .27); c.rect(0, 70, 842, 6, fill=1, stroke=0)
    c.setFillColorRGB(.05, .1, .07); c.setFont("Helvetica-Bold", 38); c.drawString(60, 470, t)
    c.setFont("Helvetica", 20); c.setFillColorRGB(.35, .42, .38); c.drawString(60, 425, sub)
    for i, line in enumerate(["• 128 programmes reviewed", "• 41 institutions visited", "• 96% compliance with minimum standards"]):
        c.setFillColorRGB(.1, .15, .12); c.setFont("Helvetica", 24); c.drawString(80, 350 - i*48, line)
    c.showPage()
c.save()
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "gradients=size=960x540:speed=0.02:c0=0x0B5D3B:c1=0xD1A646:c2=0x05311F:rate=25",
  "-t", "6", "-vf", "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='DEMO VIDEO':fontcolor=white:fontsize=56:x=(w-tw)/2:y=(h-th)/2",
  "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "32", "-movflags", "+faststart", os.path.join(out, "highlights.mp4")], check=True)
print("ok")
