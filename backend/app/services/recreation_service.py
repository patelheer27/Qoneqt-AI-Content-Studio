import os
import re
import json
import math
import uuid
import base64
import subprocess
from typing import Dict, Any, List, Optional, Tuple
from PIL import Image, ImageDraw, ImageStat
from app.config import settings
from app.services.image_to_video_service import image_to_video_service


class RecreationService:
    def __init__(self):
        self.base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        self.storage_dir = os.path.join(self.base_dir, "storage")
        self.recreation_dir = os.path.join(self.storage_dir, "assets", "recreation")
        self.thumbs_dir = os.path.join(self.recreation_dir, "thumbs")
        self.renders_dir = os.path.join(self.storage_dir, "renders")
        self.music_dir = os.path.join(self.storage_dir, "assets", "music")
        self.temp_dir = os.path.join(self.storage_dir, "temp")
        for d in (self.recreation_dir, self.thumbs_dir, self.renders_dir, self.temp_dir):
            os.makedirs(d, exist_ok=True)

    def _to_url(self, abs_path: str) -> str:
        rel = os.path.relpath(abs_path, self.storage_dir).replace("\\", "/")
        return f"/storage/{rel}"

    def _resolve_storage_path(self, url_or_path: str) -> str:
        if not url_or_path:
            return ""
        s = url_or_path.strip()
        if s.startswith("http://localhost:8000"):
            s = s.replace("http://localhost:8000", "")
        if s.startswith("/storage/"):
            rel = s[len("/storage/"):].replace("/", os.sep)
            return os.path.join(self.storage_dir, rel)
        return s

    def _infer_aspect_ratio(self, w: int, h: int) -> str:
        if w <= 0 or h <= 0:
            return "9:16"
        r = w / h
        if abs(r - (9 / 16)) < 0.18:
            return "9:16"
        if abs(r - 1.0) < 0.15:
            return "1:1"
        if abs(r - (4 / 5)) < 0.12:
            return "4:5"
        return "16:9" if r > 1.0 else "9:16"

    def probe_video(self, path: str) -> Dict[str, Any]:
        cmd = [
            "ffprobe", "-v", "quiet", "-print_format", "json",
            "-show_format", "-show_streams", os.path.abspath(path),
        ]
        res = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        info = json.loads(res.stdout or "{}")
        fmt = info.get("format") or {}
        streams = info.get("streams") or []

        v_stream = next((s for s in streams if s.get("codec_type") == "video"), {})
        a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

        width = int(v_stream.get("width") or 1080)
        height = int(v_stream.get("height") or 1920)
        duration = float(fmt.get("duration") or v_stream.get("duration") or 0.0)
        file_size = int(fmt.get("size") or os.path.getsize(path))

        return {
            "duration": round(max(0.5, duration), 2),
            "width": width,
            "height": height,
            "aspect_ratio": self._infer_aspect_ratio(width, height),
            "has_audio": a_stream is not None,
            "file_size": file_size,
        }

    def extract_thumbnail(self, video_path: str, timestamp: float = 0.5, prefix: str = "thumb") -> str:
        out_jpg = os.path.join(self.thumbs_dir, f"{prefix}_{uuid.uuid4().hex[:10]}.jpg")
        ts = max(0.0, timestamp)
        cmd = [
            "ffmpeg", "-y", "-ss", f"{ts:.2f}", "-i", os.path.abspath(video_path),
            "-vframes", "1", "-q:v", "3", out_jpg,
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        return out_jpg

    def _compute_frame_features(self, img_path: str) -> Dict[str, Any]:
        with Image.open(img_path) as im:
            rgb = im.convert("RGB").resize((96, 96))
            stat = ImageStat.Stat(rgb)
            r_mean, g_mean, b_mean = stat.mean
            brightness = round((0.299 * r_mean + 0.587 * g_mean + 0.114 * b_mean) / 255.0, 3)

            # 48-bin normalized RGB histogram (16 bins per channel)
            hist_raw = rgb.histogram()
            bins = []
            for ch in range(3):
                ch_hist = hist_raw[ch * 256:(ch + 1) * 256]
                for b in range(16):
                    bins.append(sum(ch_hist[b * 16:(b + 1) * 16]))
            norm = math.sqrt(sum(x * x for x in bins)) or 1.0
            hist_vec = [round(x / norm, 4) for x in bins]

            tags = []
            if brightness > 0.65:
                tags.append("bright")
            elif brightness < 0.35:
                tags.append("dark-moody")
            else:
                tags.append("balanced-lighting")

            if r_mean > b_mean + 20:
                tags.append("warm-tones")
            elif b_mean > r_mean + 20:
                tags.append("cool-tones")
            else:
                tags.append("neutral-tones")

            dom_hex = f"#{int(r_mean):02x}{int(g_mean):02x}{int(b_mean):02x}"
            return {
                "brightness": brightness,
                "dominant_color": dom_hex,
                "hist": hist_vec,
                "tags": tags,
            }

    def _hist_similarity(self, h1: List[float], h2: List[float]) -> float:
        if not h1 or not h2 or len(h1) != len(h2):
            return 0.5
        dot = sum(a * b for a, b in zip(h1, h2))
        return max(0.0, min(1.0, dot))

    def _vision_describe_frame(self, img_path: str, fallback_tags: List[str]) -> Dict[str, Any]:
        """
        Uses Groq Vision if GROQ_API_KEY is configured to describe the frame,
        detect visible text overlays, and extract semantic tags.
        Falls back cleanly to local visual feature descriptors when unconfigured.
        """
        api_key = getattr(settings, "GROQ_API_KEY", "") or os.getenv("GROQ_API_KEY", "")
        if api_key:
            try:
                with open(img_path, "rb") as f:
                    b64 = base64.b64encode(f.read()).decode("utf-8")
                import requests
                resp = requests.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json={
                        "model": "meta-llama/llama-4-scout-17b-16e-instruct",
                        "messages": [
                            {
                                "role": "user",
                                "content": [
                                    {
                                        "type": "text",
                                        "text": (
                                            "Analyze this video frame. Return strictly JSON with keys: "
                                            "description (short 1-sentence scene visual summary), "
                                            "tags (array of 3-5 lowercase visual keywords), "
                                            "text_overlay (any visible on-screen text, or empty string)."
                                        ),
                                    },
                                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                                ],
                            }
                        ],
                        "temperature": 0.2,
                        "max_tokens": 200,
                    },
                    timeout=12,
                )
                if resp.status_code == 200:
                    raw = resp.json()["choices"][0]["message"]["content"]
                    m = re.search(r"\{.*\}", raw, re.DOTALL)
                    if m:
                        parsed = json.loads(m.group(0))
                        return {
                            "description": str(parsed.get("description") or "").strip(),
                            "tags": list(set(fallback_tags + [str(t).lower() for t in (parsed.get("tags") or [])])),
                            "text_overlay": str(parsed.get("text_overlay") or "").strip(),
                        }
            except Exception as err:
                print(f"[RecreationService] Vision API fallback: {err}")

        tone_desc = ", ".join(fallback_tags).replace("-", " ")
        return {
            "description": f"Visual shot with {tone_desc}",
            "tags": fallback_tags,
            "text_overlay": "",
        }

    def analyse_reference_video(self, ref_path: str) -> Dict[str, Any]:
        meta = self.probe_video(ref_path)
        total_dur = meta["duration"]

        # 1. Real FFmpeg scene cut detection
        cuts: List[float] = [0.0]
        try:
            cmd = [
                "ffmpeg", "-i", os.path.abspath(ref_path),
                "-vf", "select='gt(scene,0.28)',showinfo",
                "-f", "null", "-",
            ]
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60)
            for match in re.finditer(r"pts_time:([0-9]+(?:\.[0-9]+)?)", res.stderr or ""):
                t = float(match.group(1))
                if t - cuts[-1] >= 1.2 and (total_dur - t) >= 1.0:
                    cuts.append(round(t, 2))
        except Exception as err:
            print(f"[RecreationService] Scene detect warning: {err}")

        # Ensure multi-scene timeline even for single-take or gentle-fade reels
        if len(cuts) < 2 and total_dur >= 4.0:
            num_beats = max(2, min(6, int(round(total_dur / 3.5))))
            step = total_dur / num_beats
            cuts = [round(i * step, 2) for i in range(num_beats)]

        boundaries = cuts + [total_dur]
        scenes: List[Dict[str, Any]] = []
        prev_brightness = None

        for idx in range(len(boundaries) - 1):
            start = round(boundaries[idx], 2)
            end = round(boundaries[idx + 1], 2)
            dur = round(max(0.8, end - start), 2)
            mid = start + dur / 2.0

            thumb_abs = self.extract_thumbnail(ref_path, timestamp=mid, prefix=f"ref_s{idx+1}")
            feats = self._compute_frame_features(thumb_abs)
            vision = self._vision_describe_frame(thumb_abs, feats["tags"])

            # Detect transition style based on brightness delta across scenes
            transition = "cut"
            if idx > 0 and prev_brightness is not None:
                if abs(feats["brightness"] - prev_brightness) > 0.22:
                    transition = "crossfade"
            prev_brightness = feats["brightness"]

            scenes.append({
                "id": f"scene_{idx + 1}",
                "index": idx + 1,
                "start": start,
                "end": end,
                "duration": dur,
                "transition": transition,
                "animation": "zoom_in" if idx % 2 == 0 else "none",
                "text_overlay": vision.get("text_overlay", ""),
                "text_position": "bottom",
                "description": vision.get("description", ""),
                "tags": vision.get("tags", feats["tags"]),
                "brightness": feats["brightness"],
                "dominant_color": feats["dominant_color"],
                "hist": feats["hist"],
                "thumbnail_url": self._to_url(thumb_abs),
            })

        return {
            "total_duration": total_dur,
            "width": meta["width"],
            "height": meta["height"],
            "aspect_ratio": meta["aspect_ratio"],
            "has_audio": meta["has_audio"],
            "scene_count": len(scenes),
            "scenes": scenes,
        }

    def analyse_user_clip(self, clip_path: str, filename: str) -> Dict[str, Any]:
        meta = self.probe_video(clip_path)
        mid = meta["duration"] / 2.0
        thumb_abs = self.extract_thumbnail(clip_path, timestamp=mid, prefix="clip")
        feats = self._compute_frame_features(thumb_abs)
        vision = self._vision_describe_frame(thumb_abs, feats["tags"])

        return {
            "id": f"clip_{uuid.uuid4().hex[:8]}",
            "filename": filename,
            "url": self._to_url(clip_path),
            "thumbnail_url": self._to_url(thumb_abs),
            "duration": meta["duration"],
            "width": meta["width"],
            "height": meta["height"],
            "aspect_ratio": meta["aspect_ratio"],
            "has_audio": meta["has_audio"],
            "file_size": meta["file_size"],
            "brightness": feats["brightness"],
            "dominant_color": feats["dominant_color"],
            "hist": feats["hist"],
            "tags": vision["tags"],
            "description": vision["description"],
        }

    def match_clips_to_scenes(
        self,
        analysis: Dict[str, Any],
        user_clips: List[Dict[str, Any]],
    ) -> Tuple[List[Dict[str, Any]], List[str]]:
        scenes = (analysis or {}).get("scenes") or []
        timeline: List[Dict[str, Any]] = []
        warnings: List[str] = []
        used_clip_ids = set()

        for sc in scenes:
            best_clip = None
            best_score = -1.0

            for clip in user_clips:
                hist_sim = self._hist_similarity(sc.get("hist") or [], clip.get("hist") or [])
                bright_sim = 1.0 - min(1.0, abs((sc.get("brightness") or 0.5) - (clip.get("brightness") or 0.5)))

                sc_tags = set(sc.get("tags") or [])
                cl_tags = set(clip.get("tags") or [])
                tag_sim = (len(sc_tags & cl_tags) / max(1, len(sc_tags | cl_tags))) if (sc_tags or cl_tags) else 0.5

                dur_ratio = min(1.0, (clip.get("duration") or 1.0) / max(0.5, sc.get("duration") or 1.0))
                score = (0.50 * hist_sim) + (0.20 * bright_sim) + (0.20 * tag_sim) + (0.10 * dur_ratio)

                # Prefer unused clips first so every scene gets fresh footage when available
                if clip["id"] in used_clip_ids:
                    score -= 0.15

                if score > best_score:
                    best_score = score
                    best_clip = clip

            # Notify user if no suitable clip exists instead of silently inserting poor footage
            if not user_clips or best_clip is None or best_score < 0.35:
                reason = (
                    "No user clips uploaded yet."
                    if not user_clips
                    else f"No suitable clip found for Scene {sc['index']} (best similarity {max(0.0, best_score):.0%}). Upload more footage or assign a clip manually."
                )
                warnings.append(reason)
                timeline.append({
                    "scene_id": sc["id"],
                    "scene_index": sc["index"],
                    "start": sc["start"],
                    "end": sc["end"],
                    "duration": sc["duration"],
                    "transition": sc.get("transition", "cut"),
                    "animation": sc.get("animation", "none"),
                    "text_overlay": sc.get("text_overlay", ""),
                    "text_position": sc.get("text_position", "bottom"),
                    "matched_clip_id": None,
                    "match_score": round(max(0.0, best_score), 2),
                    "match_reason": "",
                    "clip_trim_start": 0.0,
                    "clip_trim_end": sc["duration"],
                    "unavailable_reason": reason,
                })
            else:
                used_clip_ids.add(best_clip["id"])
                trim_end = round(min(best_clip["duration"], sc["duration"]), 2)
                timeline.append({
                    "scene_id": sc["id"],
                    "scene_index": sc["index"],
                    "start": sc["start"],
                    "end": sc["end"],
                    "duration": sc["duration"],
                    "transition": sc.get("transition", "cut"),
                    "animation": sc.get("animation", "none"),
                    "text_overlay": sc.get("text_overlay", ""),
                    "text_position": sc.get("text_position", "bottom"),
                    "matched_clip_id": best_clip["id"],
                    "match_score": round(min(0.99, max(0.35, best_score)), 2),
                    "match_reason": f"Matched visual tone & lighting ({best_clip.get('filename', 'clip')})",
                    "clip_trim_start": 0.0,
                    "clip_trim_end": trim_end,
                    "unavailable_reason": None,
                })

        return timeline, warnings

    def render_recreated_video(
        self,
        reference_video: Dict[str, Any],
        user_clips: List[Dict[str, Any]],
        timeline: List[Dict[str, Any]],
        settings_dict: Dict[str, Any],
    ) -> Tuple[str, float]:
        aspect_ratio = (settings_dict or {}).get("aspect_ratio", "9:16")
        if aspect_ratio == "16:9":
            w, h = 1280, 720
        elif aspect_ratio == "1:1":
            w, h = 720, 720
        else:
            w, h = 720, 1280

        clip_map = {c["id"]: c for c in (user_clips or [])}
        valid_items = [item for item in (timeline or []) if item.get("matched_clip_id") in clip_map]
        if not valid_items:
            raise ValueError("No matched clips available in the timeline. Please assign at least one clip before exporting.")

        seg_paths: List[str] = []
        overlay_paths: List[str] = []
        concat_list = os.path.join(self.temp_dir, f"recreate_concat_{uuid.uuid4().hex[:8]}.txt")
        total_duration = 0.0

        try:
            for idx, item in enumerate(valid_items):
                clip = clip_map[item["matched_clip_id"]]
                clip_abs = self._resolve_storage_path(clip["url"])
                if not os.path.exists(clip_abs):
                    raise FileNotFoundError(f"Clip file missing: {clip.get('filename')}")

                trim_start = max(0.0, float(item.get("clip_trim_start", 0.0)))
                target_dur = max(0.8, float(item.get("duration", 3.0)))
                total_duration += target_dur

                # Build normalized video filter with adaptive aspect-ratio crop
                vf_parts = [
                    f"scale={w}:{h}:force_original_aspect_ratio=increase",
                    f"crop={w}:{h}",
                    "setsar=1",
                    "fps=25",
                ]
                if item.get("animation") == "zoom_in":
                    vf_parts.append(f"zoompan=z='min(zoom+0.0015,1.12)':d=1:s={w}x{h}:fps=25")
                if item.get("transition") in ("crossfade", "fade_black"):
                    vf_parts.append("fade=t=in:st=0:d=0.35")
                    vf_parts.append(f"fade=t=out:st={max(0.4, target_dur - 0.35):.2f}:d=0.35")

                seg_out = os.path.join(self.temp_dir, f"seg_{idx}_{uuid.uuid4().hex[:6]}.mp4")
                text_ov = (item.get("text_overlay") or "").strip()
                ov_png = None
                if text_ov:
                    ov_png = image_to_video_service.create_subtitle_overlay_image(
                        headline="",
                        text=text_ov,
                        width=w,
                        height=h,
                        font_name="Inter",
                        font_size=max(22, int(min(w, h) * 0.048)),
                        font_color="#FFFFFF",
                        bg_style="translucent",
                        position=item.get("text_position", "bottom"),
                        aspect_ratio=aspect_ratio,
                    )
                    if ov_png:
                        overlay_paths.append(ov_png)

                vf_str = ",".join(vf_parts)
                if ov_png and os.path.exists(ov_png):
                    cmd = [
                        "ffmpeg", "-y",
                        "-stream_loop", "-1", "-ss", f"{trim_start:.2f}", "-i", os.path.abspath(clip_abs),
                        "-loop", "1", "-i", os.path.abspath(ov_png),
                        "-filter_complex", f"[0:v]{vf_str}[base];[1:v]format=rgba[ov];[base][ov]overlay=0:0,format=yuv420p[v]",
                        "-map", "[v]",
                        "-t", f"{target_dur:.2f}",
                        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an",
                        seg_out,
                    ]
                else:
                    cmd = [
                        "ffmpeg", "-y",
                        "-stream_loop", "-1", "-ss", f"{trim_start:.2f}", "-i", os.path.abspath(clip_abs),
                        "-vf", f"{vf_str},format=yuv420p",
                        "-t", f"{target_dur:.2f}",
                        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an",
                        seg_out,
                    ]

                subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                seg_paths.append(seg_out)

            with open(concat_list, "w", encoding="utf-8") as cf:
                for sp in seg_paths:
                    cf.write(f"file '{os.path.abspath(sp).replace(chr(92), '/')}'\n")

            merged_video = os.path.join(self.temp_dir, f"merged_{uuid.uuid4().hex[:8]}.mp4")
            subprocess.run(
                [
                    "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", concat_list,
                    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an",
                    merged_video,
                ],
                check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            )
            seg_paths.append(merged_video)

            # Audio preservation / replacement
            keep_ref_audio = (settings_dict or {}).get("keep_original_audio", True)
            music_track = (settings_dict or {}).get("music_track", "none")
            ref_abs = self._resolve_storage_path((reference_video or {}).get("url", ""))
            music_abs = os.path.join(self.music_dir, f"{music_track}.mp3") if music_track and music_track != "none" else ""
            has_music = bool(music_abs and os.path.exists(music_abs))

            # Extract clean PCM WAV from reference video so audio always muxes reliably regardless of container/VFR
            ref_wav = os.path.join(self.temp_dir, f"ref_audio_{uuid.uuid4().hex[:8]}.wav")
            ref_has_audio = False
            if keep_ref_audio and ref_abs and os.path.exists(ref_abs):
                try:
                    probe_a = self.probe_video(ref_abs)
                    if probe_a.get("has_audio"):
                        subprocess.run(
                            [
                                "ffmpeg", "-y", "-i", os.path.abspath(ref_abs),
                                "-vn", "-acodec", "pcm_s16le", "-ar", "44100", "-ac", "2",
                                ref_wav,
                            ],
                            check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                        )
                        if os.path.exists(ref_wav) and os.path.getsize(ref_wav) > 1024:
                            ref_has_audio = True
                            seg_paths.append(ref_wav)
                except Exception as audio_err:
                    print(f"[RecreationService] Reference audio extract warning: {audio_err}")

            out_name = f"recreate_{uuid.uuid4().hex[:10]}.mp4"
            out_mp4 = os.path.join(self.renders_dir, out_name)

            audio_cmd = ["ffmpeg", "-y", "-i", os.path.abspath(merged_video)]
            if keep_ref_audio and ref_has_audio and has_music:
                audio_cmd.extend(["-stream_loop", "-1", "-i", os.path.abspath(ref_wav), "-stream_loop", "-1", "-i", os.path.abspath(music_abs)])
                fc = f"[1:a]aresample=async=1:first_pts=0,apad=whole_dur={total_duration:.2f},volume=0.95[ra];[2:a]volume=0.30[ma];[ra][ma]amix=inputs=2:duration=first[a]"
                map_args = ["-filter_complex", fc, "-map", "0:v", "-map", "[a]"]
            elif keep_ref_audio and ref_has_audio:
                audio_cmd.extend(["-stream_loop", "-1", "-i", os.path.abspath(ref_wav)])
                fc = f"[1:a]aresample=async=1:first_pts=0,apad=whole_dur={total_duration:.2f}[a]"
                map_args = ["-filter_complex", fc, "-map", "0:v", "-map", "[a]"]
            elif has_music:
                audio_cmd.extend(["-stream_loop", "-1", "-i", os.path.abspath(music_abs)])
                map_args = ["-map", "0:v", "-map", "1:a"]
            else:
                audio_cmd.extend(["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"])
                map_args = ["-map", "0:v", "-map", "1:a"]

            audio_cmd.extend(map_args + [
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-t", f"{total_duration:.2f}", "-movflags", "+faststart",
                out_mp4,
            ])
            subprocess.run(audio_cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            return out_mp4, round(total_duration, 2)
        finally:
            for p in seg_paths + overlay_paths + [concat_list]:
                if os.path.exists(p):
                    try:
                        os.remove(p)
                    except Exception:
                        pass


recreation_service = RecreationService()

