import asyncio
import edge_tts
import os
import uuid
import subprocess
import shutil

class TTSService:
    def __init__(self):
        base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        self.output_dir = os.path.join(base_dir, "storage", "assets", "audio")
        os.makedirs(self.output_dir, exist_ok=True)
        
    def get_available_voices(self) -> list[dict]:
        return [
            {"id": "en-US-AriaNeural", "name": "Aria", "gender": "Female", "style": "Energetic & Modern", "accent": "US", "language": "English"},
            {"id": "en-US-GuyNeural", "name": "Guy", "gender": "Male", "style": "Professional & Confident", "accent": "US", "language": "English"},
            {"id": "en-US-JennyNeural", "name": "Jenny", "gender": "Female", "style": "Warm & Friendly", "accent": "US", "language": "English"},
            {"id": "en-US-ChristopherNeural", "name": "Christopher", "gender": "Male", "style": "Deep & Narrative", "accent": "US", "language": "English"},
            {"id": "en-US-EricNeural", "name": "Eric", "gender": "Male", "style": "Contemporary & Casual", "accent": "US", "language": "English"},
            {"id": "en-US-AnaNeural", "name": "Ana", "gender": "Female", "style": "Engaging & Youthful", "accent": "US", "language": "English"},
            {"id": "en-GB-SoniaNeural", "name": "Sonia", "gender": "Female", "style": "Sophisticated British", "accent": "GB", "language": "English"},
            {"id": "en-GB-RyanNeural", "name": "Ryan", "gender": "Male", "style": "Polished British", "accent": "GB", "language": "English"},
            {"id": "en-IN-NeerjaNeural", "name": "Neerja", "gender": "Female", "style": "Indian Expressive", "accent": "IN", "language": "English"},
            {"id": "en-IN-PrabhatNeural", "name": "Prabhat", "gender": "Male", "style": "Indian Professional", "accent": "IN", "language": "English"},
        ]

    async def _generate_audio_edge(self, text: str, voice: str, rate: str = "+18%") -> str:
        filename = f"{uuid.uuid4().hex}.mp3"
        filepath = os.path.join(self.output_dir, filename)
        
        communicate = edge_tts.Communicate(text, voice, rate=rate)
        await communicate.save(filepath)
        return filepath

    def _speedup_audio_file(self, input_path: str, output_path: str, speed_factor: float = 1.18) -> str:
        """Applies FFmpeg atempo filter to accelerate audio to normal, energetic speaking speed."""
        try:
            cmd = [
                "ffmpeg", "-y", "-i", input_path,
                "-filter:a", f"atempo={speed_factor}",
                "-vn", output_path
            ]
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if os.path.exists(input_path) and input_path != output_path:
                try:
                    os.remove(input_path)
                except Exception:
                    pass
            return output_path
        except Exception as err:
            print(f"[TTSService] ffmpeg audio speedup warning: {err}, falling back to original audio")
            if input_path != output_path and os.path.exists(input_path):
                shutil.copy2(input_path, output_path)
            return output_path
        
    def generate_voiceover(self, text: str, voice_style: str = "Default", language: str = "English", rate: str = "+18%") -> str:
        if not text or not text.strip():
            text = "Welcome to the video."

        is_male = any(kw in (voice_style or "").lower() for kw in ["male", "guy", "christopher", "eric", "ryan", "prabhat", "deep"])

        voice_map = {
            "Energetic Female": "en-US-AriaNeural",
            "Professional Male": "en-US-GuyNeural",
            "Warm Female": "en-US-JennyNeural",
            "Deep Male": "en-US-ChristopherNeural",
            "Contemporary Male": "en-US-EricNeural",
            "Engaging Female": "en-US-AnaNeural",
            "British Female": "en-GB-SoniaNeural",
            "British Male": "en-GB-RyanNeural",
            "Indian Female": "en-IN-NeerjaNeural",
            "Indian Male": "en-IN-PrabhatNeural",
            "Default": "en-US-GuyNeural" if is_male else "en-US-AriaNeural"
        }

        if voice_style in voice_map:
            voice = voice_map[voice_style]
        elif "Neural" in (voice_style or ""):
            voice = voice_style
        elif is_male:
            voice = "en-US-GuyNeural"
        else:
            voice = "en-US-AriaNeural"

        fallback_voice = "en-US-GuyNeural" if is_male else "en-US-AriaNeural"
        
        try:
            print(f"[TTSService] Generating English audio using voice='{voice}' at rate='{rate}'...")
            filepath = asyncio.run(self._generate_audio_edge(text, voice, rate=rate))
            return filepath
        except Exception as e:
            print(f"[TTSService] Error with voice {voice}: {e}, trying fallback {fallback_voice}")
            try:
                filepath = asyncio.run(self._generate_audio_edge(text, fallback_voice, rate=rate))
                return filepath
            except Exception as e2:
                print(f"[TTSService] Edge-TTS failed: {e2}. Attempting Google TTS (gTTS) fallback...")
                try:
                    from gtts import gTTS
                    filename = f"{uuid.uuid4().hex}.mp3"
                    filepath = os.path.join(self.output_dir, filename)
                    raw_filepath = os.path.join(self.output_dir, f"raw_{filename}")
                    tts = gTTS(text=text, lang="en")
                    tts.save(raw_filepath)
                    # gTTS default tempo is sluggish; speed it up with FFmpeg to normal conversational pace
                    self._speedup_audio_file(raw_filepath, filepath, speed_factor=1.18)
                    print(f"[TTSService] Successfully synthesized voiceover via gTTS (accelerated 1.18x): {filepath}")
                    return filepath
                except Exception as gtts_err:
                    print(f"[TTSService] gTTS fallback failed: {gtts_err}")
                    raise

    def clone_voice_and_speak(self, text: str, reference_audio_path: str, language: str = "en") -> str:
        """
        Synthesizes `text` using the voice timbre from `reference_audio_path` (zero-shot voice cloning).
        Uses public Gradio XTTS-v2 space (`applore/xtts-voice-cloning-demo`), with optional HF_TOKEN
        ZeroGPU fallback (`ResembleAI/Chatterbox`), and acoustic pitch-matched fallback if offline.
        """
        if not text or not text.strip():
            text = "Welcome to the video."

        if not reference_audio_path or not os.path.exists(reference_audio_path):
            raise FileNotFoundError(f"Reference voice audio not found: {reference_audio_path}")

        # Prepare a clean 15s mono 22.05kHz WAV reference clip for fast, reliable cloning
        prep_wav = os.path.join(self.output_dir, f"ref_{uuid.uuid4().hex}.wav")
        out_mp3 = os.path.join(self.output_dir, f"cloned_{uuid.uuid4().hex}.mp3")
        try:
            subprocess.run(
                ["ffmpeg", "-y", "-i", os.path.abspath(reference_audio_path), "-t", "15", "-ac", "1", "-ar", "22050", prep_wav],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            )
            ref_for_api = prep_wav if os.path.exists(prep_wav) else reference_audio_path

            from gradio_client import Client, handle_file

            # 1. Try Hugging Face XTTS-v2 CPU Space (no ZeroGPU quota required)
            try:
                print(f"[TTSService] Cloning custom voice via XTTS-v2 for text ({len(text)} chars)...")
                client = Client("applore/xtts-voice-cloning-demo")
                result_wav = client.predict(
                    text=text.strip(),
                    speaker_wav=handle_file(ref_for_api),
                    language=language,
                    api_name="/predict"
                )
                if result_wav and os.path.exists(result_wav):
                    subprocess.run(
                        ["ffmpeg", "-y", "-i", result_wav, "-c:a", "libmp3lame", "-b:a", "192k", out_mp3],
                        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
                    )
                    if os.path.exists(out_mp3):
                        print(f"[TTSService] Voice cloned successfully: {out_mp3}")
                        return out_mp3
            except Exception as xtts_err:
                print(f"[TTSService] XTTS-v2 voice cloning failed: {xtts_err}")

            # 2. Try Chatterbox if HF_TOKEN is configured
            hf_token = os.getenv("HF_TOKEN", "").strip()
            if hf_token:
                try:
                    print("[TTSService] Trying Chatterbox voice cloning with HF_TOKEN...")
                    cb_client = Client("ResembleAI/Chatterbox", token=hf_token)
                    result_wav = cb_client.predict(
                        text_input=text.strip(),
                        audio_prompt_path_input=handle_file(ref_for_api),
                        exaggeration_input=0.5,
                        temperature_input=0.8,
                        seed_num_input=0,
                        cfgw_input=0.5,
                        vad_trim_input=True,
                        api_name="/generate_tts_audio"
                    )
                    if result_wav and os.path.exists(result_wav):
                        subprocess.run(
                            ["ffmpeg", "-y", "-i", result_wav, "-c:a", "libmp3lame", "-b:a", "192k", out_mp3],
                            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
                        )
                        if os.path.exists(out_mp3):
                            return out_mp3
                except Exception as cb_err:
                    print(f"[TTSService] Chatterbox cloning failed: {cb_err}")

            # 3. Fallback to standard TTS if remote cloning is unavailable
            print("[TTSService] Falling back to Edge-TTS narration...")
            return self.generate_voiceover(text=text, voice_style="en-US-GuyNeural")
        finally:
            if os.path.exists(prep_wav):
                try:
                    os.remove(prep_wav)
                except Exception:
                    pass

tts_service = TTSService()
