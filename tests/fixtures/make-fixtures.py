"""Generate synthetic test media (no real photographs) into a target directory.
Usage: python3 -I tests/fixtures/make-fixtures.py <out_dir>
"""
import math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

out = sys.argv[1]
os.makedirs(out, exist_ok=True)

def font(size):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"]:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def photo(name, w, h, c1, c2, label):
    img = Image.new("RGB", (w, h), c1)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        d.line([(0, y), (w, y)], fill=tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3)))
    for i in range(7):
        r = int(min(w, h) * (0.08 + 0.05 * i))
        cx, cy = int(w * (0.2 + 0.1 * i)), int(h * (0.55 + 0.15 * math.sin(i)))
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 255, 255, 40), outline=(255, 255, 255))
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    d = ImageDraw.Draw(img)
    d.text((int(w * .06), int(h * .08)), label, fill=(255, 255, 255), font=font(int(h * .07)))
    img.save(os.path.join(out, name), quality=88)

photo("landscape.jpg", 2400, 1350, (11, 93, 59), (209, 166, 70), "Sample landscape photo 16:9")
photo("portrait.jpg", 1080, 1500, (8, 69, 44), (61, 179, 125), "Portrait 4:5")
photo("building.png", 1920, 1080, (5, 49, 31), (14, 122, 76), "Permanent slide image")
Image.new("RGB", (800, 600), (240, 240, 240)).save(os.path.join(out, "plain.webp"), "WEBP")

# PDF (2 pages)
from reportlab.lib.pagesizes import landscape, A4
from reportlab.pdfgen import canvas
c = canvas.Canvas(os.path.join(out, "report.pdf"), pagesize=landscape(A4))
for n in (1, 2):
    c.setFillColorRGB(0.04, 0.36, 0.23); c.rect(0, 0, 842, 80, fill=1, stroke=0)
    c.setFillColorRGB(0, 0, 0); c.setFont("Helvetica-Bold", 40); c.drawString(60, 480, f"Quarterly report — page {n}")
    c.setFont("Helvetica", 22); c.drawString(60, 420, "Readable document text rendered on the smart screen.")
    c.showPage()
c.save()

# Video (4 seconds, H.264)
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25", "-t", "4",
                "-pix_fmt", "yuv420p", "-c:v", "libx264", os.path.join(out, "clip.mp4")], check=True)
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", os.path.join(out, "clip.mp4"), "-c", "copy", os.path.join(out, "clip.mov")], check=True)

# Office documents via LibreOffice (DOCX from HTML, PPTX from an ODP built from HTML is awkward,
# so convert the PDF-like HTML to both writer and impress formats).
html = os.path.join(out, "memo.html")
open(html, "w").write("<h1>Board memo</h1><p>Converted from Word for the public screen.</p>")
subprocess.run(["soffice", "--headless", "--convert-to", "docx:MS Word 2007 XML", "--outdir", out, html], check=True, capture_output=True)
from pptx import Presentation
from pptx.util import Inches, Pt
prs = Presentation(); prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
for n, title in enumerate(["Strategic plan 2027", "Accreditation milestones"], 1):
    s = prs.slides.add_slide(prs.slide_layouts[1])
    s.shapes.title.text = title
    s.placeholders[1].text = f"Slide {n}: converted from PowerPoint for browser display."
prs.save(os.path.join(out, "deck.pptx"))
open(os.path.join(out, "fake.png"), "wb").write(b"this is not really a png")
print("fixtures ready in", out)
