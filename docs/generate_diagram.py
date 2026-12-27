"""
Generate crisp PNG and PDF architecture diagrams for CampusDrive
(ABES Cloud Hackathon 2026 | Problem 3).
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).parent
W, H = 2400, 1460

# Palette (matching CampusDrive SaaS blue/neutral theme)
BG = "#F8FAFC"
WHITE = "#FFFFFF"
SLATE_900 = "#0F172A"
SLATE_700 = "#334155"
SLATE_500 = "#64748B"
SLATE_300 = "#CBD5E1"
SLATE_200 = "#E2E8F0"
SLATE_100 = "#F1F5F9"
SLATE_50 = "#F8FAFC"
BLUE_700 = "#1D4ED8"
BLUE_600 = "#2563EB"
BLUE_100 = "#DBEAFE"
BLUE_50 = "#EFF6FF"
EMERALD_700 = "#047857"
EMERALD_600 = "#059669"
EMERALD_100 = "#D1FAE5"
EMERALD_50 = "#ECFDF5"
AMBER_700 = "#B45309"
AMBER_100 = "#FEF3C7"
AMBER_50 = "#FFFBEB"
SKY_700 = "#0369A1"
SKY_100 = "#E0F2FE"
SKY_50 = "#F0F9FF"
RED_700 = "#B91C1C"
RED_50 = "#FEF2F2"

FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"


def f(path: str, size: int):
    return ImageFont.truetype(path, size)


def rounded_box(draw: ImageDraw.ImageDraw, xy, r=22, fill=WHITE, outline=SLATE_200, width=3):
    draw.rounded_rectangle(xy, radius=r, fill=fill, outline=outline, width=width)


def pill(draw: ImageDraw.ImageDraw, x, y, text, bg, fg, font, pad_x=16, pad_y=7):
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.rounded_rectangle(
        (x, y, x + tw + pad_x * 2, y + th + pad_y * 2),
        radius=999,
        fill=bg,
    )
    draw.text((x + pad_x, y + pad_y - 1), text, fill=fg, font=font)
    return tw + pad_x * 2, th + pad_y * 2


def arrow(draw: ImageDraw.ImageDraw, x1, y1, x2, y2, color=SLATE_500, width=4, head=14):
    import math
    draw.line((x1, y1, x2, y2), fill=color, width=width)
    angle = math.atan2(y2 - y1, x2 - x1)
    left = (
        x2 - head * math.cos(angle - math.pi / 6),
        y2 - head * math.sin(angle - math.pi / 6),
    )
    right = (
        x2 - head * math.cos(angle + math.pi / 6),
        y2 - head * math.sin(angle + math.pi / 6),
    )
    draw.polygon([(x2, y2), left, right], fill=color)


def label_on_line(draw: ImageDraw.ImageDraw, cx, cy, text, bg=WHITE, fg=SLATE_700, border=SLATE_200, font=None):
    font = font or f(FONT_BOLD, 16)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad_x, pad_y = 11, 5
    box = (cx - tw // 2 - pad_x, cy - th // 2 - pad_y, cx + tw // 2 + pad_x, cy + th // 2 + pad_y)
    draw.rounded_rectangle(box, radius=8, fill=bg, outline=border, width=2)
    draw.text((cx - tw // 2, cy - th // 2 - 1), text, fill=fg, font=font)


def main():
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    # Top Header Band
    draw.rectangle((0, 0, W, 148), fill=SLATE_900)
    draw.text((76, 36), "CampusDrive — Technical Cloud Architecture", fill=WHITE, font=f(FONT_BOLD, 42))
    draw.text(
        (76, 94),
        "ABES Engineering College  |  Cloud Hackathon 2026 (25VA302)  |  Problem 3: Multi-Tenant SaaS File Vault",
        fill="#CBD5E1",
        font=f(FONT_REG, 22),
    )
    pill(draw, W - 405, 50, "ZERO-COST FREE TIER STACK", BLUE_600, WHITE, f(FONT_BOLD, 18), pad_x=22, pad_y=12)

    # Main 4-Column Pipeline Area (y: 190 .. 870)
    # Zone labels above columns
    f_sec = f(FONT_BOLD, 17)
    draw.text((76, 176), "1. CLIENTS", fill=SLATE_500, font=f_sec)
    draw.text((435, 176), "2. PRESENTATION LAYER", fill=BLUE_700, font=f_sec)
    draw.text((1000, 176), "3. STATELESS API LAYER", fill=SKY_700, font=f_sec)
    draw.text((1660, 176), "4. CLOUD DATA & STORAGE LAYER (SUPABASE FREE)", fill=EMERALD_700, font=f_sec)

    # --- Column 1: Users ---
    # Club Owner / Member
    rounded_box(draw, (64, 232, 338, 492), r=20, fill=WHITE, outline=SLATE_300, width=3)
    pill(draw, 88, 256, "TENANT USERS", SLATE_100, SLATE_700, f(FONT_BOLD, 15))
    draw.text((88, 304), "Club Owner", fill=SLATE_900, font=f(FONT_BOLD, 24))
    draw.text((88, 334), "& Club Members", fill=SLATE_900, font=f(FONT_BOLD, 24))
    draw.text((88, 378), "• Signup / Invite join", fill=SLATE_500, font=f(FONT_REG, 17))
    draw.text((88, 408), "• Upload / Download", fill=SLATE_500, font=f(FONT_REG, 17))
    draw.text((88, 438), "• Versions & Share", fill=SLATE_500, font=f(FONT_REG, 17))

    # External Share Recipient
    rounded_box(draw, (64, 558, 338, 766), r=20, fill=AMBER_50, outline="#FCD34D", width=3)
    pill(draw, 88, 582, "PUBLIC RECIPIENT", AMBER_100, AMBER_700, f(FONT_BOLD, 15))
    draw.text((88, 630), "Anyone with Link", fill=SLATE_900, font=f(FONT_BOLD, 22))
    draw.text((88, 672), "• No login required", fill=SLATE_700, font=f(FONT_REG, 17))
    draw.text((88, 702), "• 10-minute expiry", fill=SLATE_700, font=f(FONT_REG, 17))
    draw.text((88, 732), "• HTTP 410 after", fill=RED_700, font=f(FONT_BOLD, 16))

    # --- Column 2: React Frontend (Vercel) ---
    rounded_box(draw, (424, 212, 876, 800), r=24, fill=WHITE, outline=BLUE_600, width=4)
    draw.rounded_rectangle((424, 212, 876, 294), radius=24, fill=BLUE_600)
    draw.rectangle((424, 260, 876, 294), fill=BLUE_600)
    draw.text((452, 233), "React + Vite + TypeScript", fill=WHITE, font=f(FONT_BOLD, 26))
    pill(draw, 452, 316, "VERCEL HOBBY  ·  PaaS (Edge CDN)", BLUE_50, BLUE_700, f(FONT_BOLD, 16))

    ui_items = [
      ("File Vault Dashboard", "Search, sort, filter, drag-and-drop upload"),
      ("Storage Quota Meter", "Live 15 MB used / remaining + dedup savings"),
      ("Version History Modal", "View, download & restore latest 3 versions"),
      ("Share Links Manager", "Live countdown timer, copy & revoke"),
      ("Activity Log Timeline", "Upload, download, share, restore, delete"),
      ("Team & Invite Codes", "Owner manages members & invite codes"),
      ("Bonus: Preview & Charts", "PDF/Image signed preview + Recharts graph"),
    ]
    yy = 372
    for title, desc in ui_items:
        draw.rounded_rectangle((452, yy, 848, yy + 50), radius=10, fill=SLATE_50 if (yy // 50) % 2 == 0 else "#F8FAFC", outline=SLATE_200, width=2)
        draw.text((468, yy + 6), title, fill=SLATE_900, font=f(FONT_BOLD, 16))
        draw.text((468, yy + 27), desc, fill=SLATE_500, font=f(FONT_REG, 13))
        yy += 56

    draw.text((452, 768), "Public anon key only · No service-role secrets", fill=EMERALD_700, font=f(FONT_BOLD, 14))

    # --- Column 3: Express API (Render Free) ---
    rounded_box(draw, (988, 212, 1528, 800), r=24, fill=WHITE, outline=SKY_700, width=4)
    draw.rounded_rectangle((988, 212, 1528, 294), radius=24, fill=SKY_700)
    draw.rectangle((988, 260, 1528, 294), fill=SKY_700)
    draw.text((1016, 233), "Node.js + Express + TS API", fill=WHITE, font=f(FONT_BOLD, 26))
    pill(draw, 1016, 316, "RENDER FREE  ·  PaaS (Stateless Container)", SKY_50, SKY_700, f(FONT_BOLD, 16))

    api_blocks = [
      ("Auth & Tenant Guard Middleware", "Verifies Supabase JWT · resolves tenant_id & role\nfrom PostgreSQL (never trusts client IDs)", BLUE_50, BLUE_700),
      ("Upload Pipeline (memoryStorage only)", "NEVER writes to disk! Magic-byte check →\nSHA-256 hash → per-tenant dedup → 15 MB quota", SKY_50, SKY_700),
      ("Versioning & Cleanup Engine", "Auto-increments version · keeps latest 3 ·\nprunes older rows & orphaned storage blobs", AMBER_50, AMBER_700),
      ("Share Link & Public Route (/s/:token)", "256-bit token · 10-min expiry · returns HTTP 410\non expiry or revocation · logs downloads", EMERALD_50, EMERALD_700),
      ("Mandatory Health & REST Endpoints", "GET /health  ·  /api/files  ·  /api/files/:id/share\nGET /api/tenants/:id/usage  ·  /api/auth/*", SLATE_100, SLATE_700),
    ]
    yy = 372
    for title, desc, fill_c, title_c in api_blocks:
        draw.rounded_rectangle((1016, yy, 1500, yy + 72), radius=12, fill=fill_c, outline=SLATE_200, width=2)
        draw.text((1034, yy + 8), title, fill=title_c, font=f(FONT_BOLD, 16))
        draw.multiline_text((1034, yy + 31), desc, fill=SLATE_700, font=f(FONT_REG, 14), spacing=4)
        yy += 82

    # --- Column 4: Supabase Services ---
    # Container outline
    rounded_box(draw, (1644, 212, 2336, 800), r=24, fill="#F0FDF4", outline=EMERALD_600, width=4)
    draw.text((1672, 232), "Supabase Free Platform", fill=EMERALD_700, font=f(FONT_BOLD, 25))
    pill(draw, 2045, 228, "DBaaS / BaaS (SaaS)", EMERALD_100, EMERALD_700, f(FONT_BOLD, 16))

    # Box 4A: Supabase Auth
    rounded_box(draw, (1672, 286, 2308, 408), r=16, fill=WHITE, outline="#86EFAC", width=3)
    pill(draw, 1694, 304, "SUPABASE AUTH", BLUE_50, BLUE_700, f(FONT_BOLD, 14))
    draw.text((1694, 344), "User Identity & Signed JWT Tokens", fill=SLATE_900, font=f(FONT_BOLD, 19))
    draw.text((1694, 374), "Email/Password · Triggers profiles table creation", fill=SLATE_500, font=f(FONT_REG, 15))

    # Box 4B: PostgreSQL + RLS
    rounded_box(draw, (1672, 428, 2308, 608), r=16, fill=WHITE, outline="#86EFAC", width=3)
    pill(draw, 1694, 446, "POSTGRESQL 15  ·  ROW LEVEL SECURITY (RLS)", EMERALD_50, EMERALD_700, f(FONT_BOLD, 14))
    draw.text((1694, 486), "Metadata, Quotas, Logs & Tenant Tables", fill=SLATE_900, font=f(FONT_BOLD, 19))
    draw.text((1694, 518), "profiles · tenants · tenant_members · invite_codes", fill=SLATE_700, font=f(FONT_MONO, 14))
    draw.text((1694, 544), "files · file_versions · share_links · activity_logs", fill=SLATE_700, font=f(FONT_MONO, 14))
    draw.text((1694, 570), "usage_snapshots  |  RLS via is_tenant_member()", fill=EMERALD_700, font=f(FONT_BOLD, 14))

    # Box 4C: Supabase Storage
    rounded_box(draw, (1672, 628, 2308, 774), r=16, fill=WHITE, outline="#86EFAC", width=3)
    pill(draw, 1694, 646, "OBJECT STORAGE  ·  PRIVATE BUCKET", SKY_50, SKY_700, f(FONT_BOLD, 14))
    draw.text((1694, 686), "Bucket: campusdrive-vault (public = false)", fill=SLATE_900, font=f(FONT_BOLD, 19))
    draw.text((1694, 718), "Path: {tenant_id}/blobs/{sha256_hash}.{ext}", fill=SKY_700, font=f(FONT_MONO, 15))
    draw.text((1694, 744), "Short-lived 60s signed URLs for browser preview", fill=SLATE_500, font=f(FONT_REG, 15))

    # --- Arrows connecting columns ---
    # Users -> Frontend
    arrow(draw, 338, 360, 420, 360, BLUE_600, width=5)
    label_on_line(draw, 380, 326, "HTTPS", BLUE_50, BLUE_700, "#93C5FD", f(FONT_BOLD, 14))

    # Public Recipient -> Express /s/:token (route cleanly below frontend box)
    draw.line([(338, 662), (382, 662), (382, 854), (1258, 854)], fill=AMBER_700, width=4)
    arrow(draw, 1258, 854, 1258, 804, AMBER_700, width=4)
    label_on_line(draw, 760, 854, "GET /s/:token  (Public expiring download — HTTP 410 after 10 min)", AMBER_50, AMBER_700, "#FCD34D", f(FONT_BOLD, 15))

    # Frontend -> Express API
    arrow(draw, 876, 440, 984, 440, SKY_700, width=5)
    label_on_line(draw, 932, 404, "REST + JWT", SKY_50, SKY_700, "#7DD3FC", f(FONT_BOLD, 14))
    arrow(draw, 984, 530, 876, 530, SLATE_500, width=3)
    label_on_line(draw, 932, 562, "JSON / File", WHITE, SLATE_700, SLATE_200, f(FONT_BOLD, 13))

    # Express -> Supabase Auth
    arrow(draw, 1528, 348, 1668, 348, BLUE_600, width=4)
    label_on_line(draw, 1598, 314, "Verify JWT", BLUE_50, BLUE_700, "#93C5FD", f(FONT_BOLD, 13))

    # Express -> PostgreSQL
    arrow(draw, 1528, 518, 1668, 518, EMERALD_600, width=5)
    label_on_line(draw, 1598, 484, "SQL / RLS", EMERALD_50, EMERALD_700, "#86EFAC", f(FONT_BOLD, 13))

    # Express -> Supabase Storage
    arrow(draw, 1528, 700, 1668, 700, SKY_700, width=5)
    label_on_line(draw, 1598, 666, "Stream Blob", SKY_50, SKY_700, "#7DD3FC", f(FONT_BOLD, 13))

    # --- Bottom Section: Key Request Flows & Cloud Service Models ---
    draw.text((76, 916), "KEY DATA FLOWS & SECURITY GUARANTEES", fill=SLATE_500, font=f_sec)

    flows = [
      ("1. AUTH & TENANT ISOLATION", BLUE_600, BLUE_50, BLUE_700,
       "User signs in via Supabase Auth → JWT sent in\nAuthorization header → Backend resolves tenant_id\nfrom tenant_members → Every SQL query & storage\npath is scoped to that tenant. RLS blocks direct\ncross-tenant queries."),
      ("2. UPLOAD, DEDUP & QUOTA", SKY_700, SKY_50, SKY_700,
       "Multipart file hits memoryStorage() (0 disk bytes)\n→ Magic-byte & extension check (PDF/PNG/JPG/DOCX)\n→ SHA-256 hash checks per-tenant dedup → 15 MB\nquota checked (exact MB error) → Streamed to\nSupabase Storage → Prunes versions > 3."),
      ("3. EXPIRING SHARE LINKS", AMBER_700, AMBER_50, AMBER_700,
       "POST /api/files/:id/share creates a 256-bit random\ntoken valid for 10 min. Anyone calls GET /s/:token\n→ Backend checks revoked_at & expires_at → Streams\nfile from private bucket or returns HTTP 410 Gone.\nPrivate bucket stays closed."),
      ("4. ACTIVITY AUDIT TRAIL", EMERALD_600, EMERALD_50, EMERALD_700,
       "Every upload, download, share, restore, and delete\nappends a row to activity_logs with tenant_id,\nuser_id, file_id, file_name & timestamp. file_id\nhas no cascading delete so audit history survives\nfile deletion permanently."),
    ]
    fw = 540
    gap = 36
    fx = 64
    for title, border_c, pill_bg, pill_fg, body in flows:
        rounded_box(draw, (fx, 956, fx + fw, 1170), r=18, fill=WHITE, outline=border_c, width=3)
        pill(draw, fx + 20, 976, title, pill_bg, pill_fg, f(FONT_BOLD, 14))
        draw.multiline_text((fx + 20, 1022), body, fill=SLATE_700, font=f(FONT_REG, 16), spacing=8)
        fx += fw + gap

    # Cloud Service Model Strip
    rounded_box(draw, (64, 1212, W - 64, 1384), r=20, fill=WHITE, outline=SLATE_300, width=3)
    draw.text((92, 1236), "CLOUD SERVICE MODELS & DEPLOYMENT SUMMARY", fill=SLATE_900, font=f(FONT_BOLD, 20))

    models = [
      ("Overall App (CampusDrive)", "SaaS", BLUE_50, BLUE_700, "Multi-tenant app served to ABES clubs via browser"),
      ("Vercel Hobby (Frontend)", "PaaS", BLUE_50, BLUE_700, "Managed build + global CDN; no VM maintenance"),
      ("Render Free (Express API)", "PaaS", SKY_50, SKY_700, "Stateless container; auto-deploys from GitHub"),
      ("Supabase Postgres & Storage", "BaaS / DBaaS", EMERALD_50, EMERALD_700, "Managed PostgreSQL + S3-backed object storage"),
      ("GitHub Public Repo", "SaaS", SLATE_100, SLATE_700, "Version control, commits & deployment source"),
    ]
    mx = 92
    mw = 420
    mgap = 26
    for svc, badge, bbg, bfg, note in models:
        draw.rounded_rectangle((mx, 1278, mx + mw, 1362), radius=12, fill=SLATE_100, outline=SLATE_200, width=2)
        draw.text((mx + 14, 1290), svc, fill=SLATE_900, font=f(FONT_BOLD, 15))
        pill(draw, mx + mw - 122, 1284, badge, bbg, bfg, f(FONT_BOLD, 13), pad_x=11, pad_y=4)
        draw.text((mx + 14, 1326), note, fill=SLATE_500, font=f(FONT_REG, 13))
        mx += mw + mgap

    # Footer
    draw.text(
        (64, 1408),
        "Config Single Source of Truth: src/config/systemConfig.ts  ·  Quota: 15 MB  ·  Share Expiry: 10 min  ·  Versions Kept: 3  ·  Allowed: PDF, PNG, JPG, DOCX",
        fill=SLATE_500,
        font=f(FONT_REG, 16),
    )

    png_path = OUT_DIR / "architecture.png"
    pdf_path = OUT_DIR / "architecture.pdf"
    img.save(png_path, "PNG", optimize=True)
    img.save(pdf_path, "PDF", resolution=150.0)
    print(f"Saved {png_path} ({png_path.stat().st_size} bytes)")
    print(f"Saved {pdf_path} ({pdf_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
