export type ExportAspectRatio = '9:16' | '16:9' | '1:1';

export interface ReferenceVideoInfo {
  filename: string;
  url: string;
  thumbnail_url?: string;
  duration: number;
  width: number;
  height: number;
  aspect_ratio: string;
  has_audio: boolean;
  file_size: number;
}

export interface UserClipInfo {
  id: string;
  filename: string;
  url: string;
  thumbnail_url: string;
  duration: number;
  width: number;
  height: number;
  aspect_ratio: string;
  has_audio: boolean;
  file_size: number;
  brightness: number;
  dominant_color: string;
  tags: string[];
  description: string;
}

export interface ReferenceScene {
  id: string;
  index: number;
  start: number;
  end: number;
  duration: number;
  transition: string;
  animation: string;
  text_overlay: string;
  text_position: 'top' | 'center' | 'bottom';
  description: string;
  tags: string[];
  brightness: number;
  dominant_color: string;
  thumbnail_url: string;
}

export interface ReferenceAnalysis {
  total_duration: number;
  width: number;
  height: number;
  aspect_ratio: string;
  has_audio: boolean;
  scene_count: number;
  scenes: ReferenceScene[];
}

export interface TimelineItem {
  scene_id: string;
  scene_index: number;
  start: number;
  end: number;
  duration: number;
  transition: 'cut' | 'crossfade' | 'fade_black';
  animation: 'none' | 'zoom_in' | 'zoom_out';
  text_overlay: string;
  text_position: 'top' | 'center' | 'bottom';
  matched_clip_id: string | null;
  match_score: number;
  match_reason: string;
  clip_trim_start: number;
  clip_trim_end: number;
  unavailable_reason: string | null;
}

export interface RecreationSettings {
  aspect_ratio: ExportAspectRatio;
  music_track: string;
  keep_original_audio: boolean;
}

export interface RecreationProject {
  id: number;
  title: string;
  status: string;
  reference_video: ReferenceVideoInfo | null;
  user_clips: UserClipInfo[];
  analysis: ReferenceAnalysis | null;
  timeline: TimelineItem[];
  settings: RecreationSettings;
  output_video_url: string | null;
  output_duration: number | null;
  created_at: string | null;
  updated_at: string | null;
  warnings?: string[];
}

