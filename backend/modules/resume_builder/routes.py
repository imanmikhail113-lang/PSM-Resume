import io
import re
from flask import Blueprint, jsonify, request, send_file

from auth import session_record
from modules.database.models import db, GeneratedResume
from rate_limiter import rate_limit
from .builder import (
    validate_builder_payload,
    generate_resume_with_ai,
    revise_resume_with_ai,
    render_resume_pdf_bytes,
    render_resume_preview_pages,
)

resume_builder_bp = Blueprint("resume_builder", __name__)


def _safe_err(err) -> str:
    msg = str(err) if err else "An internal error occurred."
    if "leaked" in msg.lower() or "PERMISSION_DENIED" in msg:
        return (
            "Gemini API key was revoked or is invalid. "
            "Please update GEMINI_API_KEY in your environment."
        )
    msg = re.sub(r'AIzaSy[A-Za-z0-9_-]{33}', '[REDACTED_API_KEY]', msg)
    msg = re.sub(r'(://[^:]+:)([^@]+)(@)', r'\1****\3', msg)
    return msg


def _current_uid() -> int:
    rec = session_record()
    return rec.user_id if rec else 0


@resume_builder_bp.route("/api/resume-builder/generate", methods=["POST"])
@rate_limit(
    max_requests=15,
    window_seconds=60,
    key_prefix="resume_builder_generate",
    message="Too many resume generation requests. Please wait a minute before trying again.",
)
def generate_resume():
    payload = request.get_json(silent=True) or {}
    uid = _current_uid() or payload.get("user_id")
    if not uid:
        return jsonify({"status": "error", "message": "Authentication required."}), 401

    missing = validate_builder_payload(payload)
    if missing:
        return jsonify({
            "status": "error",
            "message": f"Please complete all required fields: {', '.join(missing)}.",
            "missing_fields": missing,
        }), 400

    try:
        resume_data = generate_resume_with_ai(payload)
        photo_data_url = payload.get("photo_data_url") or ""
        initial_msg = resume_data.get("assistant_message") or "Your resume has been generated in the reference ATS format."
        chat_history = [{"role": "assistant", "content": initial_msg}]

        record = GeneratedResume(
            user_id=int(uid),
            resume_data=resume_data,
            photo_data_url=photo_data_url,
            chat_history=chat_history,
        )
        db.session.add(record)
        db.session.commit()

        data_out = record.to_dict()
        data_out["preview_pages"] = render_resume_preview_pages(resume_data, photo_data_url)

        return jsonify({
            "status": "success",
            "data": data_out,
        })
    except Exception as exc:
        db.session.rollback()
        return jsonify({"status": "error", "message": _safe_err(exc)}), 500


@resume_builder_bp.route("/api/resume-builder/revise", methods=["POST"])
@rate_limit(
    max_requests=25,
    window_seconds=60,
    key_prefix="resume_builder_revise",
    message="Too many revision requests. Please wait a minute before trying again.",
)
def revise_resume():
    payload = request.get_json(silent=True) or {}
    uid = _current_uid() or payload.get("user_id")
    if not uid:
        return jsonify({"status": "error", "message": "Authentication required."}), 401

    instruction = (payload.get("instruction") or "").strip()
    if not instruction:
        return jsonify({"status": "error", "message": "Please enter what you would like to fix."}), 400

    resume_id = payload.get("resume_id")
    record = None
    if resume_id:
        record = GeneratedResume.query.filter_by(id=int(resume_id), user_id=int(uid)).first()

    current_resume = payload.get("resume_data") or (record.resume_data if record else None)
    if not current_resume:
        return jsonify({"status": "error", "message": "No generated resume found to revise."}), 404

    try:
        updated_resume, reply = revise_resume_with_ai(current_resume, instruction)

        if record:
            history = list(record.chat_history or [])
            history.append({"role": "user", "content": instruction})
            history.append({"role": "assistant", "content": reply})
            record.resume_data = updated_resume
            record.chat_history = history
            db.session.commit()
            data_out = record.to_dict()
        else:
            data_out = {
                "id": None,
                "user_id": int(uid),
                "resume_data": updated_resume,
                "photo_data_url": payload.get("photo_data_url") or "",
                "chat_history": [
                    {"role": "user", "content": instruction},
                    {"role": "assistant", "content": reply},
                ],
            }

        photo_for_preview = data_out.get("photo_data_url") or payload.get("photo_data_url") or (record.photo_data_url if record else "")
        data_out["preview_pages"] = render_resume_preview_pages(updated_resume, photo_for_preview)

        return jsonify({
            "status": "success",
            "reply": reply,
            "data": data_out,
        })
    except Exception as exc:
        db.session.rollback()
        return jsonify({"status": "error", "message": _safe_err(exc)}), 500


@resume_builder_bp.route("/api/resume-builder/pdf", methods=["POST"])
@rate_limit(
    max_requests=30,
    window_seconds=60,
    key_prefix="resume_builder_pdf",
    message="Too many PDF export requests. Please wait a minute.",
)
def export_resume_pdf():
    payload = request.get_json(silent=True) or {}
    uid = _current_uid() or payload.get("user_id")
    if not uid:
        return jsonify({"status": "error", "message": "Authentication required."}), 401

    resume_data = payload.get("resume_data")
    photo_data_url = payload.get("photo_data_url")
    resume_id = payload.get("resume_id")

    if (not resume_data or not photo_data_url) and resume_id:
        record = GeneratedResume.query.filter_by(id=int(resume_id), user_id=int(uid)).first()
        if record:
            resume_data = resume_data or record.resume_data
            photo_data_url = photo_data_url or record.photo_data_url

    if not resume_data:
        return jsonify({"status": "error", "message": "Resume content is required to export PDF."}), 400

    try:
        pdf_bytes = render_resume_pdf_bytes(resume_data, photo_data_url)
        raw_name = (resume_data.get("personal_info") or {}).get("full_name") or "Resume"
        safe_name = re.sub(r'[^A-Za-z0-9_-]+', '_', raw_name).strip('_') or "Resume"
        filename = f"{safe_name}_Resume.pdf"

        return send_file(
            io.BytesIO(pdf_bytes),
            mimetype="application/pdf",
            as_attachment=True,
            download_name=filename,
        )
    except Exception as exc:
        return jsonify({"status": "error", "message": _safe_err(exc)}), 500
