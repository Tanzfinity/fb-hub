"""Make the fictional "Oakmere wedding menu" PDF for the showcase demo.

A file cannot be stored from SQL, so after each demo rebuild the owner (or Claude, when asked)
signs in as the demo login, uploads this PDF on the Harper and Singh wedding's Menu card and
issues a new function sheet version (docs/PROGRESS.md section 4).

Usage: python3 scripts/demo/make-wedding-menu.py "Oakmere wedding menu.pdf"   (needs reportlab)
"""
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor

out = sys.argv[1]
c = canvas.Canvas(out, pagesize=A4)
c.setTitle("Oakmere wedding menu - Harper and Singh wedding")
c.setAuthor("Oakmere House Hotel & Brasserie (fictional demo)")
W, H = A4
navy, sage, grey = HexColor("#1f2a44"), HexColor("#5b7a62"), HexColor("#6b6b6b")
c.setStrokeColor(sage); c.setLineWidth(1.2); c.rect(36, 36, W - 72, H - 72)
y = H - 100
def centre(text, size, font="Times-Roman", colour=navy, gap=0):
    global y
    c.setFont(font, size); c.setFillColor(colour); c.drawCentredString(W / 2, y, text); y -= size + 6 + gap
centre("Oakmere House Hotel & Brasserie", 13, "Times-Italic", sage, gap=22)
centre("Wedding Breakfast", 30, "Times-Bold", gap=4)
centre("Harper and Singh wedding", 15)
centre("The Orangery  \u00b7  Friday 25/12/2026  \u00b7  Served from 15:00", 11, colour=grey, gap=14)
sections = [
    ("On arrival", ["Mulled English sparkling wine or spiced apple and ginger fizz",
                    "Canap\u00e9s: beetroot and goat's cheese tartlets, smoked salmon blinis, spiced cauliflower bites"]),
    ("Starter", ["Celeriac and roasted chestnut soup, sourdough and whipped butter",
                 "or Ham hock terrine, piccalilli, toasted brioche"]),
    ("Main course", ["Roast breast of Norfolk turkey, pigs in blankets, sage and onion stuffing,",
                     "goose fat roast potatoes, maple-glazed carrots and parsnips, Brussels sprouts, gravy",
                     "or Wild mushroom and chestnut Wellington, red wine jus (vegetarian)"]),
    ("Dessert", ["Christmas pudding, brandy custard",
                 "or Dark chocolate and clementine tart, cr\u00e8me fra\u00eeche"]),
    ("To finish", ["Wedding cake, served with coffee, tea and mince pies"]),
]
for title, lines in sections:
    centre(title.upper(), 11, "Helvetica-Bold", sage, gap=2)
    for line in lines:
        centre(line, 11.5)
    y -= 24
y = 120
c.setStrokeColor(sage); c.line(90, y + 22, W - 90, y + 22)
for line in ["Please tell your server about any allergy or dietary need before you order.",
             "Allergen information for every dish is kept in the kitchen's allergen records; please ask the team.",
             "A fictional menu made for the Taventra demo. Not a real event or venue."]:
    c.setFont("Helvetica", 8.5); c.setFillColor(grey); c.drawCentredString(W / 2, y, line); y -= 13
c.showPage(); c.save()
