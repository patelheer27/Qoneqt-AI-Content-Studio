import os
import uuid
import shutil
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.recreation import VideoRecreationProject
from app.services.recreation_service import recreation_service

router = APIRouter()

ALLOWED_VIDEO_EXTS = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"}


def _serialize(p: VideoRecreationProject) -> Dict[str, Any]:
    return {
        "id": p.id,
        "title": p.title,
        "status": p.status,
        "reference_video": p.reference_video,
        "user_clips": p.user_clips or [],
        "analysis": p.analysis,
        "timeline": p.timeline or [],
        "settings": p.settings or {"aspect_ratio": "9:16", "music_track": "none", "keep_original_audio": True},
        "output_video_url": p.output_video_url,
        "output_duration": p.output_duration,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


class CreateProjectBody(BaseModel):
    title: str = "Untitled Recreation"


class UpdateProjectBody(BaseModel):
    title: Optional[str] = None
    timeline: Optional[List[Dict[str, Any]]] = None
    settings: Optional[Dict[str, Any]] = None


@router.get("/")
def list_projects(db: Session = Depends(get_db)):
    items = db.query(VideoRecreationProject).order_by(VideoRecreationProject.updated_at.desc()).all()
    return [_serialize(p) for p in items]


@router.post("/")
def create_project(payload: CreateProjectBody, db: Session = Depends(get_db)):
    proj = VideoRecreationProject(
        title=(payload.title or "Untitled Recreation").strip(),
        status="Draft",
        user_clips=[],
        timeline=[],
        settings={"aspect_ratio": "9:16", "music_track": "none", "keep_original_audio": True},
    )
    db.add(proj)
    db.commit()
    db.refresh(proj)
    return _serialize(proj)


@router.get("/{project_id}")
def get_project(project_id: int, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Recreation project not found.")
    return _serialize(proj)


@router.put("/{project_id}")
def update_project(project_id: int, payload: UpdateProjectBody, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Recreation project not found.")
    if payload.title is not None:
        proj.title = payload.title.strip() or proj.title
    if payload.timeline is not None:
        proj.timeline = payload.timeline
    if payload.settings is not None:
        proj.settings = payload.settings
    db.commit()
    db.refresh(proj)
    return _serialize(proj)


@router.delete("/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Recreation project not found.")
    db.delete(proj)
    db.commit()
    return {"success": True, "deleted_id": project_id}


def _save_upload(file: UploadFile, prefix: str) -> str:
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_VIDEO_EXTS:
        raise HTTPException(status_code=400, detail=f"Unsupported video format '{ext}'. Supported: MP4, MOV, WebM, MKV, AVI.")
    dest = os.path.join(recreation_service.recreation_dir, f"{prefix}_{uuid.uuid4().hex[:10]}{ext}")
    with open(dest, "wb") as out:
        shutil.copyfileobj(file.file, out)
    return dest


@router.post("/{project_id}/reference")
def upload_reference_video(project_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Recreation project not found.")

    dest = _save_upload(file, f"ref_{project_id}")
    try:
        meta = recreation_service.probe_video(dest)
        thumb = recreation_service.extract_thumbnail(dest, timestamp=min(1.0, meta["duration"] / 2.0), prefix="ref_cover")
        proj.reference_video = {
            "filename": file.filename,
            "url": recreation_service._to_url(dest),
            "thumbnail_url": recreation_service._to_url(thumb),
            **meta,
        }
        # Default export aspect ratio to reference video's ratio
        curr_settings = dict(proj.settings or {})
        curr_settings["aspect_ratio"] = meta["aspect_ratio"] if meta["aspect_ratio"] in ("9:16", "16:9", "1:1") else "9:16"
        proj.settings = curr_settings
        proj.analysis = None
        proj.timeline = []
        proj.status = "Draft"
        db.commit()
        db.refresh(proj)
        return _serialize(proj)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to process reference video: {exc}")


@router.post("/{project_id}/clips")
def upload_user_clips(project_id: int, files: List[UploadFile] = File(...), db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Recreation project not found.")

    existing = list(proj.user_clips or [])
    for f in files:
        dest = _save_upload(f, f"clip_{project_id}")
        try:
            clip_info = recreation_service.analyse_user_clip(dest, f.filename or os.path.basename(dest))
            existing.append(clip_info)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to analyse clip '{f.filename}': {exc}")

    proj.user_clips = existing
    db.commit()
    db.refresh(proj)
    return _serialize(proj)


@router.delete("/{project_id}/clips/{clip_id}")
def remove_user_clip(project_id: int, clip_id: str, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Recreation project not found.")
    proj.user_clips = [c for c in (proj.user_clips or []) if c.get("id") != clip_id]
    # Unassign removed clip from timeline
    proj.timeline = [
        {**item, "matched_clip_id": None, "unavailable_reason": "Clip was removed by user."}
        if item.get("matched_clip_id") == clip_id
        else item
        for item in (proj.timeline or [])
    ]
    db.commit()
    db.refresh(proj)
    return _serialize(proj)


@router.post("/{project_id}/analyse")
def analyse_reference(project_id: int, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj or not proj.reference_video:
        raise HTTPException(status_code=400, detail="Please upload a reference video first.")

    ref_abs = recreation_service._resolve_storage_path(proj.reference_video.get("url", ""))
    if not os.path.exists(ref_abs):
        raise HTTPException(status_code=404, detail="Reference video file not found on disk.")

    try:
        analysis = recreation_service.analyse_reference_video(ref_abs)
        proj.analysis = analysis
        proj.timeline = [
            {
                "scene_id": s["id"],
                "scene_index": s["index"],
                "start": s["start"],
                "end": s["end"],
                "duration": s["duration"],
                "transition": s["transition"],
                "animation": s["animation"],
                "text_overlay": s.get("text_overlay", ""),
                "text_position": s.get("text_position", "bottom"),
                "matched_clip_id": None,
                "match_score": 0.0,
                "match_reason": "",
                "clip_trim_start": 0.0,
                "clip_trim_end": s["duration"],
                "unavailable_reason": None,
            }
            for s in analysis["scenes"]
        ]
        proj.status = "Analysed"
        db.commit()
        db.refresh(proj)
        return _serialize(proj)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Reference analysis failed: {exc}")


@router.post("/{project_id}/match")
def match_clips(project_id: int, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj or not proj.analysis:
        raise HTTPException(status_code=400, detail="Please analyse the reference video first.")

    timeline, warnings = recreation_service.match_clips_to_scenes(proj.analysis, proj.user_clips or [])
    proj.timeline = timeline
    proj.status = "Matched"
    db.commit()
    db.refresh(proj)
    data = _serialize(proj)
    data["warnings"] = warnings
    return data


@router.post("/{project_id}/render")
def render_recreation(project_id: int, db: Session = Depends(get_db)):
    proj = db.query(VideoRecreationProject).filter(VideoRecreationProject.id == project_id).first()
    if not proj or not proj.timeline:
        raise HTTPException(status_code=400, detail="Timeline is empty. Analyse and match clips first.")

    try:
        out_mp4, dur = recreation_service.render_recreated_video(
            reference_video=proj.reference_video or {},
            user_clips=proj.user_clips or [],
            timeline=proj.timeline or [],
            settings_dict=proj.settings or {},
        )
        proj.output_video_url = recreation_service._to_url(out_mp4)
        proj.output_duration = int(round(dur))
        proj.status = "Completed"
        db.commit()
        db.refresh(proj)
        return _serialize(proj)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as exc:
        proj.status = "Failed"
        db.commit()
        raise HTTPException(status_code=500, detail=f"Video rendering failed: {exc}")

