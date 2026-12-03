import base64
import html
import io
import json
import os
import re
from typing import List, Optional, Tuple

import fitz
# pyrefly: ignore [missing-import]
from google import genai
from pydantic import BaseModel, Field

try:
    from PIL import Image, ImageOps
except ImportError:
    Image = None
    ImageOps = None

from modules.nlp.ai_parser import generate_with_gemini_cascade


class BuilderPersonalInfo(BaseModel):
    full_name: str = Field(description="Candidate's full name")
    address: str = Field(description="Candidate's address or city/state")
    phone: str = Field(description="Candidate's contact phone number")
    email: str = Field(description="Candidate's email address")
    linkedin: Optional[str] = Field(default="", description="Optional LinkedIn URL or handle")


class BuilderEducationItem(BaseModel):
    institution: str = Field(description="University, college, or school name")
    degree: str = Field(description="Degree, diploma, or qualification title")
    date_range: str = Field(description="Start and end dates, e.g. March 2025 - Present")
    bullets: List[str] = Field(default_factory=list, description="CGPA, MUET, honors, or coursework bullets")


class BuilderExperienceItem(BaseModel):
    title: str = Field(description="Job title or role")
    company: Optional[str] = Field(default="", description="Company or organization name if provided")
    date_range: str = Field(description="Start and end dates, e.g. August 2024 - January 2025")
    bullets: List[str] = Field(default_factory=list, description="Action-oriented responsibility and achievement bullets")


class BuilderSkills(BaseModel):
    hard_skills: List[str] = Field(default_factory=list, description="Technical and hard skills")
    soft_skills: List[str] = Field(default_factory=list, description="Interpersonal and soft skills")


class BuilderInvolvementItem(BaseModel):
    title: str = Field(description="Role, club, committee, or event title")
    date_range: Optional[str] = Field(default="", description="Optional date range")
    bullets: List[str] = Field(default_factory=list, description="Involvement details as bullet points")


class BuilderProjectItem(BaseModel):
    title: str = Field(description="Project name or role")
    bullets: List[str] = Field(default_factory=list, description="Project description and technologies as bullet points")


class BuilderAdditionalInfo(BaseModel):
    languages: List[str] = Field(default_factory=list, description="Languages spoken")
    certifications: List[str] = Field(default_factory=list, description="Certificates or professional certifications")
    awards: List[str] = Field(default_factory=list, description="Awards and honors")


class BuilderReferenceItem(BaseModel):
    name: str = Field(description="Reference full name")
    role: str = Field(default="", description="Reference title/position, e.g. University Advisor")
    email: str = Field(default="", description="Reference email address")
    phone: str = Field(default="", description="Reference phone number")


class GeneratedResumeSchema(BaseModel):
    personal_info: BuilderPersonalInfo
    summary: str = Field(description="Polished professional summary paragraph")
    education: List[BuilderEducationItem] = Field(default_factory=list)
    experience: List[BuilderExperienceItem] = Field(default_factory=list)
    skills: Optional[BuilderSkills] = Field(default_factory=BuilderSkills)
    involvement: Optional[List[BuilderInvolvementItem]] = Field(default_factory=list)
    projects: Optional[List[BuilderProjectItem]] = Field(default_factory=list)
    additional_info: Optional[BuilderAdditionalInfo] = Field(default_factory=BuilderAdditionalInfo)
    references: Optional[List[BuilderReferenceItem]] = Field(default_factory=list)
    assistant_message: Optional[str] = Field(default="", description="Brief note summarizing generated or revised changes")


def _clean_text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _split_lines_or_bullets(value) -> List[str]:
    if isinstance(value, list):
        items = []
        for item in value:
            cleaned = re.sub(r'^[\s•\-\*]+', '', _clean_text(item))
            if cleaned:
                items.append(cleaned)
        return items
    text = _clean_text(value)
    if not text:
        return []
    lines = []
    for raw_line in text.splitlines():
        cleaned = re.sub(r'^[\s•\-\*]+', '', raw_line.strip())
        if cleaned:
            lines.append(cleaned)
    return lines


def _split_csv_or_lines(value) -> List[str]:
    if isinstance(value, list):
        return [_clean_text(v) for v in value if _clean_text(v)]
    text = _clean_text(value)
    if not text:
        return []
    # Split on newlines, semicolons, or commas outside parentheses so e.g. "Programming (Python, SQL, C#)" stays intact.
    parts = re.split(r'(?:[\n;]+|,(?![^()]*\)))', text)
    return [re.sub(r'^[\s•\-\*]+', '', p).strip() for p in parts if p.strip()]


def validate_builder_payload(payload: dict) -> List[str]:
    """Return a list of missing compulsory field names."""
    missing = []
    if not isinstance(payload, dict):
        return ["Invalid resume payload"]

    pinfo = payload.get("personal_info") or {}
    if not _clean_text(pinfo.get("full_name")):
        missing.append("Full Name")
    if not _clean_text(payload.get("photo_data_url")):
        missing.append("Picture")
    if not _clean_text(pinfo.get("address")):
        missing.append("Address")
    if not _clean_text(pinfo.get("phone")):
        missing.append("Contact Number")
    if not _clean_text(pinfo.get("email")):
        missing.append("Email")
    if not _clean_text(payload.get("summary")):
        missing.append("Professional Summary")

    education = payload.get("education") or []
    valid_edu = [
        e for e in education
        if isinstance(e, dict)
        and _clean_text(e.get("institution"))
        and _clean_text(e.get("degree"))
        and _clean_text(e.get("date_range"))
    ]
    if not valid_edu:
        missing.append("Education (at least 1 complete entry)")

    experience = payload.get("experience") or []
    valid_exp = [
        x for x in experience
        if isinstance(x, dict)
        and _clean_text(x.get("title"))
        and _clean_text(x.get("date_range"))
        and (_clean_text(x.get("details")) or _split_lines_or_bullets(x.get("bullets")))
    ]
    if not valid_exp:
        missing.append("Experience (at least 1 complete entry)")

    return missing


def build_fallback_resume(payload: dict) -> dict:
    """Deterministically normalize user inputs into the standard resume schema."""
    pinfo = payload.get("personal_info") or {}
    raw_skills = payload.get("skills") or {}
    raw_awards = payload.get("awards_certs") or {}

    edu_items = []
    for e in payload.get("education") or []:
        if not isinstance(e, dict):
            continue
        inst = _clean_text(e.get("institution"))
        deg = _clean_text(e.get("degree"))
        dr = _clean_text(e.get("date_range"))
        if not (inst or deg):
            continue
        bullets = _split_lines_or_bullets(e.get("bullets") or e.get("details"))
        edu_items.append({
            "institution": inst,
            "degree": deg,
            "date_range": dr,
            "bullets": bullets,
        })

    exp_items = []
    for x in payload.get("experience") or []:
        if not isinstance(x, dict):
            continue
        title = _clean_text(x.get("title"))
        company = _clean_text(x.get("company"))
        dr = _clean_text(x.get("date_range"))
        if not title:
            continue
        bullets = _split_lines_or_bullets(x.get("bullets") or x.get("details"))
        exp_items.append({
            "title": title,
            "company": company,
            "date_range": dr,
            "bullets": bullets,
        })

    inv_items = []
    for inv in payload.get("involvement") or []:
        if not isinstance(inv, dict):
            continue
        title = _clean_text(inv.get("title"))
        if not title:
            continue
        inv_items.append({
            "title": title,
            "date_range": _clean_text(inv.get("date_range")),
            "bullets": _split_lines_or_bullets(inv.get("bullets") or inv.get("details")),
        })

    proj_items = []
    for pr in payload.get("projects") or []:
        if not isinstance(pr, dict):
            continue
        title = _clean_text(pr.get("title"))
        if not title:
            continue
        proj_items.append({
            "title": title,
            "bullets": _split_lines_or_bullets(pr.get("bullets") or pr.get("details")),
        })

    ref_items = []
    for ref in payload.get("references") or []:
        if not isinstance(ref, dict):
            continue
        name = _clean_text(ref.get("name"))
        if not name:
            continue
        ref_items.append({
            "name": name,
            "role": _clean_text(ref.get("role")),
            "email": _clean_text(ref.get("email")),
            "phone": _clean_text(ref.get("phone")),
        })

    return {
        "personal_info": {
            "full_name": _clean_text(pinfo.get("full_name")),
            "address": _clean_text(pinfo.get("address")),
            "phone": _clean_text(pinfo.get("phone")),
            "email": _clean_text(pinfo.get("email")),
            "linkedin": _clean_text(pinfo.get("linkedin")),
        },
        "summary": _clean_text(payload.get("summary")),
        "education": edu_items,
        "experience": exp_items,
        "skills": {
            "hard_skills": _split_csv_or_lines(raw_skills.get("hard_skills")),
            "soft_skills": _split_csv_or_lines(raw_skills.get("soft_skills")),
        },
        "involvement": inv_items,
        "projects": proj_items,
        "additional_info": {
            "languages": _split_csv_or_lines(raw_awards.get("languages")),
            "certifications": _split_csv_or_lines(raw_awards.get("certifications")),
            "awards": _split_csv_or_lines(raw_awards.get("awards")),
        },
        "references": ref_items,
        "assistant_message": "Resume formatted in the standard ATS template.",
    }


def generate_resume_with_ai(payload: dict) -> dict:
    """
    Uses Gemini to polish user-entered resume fields into ATS-ready, reference-format JSON.
    Falls back cleanly to deterministic formatting if Gemini is unavailable.
    """
    baseline = build_fallback_resume(payload)
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        return baseline

    try:
        client = genai.Client(api_key=api_key)
        # Strip image bytes before sending prompt
        prompt_payload = {k: v for k, v in baseline.items() if k != "assistant_message"}
        prompt = f"""
You are a professional ATS resume writer and editor.
Format and polish the candidate's provided resume data into the structured schema while following this exact style:
- Personal info: preserve exact full_name, address, phone, email, and linkedin verbatim (do NOT invent or alter contact details).
- Summary: polish into 3-4 concise, impactful sentences highlighting strengths and experience based strictly on the provided input.
- Education: preserve institution, degree, and date_range verbatim; format details (e.g. CGPA, honors, test bands) into clean bullet points.
- Experience: preserve job title, company, and date_range; rewrite details into strong, concise action-verb bullet points without fabricating fake numbers or facts.
- Skills: if `hard_skills` or `soft_skills` are provided, keep and neatly capitalize them. If BOTH `hard_skills` and `soft_skills` are completely empty, infer up to 4 relevant hard skills and 4 soft skills strictly from the user's provided summary/experience/projects; otherwise keep user-supplied lists.
- Optional sections (`involvement`, `projects`, `additional_info`, `references`): if empty in the input, keep them empty (`[]`). Do NOT invent optional sections the user did not provide. If provided, polish bullet phrasing cleanly while preserving names, titles, emails, and phone numbers verbatim.
- Set `assistant_message` to a short 1-sentence confirmation.

Candidate Input JSON:
{json.dumps(prompt_payload, ensure_ascii=False, indent=2)}
"""
        result = generate_with_gemini_cascade(
            client=client,
            contents=prompt,
            schema=GeneratedResumeSchema,
            temperature=0.15,
        )
        result.pop("_model_used", None)
        # Guarantee critical personal contact details remain intact
        result["personal_info"] = baseline["personal_info"]
        return result
    except Exception as exc:
        print(f"[Resume Builder] AI polish fallback triggered: {exc}")
        return baseline


def revise_resume_with_ai(current_resume: dict, instruction: str) -> Tuple[dict, str]:
    """
    Applies a user's natural-language fix/edit instruction to the generated resume JSON.
    """
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY is not configured for AI chat revisions.")

    clean_current = dict(current_resume or {})
    clean_current.pop("assistant_message", None)
    clean_current.pop("_model_used", None)

    client = genai.Client(api_key=api_key)
    prompt = f"""
You are an interactive AI resume editor helping a user fix and refine their generated resume.
Apply ONLY the changes requested by the user below to the Current Resume JSON, and preserve all other sections, contact info, dates, and entries faithfully.
Do NOT invent fictional jobs, degrees, or references unless the user explicitly provides them.
If the user asks to remove an item or section, remove it cleanly (leave empty list if a section is cleared).
Set `assistant_message` to a friendly, concise 1-2 sentence reply explaining exactly what you updated.

User Fix Request:
{instruction}

Current Resume JSON:
{json.dumps(clean_current, ensure_ascii=False, indent=2)}
"""
    updated = generate_with_gemini_cascade(
        client=client,
        contents=prompt,
        schema=GeneratedResumeSchema,
        temperature=0.15,
    )
    updated.pop("_model_used", None)
    reply = updated.get("assistant_message") or "I have updated your resume based on your instructions."
    return updated, reply


def _prepare_portrait_bytes(photo_data_url: str) -> Optional[bytes]:
    if not photo_data_url or not isinstance(photo_data_url, str):
        return None
    raw_b64 = photo_data_url.split(",", 1)[1] if "," in photo_data_url else photo_data_url
    try:
        raw_bytes = base64.b64decode(raw_b64)
        if Image is not None and ImageOps is not None:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                rgb = img.convert("RGB")
                fitted = ImageOps.fit(rgb, (270, 324), method=Image.Resampling.LANCZOS, centering=(0.5, 0.25))
                out = io.BytesIO()
                fitted.save(out, format="JPEG", quality=92)
                return out.getvalue()
        # Fallback without Pillow: normalize to JPEG via PyMuPDF Pixmap
        pix = fitz.Pixmap(raw_bytes)
        if pix.alpha:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        return pix.tobytes("jpeg")
    except Exception as exc:
        print(f"[Resume Builder] Image decode warning: {exc}")
        return None


def _esc(val) -> str:
    return html.escape(_clean_text(val), quote=True)


def _render_bullets(bullets: list) -> str:
    items = [b for b in (_clean_text(x) for x in (bullets or [])) if b]
    if not items:
        return ""
    lis = "".join(f"<li>{_esc(b)}</li>" for b in items)
    return f"<ul>{lis}</ul>"


def render_resume_pdf_bytes(resume_data: dict, photo_data_url: Optional[str] = None) -> bytes:
    """
    Renders a crisp, ATS-readable, multi-page A4 PDF closely matching the reference PDF format.
    """
    pinfo = resume_data.get("personal_info") or {}
    full_name = _esc(pinfo.get("full_name") or "CANDIDATE NAME")
    address = _esc(pinfo.get("address"))
    email = _esc(pinfo.get("email"))
    phone = _esc(pinfo.get("phone"))
    linkedin = _esc(pinfo.get("linkedin"))

    contact_parts = []
    if email:
        contact_parts.append(f"<u>{email}</u>")
    if phone:
        contact_parts.append(phone)
    if linkedin:
        contact_parts.append(f"<u>{linkedin}</u>")
    contact_line = " | ".join(contact_parts)

    archive = fitz.Archive()
    avatar_bytes = _prepare_portrait_bytes(photo_data_url)
    avatar_html = ""
    if avatar_bytes:
        archive.add(avatar_bytes, "avatar.jpg")
        avatar_html = '<img src="avatar.jpg" width="66" height="79" />'

    # Sections
    sections_html = []

    # 1. PROFESSIONAL SUMMARY
    summary = _clean_text(resume_data.get("summary"))
    if summary:
        sections_html.append(
            '<div class="section-title">PROFESSIONAL SUMMARY</div>'
            f'<p class="summary-p">{_esc(summary)}</p>'
        )

    # 2. EDUCATION
    edu_list = resume_data.get("education") or []
    if edu_list:
        blocks = ['<div class="section-title">EDUCATION</div>']
        for edu in edu_list:
            inst = _esc(edu.get("institution")).upper()
            dr = _esc(edu.get("date_range"))
            deg = _esc(edu.get("degree"))
            header_line = f"{inst} ({dr})" if dr else inst
            blocks.append(f'<div class="item-block"><div class="item-title">{header_line}</div>')
            if deg:
                blocks.append(f'<div class="item-sub">{deg}</div>')
            blocks.append(_render_bullets(edu.get("bullets")))
            blocks.append("</div>")
        sections_html.append("".join(blocks))

    # 3. EXPERIENCE
    exp_list = resume_data.get("experience") or []
    if exp_list:
        blocks = ['<div class="section-title">EXPERIENCE</div>']
        for exp in exp_list:
            title = _esc(exp.get("title"))
            company = _esc(exp.get("company"))
            dr = _esc(exp.get("date_range"))
            label = f"{title} — {company}" if company else title
            if dr:
                label = f"{label} ({dr})"
            blocks.append(f'<div class="item-block"><div class="item-title">{label}</div>')
            blocks.append(_render_bullets(exp.get("bullets")))
            blocks.append("</div>")
        sections_html.append("".join(blocks))

    # 4. SKILLS
    skills = resume_data.get("skills") or {}
    hard = [s for s in (skills.get("hard_skills") or []) if _clean_text(s)]
    soft = [s for s in (skills.get("soft_skills") or []) if _clean_text(s)]
    if hard or soft:
        hard_html = (
            f'<div class="subcol-title">HARD SKILLS</div>{_render_bullets(hard)}'
            if hard else ""
        )
        soft_html = (
            f'<div class="subcol-title">SOFT SKILLS</div>{_render_bullets(soft)}'
            if soft else ""
        )
        if hard and soft:
            skills_body = (
                '<table class="two-col"><tr>'
                f'<td>{hard_html}</td><td>{soft_html}</td>'
                '</tr></table>'
            )
        else:
            skills_body = hard_html or soft_html
        sections_html.append(f'<div class="section-title">SKILLS</div>{skills_body}')

    # 5. LEADERSHIP & INVOLVEMENT (Optional)
    inv_list = resume_data.get("involvement") or []
    if inv_list:
        blocks = ['<div class="section-title">LEADERSHIP &amp; INVOLVEMENT</div>']
        for inv in inv_list:
            title = _esc(inv.get("title"))
            dr = _esc(inv.get("date_range"))
            head = f"{title} ({dr})" if dr else title
            blocks.append(f'<div class="item-block"><div class="item-title">{head}</div>')
            blocks.append(_render_bullets(inv.get("bullets")))
            blocks.append("</div>")
        sections_html.append("".join(blocks))

    # 6. TECHNICAL PROJECTS (Optional)
    proj_list = resume_data.get("projects") or []
    if proj_list:
        blocks = ['<div class="section-title">TECHNICAL PROJECTS</div>']
        for pr in proj_list:
            blocks.append(f'<div class="item-block"><div class="item-title">{_esc(pr.get("title"))}</div>')
            blocks.append(_render_bullets(pr.get("bullets")))
            blocks.append("</div>")
        sections_html.append("".join(blocks))

    # 7. ADDITIONAL INFORMATION (Optional)
    add_info = resume_data.get("additional_info") or {}
    langs = [x for x in (add_info.get("languages") or []) if _clean_text(x)]
    certs = [x for x in (add_info.get("certifications") or []) if _clean_text(x)]
    awards = [x for x in (add_info.get("awards") or []) if _clean_text(x)]
    if langs or certs or awards:
        add_bullets = []
        if langs:
            add_bullets.append(f"<li><strong>Languages:</strong> {_esc(', '.join(langs))}</li>")
        if certs:
            add_bullets.append(f"<li><strong>Certifications:</strong> {_esc(', '.join(certs))}</li>")
        if awards:
            add_bullets.append(f"<li><strong>Awards:</strong> {_esc(', '.join(awards))}</li>")
        sections_html.append(
            '<div class="section-title">ADDITIONAL INFORMATION</div>'
            f'<ul>{"".join(add_bullets)}</ul>'
        )

    # 8. REFERENCE (Optional)
    refs = resume_data.get("references") or []
    if refs:
        blocks = ['<div class="section-title">REFERENCE</div>']
        for ref in refs:
            name = _esc(ref.get("name")).upper()
            role = _esc(ref.get("role"))
            r_email = _esc(ref.get("email"))
            r_phone = _esc(ref.get("phone"))
            left_lines = [f"<strong>{name}</strong>"]
            if r_email:
                left_lines.append(r_email)
            if r_phone:
                left_lines.append(r_phone)
            blocks.append(
                '<table class="ref-tbl"><tr>'
                f'<td class="ref-left">{"<br/>".join(left_lines)}</td>'
                f'<td class="ref-right">{role}</td>'
                '</tr></table>'
            )
        sections_html.append("".join(blocks))

    full_html = f"""<!DOCTYPE html>
<html>
<head>
<style>
  body {{
    font-family: sans-serif;
    font-size: 9.4pt;
    color: #111111;
    line-height: 1.38;
    margin: 0;
    padding: 0;
  }}
  table.header-tbl {{
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 4pt;
  }}
  td.header-left {{
    vertical-align: top;
    padding-right: 12pt;
  }}
  td.header-right {{
    width: 72pt;
    text-align: right;
    vertical-align: top;
  }}
  .name {{
    font-size: 16pt;
    font-weight: bold;
    color: #000000;
    letter-spacing: 0.2pt;
    margin-bottom: 4pt;
    text-transform: uppercase;
  }}
  .address {{
    font-size: 9.4pt;
    color: #111111;
    margin-bottom: 2pt;
  }}
  .contact {{
    font-size: 9.4pt;
    color: #111111;
  }}
  .header-rule {{
    border-bottom: 1.8pt solid #111111;
    margin-top: 4pt;
    margin-bottom: 8pt;
  }}
  .section-title {{
    font-size: 10.5pt;
    font-weight: bold;
    text-transform: uppercase;
    color: #000000;
    border-bottom: 1pt solid #222222;
    padding-bottom: 2pt;
    margin-top: 10pt;
    margin-bottom: 5pt;
    page-break-after: avoid;
  }}
  .summary-p {{
    margin: 0 0 6pt 0;
    text-align: justify;
  }}
  .item-block {{
    margin-bottom: 5pt;
  }}
  .item-title {{
    font-weight: bold;
    font-size: 9.4pt;
    color: #000000;
    margin-top: 4pt;
    margin-bottom: 1pt;
    page-break-after: avoid;
  }}
  .item-sub {{
    font-size: 9.4pt;
    color: #111111;
    margin-bottom: 2pt;
  }}
  .subcol-title {{
    font-weight: bold;
    font-size: 9pt;
    text-transform: uppercase;
    margin-top: 3pt;
    margin-bottom: 2pt;
  }}
  ul {{
    margin: 2pt 0 4pt 0;
    padding-left: 15pt;
  }}
  li {{
    margin-bottom: 2pt;
  }}
  table.two-col {{
    width: 100%;
    border-collapse: collapse;
  }}
  table.two-col td {{
    width: 50%;
    vertical-align: top;
    padding-right: 10pt;
  }}
  table.ref-tbl {{
    width: 100%;
    border-collapse: collapse;
    margin-top: 4pt;
    margin-bottom: 4pt;
  }}
  td.ref-left {{
    vertical-align: top;
  }}
  td.ref-right {{
    text-align: right;
    vertical-align: top;
    font-weight: bold;
  }}
</style>
</head>
<body>
  <table class="header-tbl">
    <tr>
      <td class="header-left">
        <div class="name">{full_name}</div>
        <div class="address">{address}</div>
        <div class="contact">{contact_line}</div>
      </td>
      <td class="header-right">{avatar_html}</td>
    </tr>
  </table>
  <div class="header-rule"></div>
  {"".join(sections_html)}
</body>
</html>"""

    story = fitz.Story(full_html, archive=archive)
    buf = io.BytesIO()
    writer = fitz.DocumentWriter(buf)
    mediabox = fitz.paper_rect("a4")
    where = mediabox + (38, 32, -38, -32)
    more = True
    while more:
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev, None)
        writer.end_page()
    writer.close()
    return buf.getvalue()


def render_resume_preview_pages(resume_data: dict, photo_data_url: Optional[str] = None, dpi: int = 150) -> List[str]:
    """
    Renders each A4 page of the generated PDF as a base64 PNG data URL so the
    on-screen preview matches the downloaded PDF page breaks pixel-for-pixel.
    """
    pdf_bytes = render_resume_pdf_bytes(resume_data, photo_data_url)
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    pages = []
    try:
        for page in doc:
            pix = page.get_pixmap(dpi=dpi)
            b64 = base64.b64encode(pix.tobytes("png")).decode("utf-8")
            pages.append(f"data:image/png;base64,{b64}")
    finally:
        doc.close()
    return pages
