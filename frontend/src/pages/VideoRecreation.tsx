import React, { useEffect, useState } from 'react';
import {
  Clapperboard,
  Upload,
  Film,
  Sparkles,
  Wand2,
  Sliders,
  Download,
  Play,
  Trash2,
  Plus,
  Undo2,
  Redo2,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  GripVertical,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  FolderOpen,
  Eye,
  X,
  Music,
  Volume2,
  Monitor,
  Smartphone,
  Square,
  Save,
} from 'lucide-react';
import { recreationApi } from '../services/api';
import type {
  ExportAspectRatio,
  RecreationProject,
  RecreationSettings,
  TimelineItem,
  UserClipInfo,
} from '../types/recreation';

const API_BASE = 'http://localhost:8000';

const MUSIC_OPTIONS = [
  { value: 'none', label: 'No Extra Music' },
  { value: 'upbeat_modern', label: 'Upbeat Modern' },
  { value: 'corporate_inspire', label: 'Corporate Inspire' },
  { value: 'ambient_calm', label: 'Ambient Calm' },
  { value: 'cinematic_deep', label: 'Cinematic Deep' },
];

const STEPS = [
  { id: 1, label: 'Reference Video' },
  { id: 2, label: 'Analyse' },
  { id: 3, label: 'Your Clips' },
  { id: 4, label: 'AI Match' },
  { id: 5, label: 'Customize' },
  { id: 6, label: 'Export' },
];

export default function VideoRecreation() {
  const [activeTab, setActiveTab] = useState<'studio' | 'creations'>('studio');
  const [projects, setProjects] = useState<RecreationProject[]>([]);
  const [project, setProject] = useState<RecreationProject | null>(null);
  const [currentStep, setCurrentStep] = useState<number>(1);

  const [isLoading, setIsLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [previewClip, setPreviewClip] = useState<UserClipInfo | null>(null);
  const [previewCreation, setPreviewCreation] = useState<RecreationProject | null>(null);
  const [draggedSlotIdx, setDraggedSlotIdx] = useState<number | null>(null);
  const [dragOverSlotIdx, setDragOverSlotIdx] = useState<number | null>(null);

  // Undo / Redo stacks for timeline edits
  const [undoStack, setUndoStack] = useState<TimelineItem[][]>([]);
  const [redoStack, setRedoStack] = useState<TimelineItem[][]>([]);

  const loadProjects = async () => {
    setIsLoading(true);
    try {
      const list: RecreationProject[] = await recreationApi.list();
      setProjects(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to load recreation projects.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const ensureProject = async (): Promise<RecreationProject> => {
    if (project) return project;
    const created: RecreationProject = await recreationApi.create('My AI Video Recreation');
    setProject(created);
    setProjects((prev) => [created, ...prev]);
    return created;
  };

  const syncProjectState = (updated: RecreationProject) => {
    setProject(updated);
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      return exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev];
    });
  };

  const handleNewProject = async () => {
    setErrorMsg(null);
    setWarnings([]);
    setUndoStack([]);
    setRedoStack([]);
    setBusyAction('Creating new project...');
    try {
      const created: RecreationProject = await recreationApi.create(`Recreation #${projects.length + 1}`);
      syncProjectState(created);
      setCurrentStep(1);
      setActiveTab('studio');
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Could not create project.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadReference = async (file: File) => {
    setErrorMsg(null);
    setBusyAction('Uploading & inspecting reference video...');
    try {
      const p = await ensureProject();
      const updated = await recreationApi.uploadReference(p.id, file);
      syncProjectState(updated);
      setUndoStack([]);
      setRedoStack([]);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to upload reference video.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadClips = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setBusyAction(`Uploading & analysing ${files.length} clip(s)...`);
    try {
      const p = await ensureProject();
      const updated = await recreationApi.uploadClips(p.id, Array.from(files));
      syncProjectState(updated);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to upload user clips.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveClip = async (clipId: string) => {
    if (!project) return;
    setErrorMsg(null);
    setBusyAction('Removing clip...');
    try {
      const updated = await recreationApi.removeClip(project.id, clipId);
      syncProjectState(updated);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to remove clip.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnalyseReference = async () => {
    if (!project?.reference_video) {
      setErrorMsg('Upload a reference video in Step 1 first.');
      return;
    }
    setErrorMsg(null);
    setBusyAction('Detecting scenes, transitions, audio & visual structure...');
    try {
      const updated = await recreationApi.analyse(project.id);
      syncProjectState(updated);
      setUndoStack([]);
      setRedoStack([]);
      setCurrentStep(2);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Reference analysis failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMatchClips = async () => {
    if (!project?.analysis) {
      setErrorMsg('Please analyse the reference video first.');
      return;
    }
    setErrorMsg(null);
    setBusyAction('Matching your clips to reference scenes...');
    try {
      const updated: RecreationProject = await recreationApi.matchClips(project.id);
      syncProjectState(updated);
      setWarnings(updated.warnings || []);
      setUndoStack([]);
      setRedoStack([]);
      setCurrentStep(4);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Clip matching failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const updateTimelineWithHistory = (nextTimeline: TimelineItem[]) => {
    if (!project) return;
    setUndoStack((prev) => [...prev.slice(-24), project.timeline]);
    setRedoStack([]);
    setProject({ ...project, timeline: nextTimeline });
  };

  const handleUndo = () => {
    if (!project || undoStack.length === 0) return;
    const prevTimeline = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, project.timeline]);
    setProject({ ...project, timeline: prevTimeline });
  };

  const handleRedo = () => {
    if (!project || redoStack.length === 0) return;
    const nextTimeline = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, project.timeline]);
    setProject({ ...project, timeline: nextTimeline });
  };

  const updateTimelineItem = (index: number, patch: Partial<TimelineItem>) => {
    if (!project) return;
    const next = project.timeline.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item
    );
    updateTimelineWithHistory(next);
  };

  const swapUserClipsBetweenSlots = (fromIdx: number, toIdx: number) => {
    if (!project || fromIdx === toIdx) return;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= project.timeline.length || toIdx >= project.timeline.length) return;
    const next = [...project.timeline];
    const a = next[fromIdx];
    const b = next[toIdx];
    const clipA = project.user_clips.find((c) => c.id === a.matched_clip_id);
    const clipB = project.user_clips.find((c) => c.id === b.matched_clip_id);

    next[fromIdx] = {
      ...a,
      matched_clip_id: b.matched_clip_id,
      match_score: b.match_score,
      match_reason: b.match_reason,
      clip_trim_start: b.clip_trim_start,
      clip_trim_end: clipB ? Number(Math.min(clipB.duration, a.duration).toFixed(2)) : a.duration,
      unavailable_reason: b.unavailable_reason,
    };
    next[toIdx] = {
      ...b,
      matched_clip_id: a.matched_clip_id,
      match_score: a.match_score,
      match_reason: a.match_reason,
      clip_trim_start: a.clip_trim_start,
      clip_trim_end: clipA ? Number(Math.min(clipA.duration, b.duration).toFixed(2)) : b.duration,
      unavailable_reason: a.unavailable_reason,
    };
    updateTimelineWithHistory(next);
  };

  const moveTimelineItem = (index: number, dir: -1 | 1) => {
    swapUserClipsBetweenSlots(index, index + dir);
  };

  const updateSettings = (patch: Partial<RecreationSettings>) => {
    if (!project) return;
    setProject({
      ...project,
      settings: { ...project.settings, ...patch },
    });
  };

  const handleSaveProject = async () => {
    if (!project) return;
    setErrorMsg(null);
    setBusyAction('Saving timeline & settings...');
    try {
      const updated = await recreationApi.update(project.id, {
        title: project.title,
        timeline: project.timeline,
        settings: project.settings as unknown as Record<string, unknown>,
      });
      syncProjectState(updated);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to save changes.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRenderExport = async () => {
    if (!project) return;
    setErrorMsg(null);
    setBusyAction('Rendering recreated MP4 with FFmpeg (preserving audio, overlays & transitions)...');
    try {
      // Persist latest edits before rendering
      await recreationApi.update(project.id, {
        title: project.title,
        timeline: project.timeline,
        settings: project.settings as unknown as Record<string, unknown>,
      });
      const updated = await recreationApi.render(project.id);
      syncProjectState(updated);
      setCurrentStep(6);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Video export failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteCreation = async (id: number) => {
    try {
      await recreationApi.remove(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (project?.id === id) {
        setProject(null);
        setCurrentStep(1);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to delete creation.');
    }
  };

  const handleContinueEditing = (p: RecreationProject) => {
    setProject(p);
    setUndoStack([]);
    setRedoStack([]);
    setWarnings([]);
    setActiveTab('studio');
    if (p.output_video_url) setCurrentStep(6);
    else if (p.timeline?.some((t) => t.matched_clip_id)) setCurrentStep(5);
    else if (p.analysis && (p.user_clips?.length || 0) > 0) setCurrentStep(3);
    else if (p.analysis) setCurrentStep(2);
    else setCurrentStep(1);
  };

  const formatBytes = (bytes: number) => {
    if (!bytes) return '0 MB';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Clapperboard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                AI Video Recreation
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Recreate any reference reel or video using your own clips—preserving pacing, transitions, overlays, and audio.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="bg-white border border-slate-200 p-1 rounded-xl flex items-center gap-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${activeTab === 'studio'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
                }`}
            >
              Recreation Studio
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('creations')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'creations'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
                }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>My Creations ({projects.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleNewProject}
            className="px-4 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Project</span>
          </button>
        </div>
      </div>

      {/* Global Error / Busy Banners */}
      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {busyAction && (
        <div className="p-4 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-xl text-xs font-bold flex items-center gap-3 shadow-2xs">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
          <span>{busyAction}</span>
        </div>
      )}

      {activeTab === 'creations' ? (
        /* MY CREATIONS TAB */
        <div className="space-y-4">
          {isLoading ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
              <span>Loading your creations...</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
              <Clapperboard className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-800">No recreations yet</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Start a new AI Video Recreation project by uploading a reference reel and your raw clips.
              </p>
              <button
                type="button"
                onClick={handleNewProject}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Start First Recreation
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {projects.map((item) => (
                <div key={item.id} className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs flex flex-col">
                  <div className="aspect-video bg-slate-900 relative flex items-center justify-center overflow-hidden">
                    {item.output_video_url ? (
                      <video
                        src={`${API_BASE}${item.output_video_url}`}
                        className="w-full h-full object-contain"
                        controls
                      />
                    ) : item.reference_video?.thumbnail_url ? (
                      <img
                        src={`${API_BASE}${item.reference_video.thumbnail_url}`}
                        alt={item.title}
                        className="w-full h-full object-cover opacity-80"
                      />
                    ) : (
                      <Film className="w-8 h-8 text-slate-600" />
                    )}
                    <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/90 text-slate-800 shadow-2xs">
                      {item.status}
                    </span>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-sm text-slate-900 truncate">{item.title}</h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Ratio: {item.settings?.aspect_ratio || '9:16'} • Clips: {item.user_clips?.length || 0}
                        {item.output_duration ? ` • ${item.output_duration}s` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleContinueEditing(item)}
                        className="flex-1 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        Continue Editing
                      </button>
                      {item.output_video_url && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewCreation(item)}
                            className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                            title="Preview"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <a
                            href={`${API_BASE}${item.output_video_url}`}
                            download
                            target="_blank"
                            rel="noreferrer"
                            className="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg"
                            title="Download MP4"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteCreation(item.id)}
                        className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* RECREATION STUDIO (6-STEP WORKFLOW) */
        <div className="space-y-6">
          {/* Project Title + 6-Step Stepper */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Project:</span>
                <input
                  type="text"
                  value={project?.title || 'My AI Video Recreation'}
                  onChange={(e) => project && setProject({ ...project, title: e.target.value })}
                  disabled={!project}
                  className="text-sm font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 w-full max-w-sm disabled:opacity-60"
                />
              </div>
              {project && (
                <button
                  type="button"
                  onClick={handleSaveProject}
                  disabled={!!busyAction}
                  className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Progress</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {STEPS.map((st) => {
                const active = currentStep === st.id;
                const done =
                  (st.id === 1 && !!project?.reference_video) ||
                  (st.id === 2 && !!project?.analysis) ||
                  (st.id === 3 && (project?.user_clips?.length || 0) > 0) ||
                  (st.id === 4 && (project?.timeline?.some((t) => t.matched_clip_id) || false)) ||
                  (st.id === 5 && (project?.timeline?.length || 0) > 0) ||
                  (st.id === 6 && !!project?.output_video_url);

                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setCurrentStep(st.id)}
                    className={`px-3 py-2.5 rounded-xl text-left border transition-all cursor-pointer ${active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : done
                          ? 'bg-emerald-50/70 text-emerald-900 border-emerald-200 hover:bg-emerald-100/70'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-80">
                      <span>Step {st.id}</span>
                      {done && !active && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                    </div>
                    <div className="text-xs font-bold mt-0.5 truncate">{st.label}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* STEP 1: UPLOAD REFERENCE VIDEO */}
          {currentStep === 1 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Step 1: Upload Reference Video</h3>
                  <p className="text-xs text-slate-500">
                    Upload the ready-made video or Instagram Reel whose editing style, pacing, and structure you want to recreate.
                  </p>
                </div>
              </div>

              {!project?.reference_video ? (
                <label className="border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50/70 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 cursor-pointer transition-colors">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-bold text-slate-800">Click to upload reference video</p>
                    <p className="text-xs text-slate-500 mt-1">Supports MP4, MOV, WebM, MKV, AVI</p>
                  </div>
                  <input
                    type="file"
                    accept="video/*,.mp4,.mov,.webm,.mkv,.avi"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleUploadReference(e.target.files[0]);
                    }}
                  />
                </label>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-6 bg-slate-950 rounded-2xl overflow-hidden flex items-center justify-center max-h-[420px]">
                    <video
                      src={`${API_BASE}${project.reference_video.url}`}
                      controls
                      className="max-h-[420px] w-auto"
                    />
                  </div>
                  <div className="lg:col-span-6 space-y-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Reference Blueprint Info</h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-slate-400 block">File Name</span>
                          <span className="font-bold text-slate-800 truncate block">{project.reference_video.filename}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Duration</span>
                          <span className="font-bold text-slate-800">{project.reference_video.duration}s</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Resolution</span>
                          <span className="font-bold text-slate-800">
                            {project.reference_video.width} × {project.reference_video.height}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Aspect Ratio</span>
                          <span className="font-bold text-indigo-700">{project.reference_video.aspect_ratio}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Original Audio</span>
                          <span className="font-bold text-slate-800">
                            {project.reference_video.has_audio ? 'Detected (Preserved)' : 'Silent'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">File Size</span>
                          <span className="font-bold text-slate-800">{formatBytes(project.reference_video.file_size)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5">
                        <Upload className="w-4 h-4" />
                        <span>Replace Reference Video</span>
                        <input
                          type="file"
                          accept="video/*,.mp4,.mov,.webm,.mkv,.avi"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files?.[0]) handleUploadReference(e.target.files[0]);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleAnalyseReference}
                        disabled={!!busyAction}
                        className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>Analyse Reference Video</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: AI REFERENCE VIDEO ANALYSIS */}
          {currentStep === 2 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Step 2: AI Reference Video Analysis</h3>
                  <p className="text-xs text-slate-500">
                    Scene boundaries, durations, transitions, visual style, text overlays, and audio blueprint detected by AI &amp; FFmpeg.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleAnalyseReference}
                    disabled={!project?.reference_video || !!busyAction}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {project?.analysis ? 'Re-Analyse Video' : 'Analyse Video'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentStep(3)}
                    disabled={!project?.analysis || !!busyAction}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Next: Upload Clips ({project?.analysis?.scene_count || 0})</span>
                  </button>
                </div>
              </div>

              {!project?.analysis ? (
                <div className="p-10 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-3">
                  <Sparkles className="w-8 h-8 text-indigo-500 mx-auto" />
                  <p className="text-sm font-bold text-slate-800">Ready to analyse your reference video</p>
                  <button
                    type="button"
                    onClick={handleAnalyseReference}
                    disabled={!project?.reference_video || !!busyAction}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Analyse Video Now
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-3 text-xs">
                    <span className="px-3 py-1.5 bg-indigo-50 text-indigo-800 font-bold rounded-lg">
                      Scenes Detected: {project.analysis.scene_count} (Upload {project.analysis.scene_count} clips)
                    </span>
                    <span className="px-3 py-1.5 bg-slate-100 text-slate-800 font-bold rounded-lg">
                      Total Duration: {project.analysis.total_duration}s
                    </span>
                    <span className="px-3 py-1.5 bg-slate-100 text-slate-800 font-bold rounded-lg">
                      Resolution: {project.analysis.width}×{project.analysis.height} ({project.analysis.aspect_ratio})
                    </span>
                    <span className="px-3 py-1.5 bg-emerald-50 text-emerald-800 font-bold rounded-lg">
                      Audio: {project.analysis.has_audio ? 'Original Audio Track Detected' : 'No Audio'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {project.analysis.scenes.map((sc) => (
                      <div key={sc.id} className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/70">
                        <div className="aspect-video bg-slate-900 relative">
                          <img src={`${API_BASE}${sc.thumbnail_url}`} alt={sc.id} className="w-full h-full object-cover" />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                            Scene {sc.index}
                          </span>
                          <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold">
                            {sc.start}s – {sc.end}s ({sc.duration}s)
                          </span>
                        </div>
                        <div className="p-3 space-y-1.5 text-xs">
                          <p className="font-bold text-slate-800 line-clamp-2">{sc.description || 'Detected visual beat'}</p>
                          <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                            <span className="px-2 py-0.5 bg-white border border-slate-200 rounded">Transition: {sc.transition}</span>
                            <span className="px-2 py-0.5 bg-white border border-slate-200 rounded">Motion: {sc.animation}</span>
                          </div>
                          {sc.text_overlay && (
                            <p className="text-[11px] text-indigo-700 font-semibold">Overlay: &ldquo;{sc.text_overlay}&rdquo;</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: UPLOAD USER VIDEO CLIPS */}
          {currentStep === 3 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Step 3: Upload Your Video Clips</h3>
                  <p className="text-xs text-slate-500">
                    {project?.analysis
                      ? `Reference video has ${project.analysis.scene_count} scenes. Upload ${project.analysis.scene_count} (or more) clips so AI can match each scene.`
                      : 'Upload multiple raw clips. AI will analyse their visual content and match them to the reference scenes.'}
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <label className="px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5">
                    <Plus className="w-4 h-4" />
                    <span>Add Video Clips</span>
                    <input
                      type="file"
                      multiple
                      accept="video/*,.mp4,.mov,.webm,.mkv,.avi"
                      className="hidden"
                      onChange={(e) => handleUploadClips(e.target.files)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleMatchClips}
                    disabled={!project?.analysis || !!busyAction}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Wand2 className="w-4 h-4" />
                    <span>AI Match &amp; Replace Clips</span>
                  </button>
                </div>
              </div>

              {(project?.user_clips?.length || 0) === 0 ? (
                <label className="border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50/70 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 cursor-pointer">
                  <Film className="w-8 h-8 text-indigo-500" />
                  <div className="text-center">
                    <p className="text-sm font-bold text-slate-800">
                      {project?.analysis
                        ? `Upload ${project.analysis.scene_count} raw video clips for your scenes`
                        : 'Select multiple raw video clips'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">You can upload as many clips as needed and add more later</p>
                  </div>
                  <input
                    type="file"
                    multiple
                    accept="video/*,.mp4,.mov,.webm,.mkv,.avi"
                    className="hidden"
                    onChange={(e) => handleUploadClips(e.target.files)}
                  />
                </label>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {project?.user_clips.map((clip) => (
                    <div key={clip.id} className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                      <div className="aspect-video bg-slate-900 relative">
                        <img
                          src={`${API_BASE}${clip.thumbnail_url}`}
                          alt={clip.filename}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold">
                          {clip.duration}s
                        </span>
                      </div>
                      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-slate-900 truncate">{clip.filename}</p>
                          <p className="text-[11px] text-slate-500">
                            {clip.width}×{clip.height} • {formatBytes(clip.file_size)}
                          </p>
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {clip.tags?.slice(0, 3).map((t) => (
                              <span key={t} className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-[10px] text-slate-600">
                                {t}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                          <button
                            type="button"
                            onClick={() => setPreviewClip(clip)}
                            className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveClip(clip.id)}
                            className="text-xs font-bold text-rose-600 hover:text-rose-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 4: AI-POWERED CLIP REPLACEMENT */}
          {currentStep === 4 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Step 4: AI Clip Matching &amp; Replacement</h3>
                  <p className="text-xs text-slate-500">
                    Each reference scene is matched with your best-fitting raw clip and auto-trimmed to the reference timing.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleMatchClips}
                    disabled={!project?.analysis || !!busyAction}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Re-Run AI Match
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentStep(5)}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sliders className="w-4 h-4" />
                    <span>Customize Timeline</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRenderExport}
                    disabled={!project?.timeline?.some((t) => t.matched_clip_id) || !!busyAction}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <Clapperboard className="w-4 h-4" />
                    <span>Generate Recreated Video</span>
                  </button>
                </div>
              </div>

              {warnings.length > 0 && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>Some scenes need suitable clips</span>
                  </div>
                  {warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-800 pl-6">• {w}</p>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                {project?.timeline.map((item, idx) => {
                  const refScene = project.analysis?.scenes.find((s) => s.id === item.scene_id);
                  const matchedClip = project.user_clips.find((c) => c.id === item.matched_clip_id);
                  const isDropTarget = dragOverSlotIdx === idx && draggedSlotIdx !== idx;
                  return (
                    <div
                      key={item.scene_id}
                      className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center p-3.5 bg-slate-50 border border-slate-200 rounded-xl"
                    >
                      {/* Fixed Reference Scene (order stays as in reference video) */}
                      <div className="md:col-span-4 flex items-center gap-3">
                        {refScene && (
                          <img
                            src={`${API_BASE}${refScene.thumbnail_url}`}
                            alt={refScene.id}
                            className="w-24 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold uppercase text-indigo-600">
                            Ref Scene {item.scene_index} ({item.duration}s)
                          </span>
                          <p className="text-xs font-bold text-slate-800 truncate">{refScene?.description || 'Scene'}</p>
                          <p className="text-[11px] text-slate-500">Transition: {item.transition}</p>
                        </div>
                      </div>

                      <div className="md:col-span-2 flex justify-center">
                        <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-600">
                          {matchedClip ? `${Math.round(item.match_score * 100)}% Match` : 'Unassigned'}
                        </span>
                      </div>

                      {/* Draggable & Movable User Clip Only */}
                      <div
                        draggable
                        onDragStart={() => setDraggedSlotIdx(idx)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverSlotIdx !== idx) setDragOverSlotIdx(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverSlotIdx === idx) setDragOverSlotIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedSlotIdx !== null && draggedSlotIdx !== idx) {
                            swapUserClipsBetweenSlots(draggedSlotIdx, idx);
                          }
                          setDraggedSlotIdx(null);
                          setDragOverSlotIdx(null);
                        }}
                        onDragEnd={() => {
                          setDraggedSlotIdx(null);
                          setDragOverSlotIdx(null);
                        }}
                        className={`md:col-span-6 flex flex-col sm:flex-row sm:items-center gap-3 p-2 rounded-xl border transition-all ${
                          isDropTarget
                            ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-300'
                            : 'bg-white border-slate-200/80'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            title="Drag user clip to reorder"
                            className="p-1 text-slate-400 hover:text-indigo-600 cursor-grab active:cursor-grabbing"
                          >
                            <GripVertical className="w-4 h-4" />
                          </span>
                          <div className="flex flex-col gap-1">
                            <button
                              type="button"
                              onClick={() => swapUserClipsBetweenSlots(idx, idx - 1)}
                              disabled={idx === 0}
                              className="p-1 bg-slate-50 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                              title="Move Clip Up"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => swapUserClipsBetweenSlots(idx, idx + 1)}
                              disabled={idx === (project?.timeline.length || 1) - 1}
                              className="p-1 bg-slate-50 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                              title="Move Clip Down"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {matchedClip ? (
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <img
                              src={`${API_BASE}${matchedClip.thumbnail_url}`}
                              alt={matchedClip.filename}
                              className="w-20 h-12 rounded-lg object-cover border border-emerald-300 shrink-0"
                            />
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase text-emerald-700">Your Clip</span>
                              <p className="text-xs font-bold text-slate-900 truncate">{matchedClip.filename}</p>
                              <p className="text-[11px] text-slate-500">
                                Trim: {item.clip_trim_start}s → {item.clip_trim_end}s
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 flex-1">
                            {item.unavailable_reason || 'No suitable clip assigned.'}
                          </div>
                        )}

                        <div className="sm:w-44 shrink-0">
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                            Replace Clip
                          </label>
                          <select
                            value={item.matched_clip_id || ''}
                            onChange={(e) => {
                              const newId = e.target.value || null;
                              const chosen = project?.user_clips.find((c) => c.id === newId);
                              updateTimelineItem(idx, {
                                matched_clip_id: newId,
                                clip_trim_start: 0,
                                clip_trim_end: chosen ? Number(Math.min(chosen.duration, item.duration).toFixed(2)) : item.duration,
                                unavailable_reason: null,
                                match_reason: chosen ? `Manually selected (${chosen.filename})` : '',
                              });
                            }}
                            className="w-full text-xs px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer"
                          >
                            <option value="">-- Select Clip --</option>
                            {project?.user_clips.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.filename} ({c.duration}s)
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 5: EDITING & CUSTOMIZATION (WITH UNDO / REDO) */}
          {currentStep === 5 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Step 5: Customize Timeline</h3>
                  <p className="text-xs text-slate-500">
                    Swap clips, trim durations, rearrange order, edit text overlays, adjust transitions, and set background audio.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Undo</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                    <span>Redo</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRenderExport}
                    disabled={!!busyAction}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <Clapperboard className="w-4 h-4" />
                    <span>Generate Recreated Video</span>
                  </button>
                </div>
              </div>

              {/* Audio & Music Bar */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                <label className="flex items-center gap-2.5 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project?.settings?.keep_original_audio ?? true}
                    onChange={(e) => updateSettings({ keep_original_audio: e.target.checked })}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <Volume2 className="w-4 h-4 text-indigo-600" />
                  <span>Preserve Original Reference Audio &amp; Voiceover</span>
                </label>

                <div className="flex items-center gap-2.5">
                  <Music className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-700 shrink-0">Background Music:</span>
                  <select
                    value={project?.settings?.music_track || 'none'}
                    onChange={(e) => updateSettings({ music_track: e.target.value })}
                    className="flex-1 text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  >
                    {MUSIC_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Editable Timeline Cards */}
              <div className="space-y-3">
                {project?.timeline.map((item, idx) => (
                  <div key={`${item.scene_id}_${idx}`} className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-indigo-700">
                        Slot #{idx + 1} (Ref Scene {item.scene_index})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => moveTimelineItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          title="Move Earlier"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveTimelineItem(idx, 1)}
                          disabled={idx === (project?.timeline.length || 1) - 1}
                          className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                          title="Move Later"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Assigned Clip</label>
                        <select
                          value={item.matched_clip_id || ''}
                          onChange={(e) =>
                            updateTimelineItem(idx, {
                              matched_clip_id: e.target.value || null,
                              unavailable_reason: null,
                            })
                          }
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="">-- Select Clip --</option>
                          {project?.user_clips.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.filename} ({c.duration}s)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Duration (s)
                        </label>
                        <input
                          type="number"
                          min={0.8}
                          max={30}
                          step={0.2}
                          value={item.duration}
                          onChange={(e) =>
                            updateTimelineItem(idx, { duration: Math.max(0.8, Number(e.target.value) || 1) })
                          }
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Trim Start (s)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={0.2}
                          value={item.clip_trim_start}
                          onChange={(e) =>
                            updateTimelineItem(idx, { clip_trim_start: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Transition</label>
                        <select
                          value={item.transition}
                          onChange={(e) => updateTimelineItem(idx, { transition: e.target.value as any })}
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="cut">Hard Cut</option>
                          <option value="crossfade">Crossfade</option>
                          <option value="fade_black">Fade In/Out</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Animation</label>
                        <select
                          value={item.animation}
                          onChange={(e) => updateTimelineItem(idx, { animation: e.target.value as any })}
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="none">None</option>
                          <option value="zoom_in">Smooth Zoom In</option>
                          <option value="zoom_out">Zoom Out</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Text Overlay</label>
                        <input
                          type="text"
                          value={item.text_overlay}
                          onChange={(e) => updateTimelineItem(idx, { text_overlay: e.target.value })}
                          placeholder="Optional on-screen caption or title..."
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">Overlay Position</label>
                        <select
                          value={item.text_position}
                          onChange={(e) => updateTimelineItem(idx, { text_position: e.target.value as any })}
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="top">Top</option>
                          <option value="center">Center</option>
                          <option value="bottom">Bottom</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 6: EXPORT & BEFORE/AFTER COMPARISON */}
          {currentStep === 6 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Step 6: Preview &amp; Export Final Video</h3>
                  <p className="text-xs text-slate-500">
                    Choose your target platform aspect ratio, compare before-and-after, and export your recreated MP4.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { ratio: '9:16', label: '9:16 Reels / TikTok', icon: Smartphone },
                      { ratio: '16:9', label: '16:9 YouTube', icon: Monitor },
                      { ratio: '1:1', label: '1:1 Instagram Post', icon: Square },
                    ] as { ratio: ExportAspectRatio; label: string; icon: any }[]
                  ).map((opt) => {
                    const active = (project?.settings?.aspect_ratio || '9:16') === opt.ratio;
                    return (
                      <button
                        key={opt.ratio}
                        type="button"
                        onClick={() => updateSettings({ aspect_ratio: opt.ratio })}
                        className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer ${active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                      >
                        <opt.icon className="w-3.5 h-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleRenderExport}
                    disabled={!project?.timeline?.length || !!busyAction}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <Clapperboard className="w-4 h-4" />
                    <span>{project?.output_video_url ? 'Re-Render Video' : 'Render Final Video'}</span>
                  </button>
                </div>
              </div>

              {/* Before-and-After Comparison */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                      Before: Original Reference
                    </span>
                    {project?.reference_video && (
                      <span className="text-[11px] font-semibold text-slate-500">
                        {project.reference_video.aspect_ratio} • {project.reference_video.duration}s
                      </span>
                    )}
                  </div>
                  <div className="aspect-video bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center">
                    {project?.reference_video ? (
                      <video
                        src={`${API_BASE}${project.reference_video.url}`}
                        controls
                        className="max-h-80 w-auto"
                      />
                    ) : (
                      <span className="text-xs text-slate-500">No reference video</span>
                    )}
                  </div>
                </div>

                <div className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-emerald-800 uppercase tracking-wider">
                      After: AI Recreated Video
                    </span>
                    {project?.output_duration && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        {project.settings?.aspect_ratio || '9:16'} • {project.output_duration}s
                      </span>
                    )}
                  </div>
                  <div className="aspect-video bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center">
                    {project?.output_video_url ? (
                      <video
                        key={project.output_video_url}
                        src={`${API_BASE}${project.output_video_url}`}
                        controls
                        className="max-h-80 w-auto"
                      />
                    ) : (
                      <div className="text-center space-y-2 p-6">
                        <Clapperboard className="w-8 h-8 text-slate-500 mx-auto" />
                        <p className="text-xs text-slate-400">
                          Click &ldquo;Render Final Video&rdquo; to generate your recreated MP4.
                        </p>
                      </div>
                    )}
                  </div>
                  {project?.output_video_url && (
                    <div className="flex justify-end">
                      <a
                        href={`${API_BASE}${project.output_video_url}`}
                        download
                        target="_blank"
                        rel="noreferrer"
                        className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download Final MP4</span>
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* User Clip Preview Modal */}
      {previewClip && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900 truncate">{previewClip.filename}</h4>
              <button type="button" onClick={() => setPreviewClip(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 p-4 flex justify-center">
              <video src={`${API_BASE}${previewClip.url}`} controls autoPlay className="max-h-[60vh] w-auto rounded-lg" />
            </div>
          </div>
        </div>
      )}

      {/* My Creations Preview Modal */}
      {previewCreation?.output_video_url && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900 truncate">{previewCreation.title}</h4>
              <button type="button" onClick={() => setPreviewCreation(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 p-4 flex justify-center">
              <video src={`${API_BASE}${previewCreation.output_video_url}`} controls autoPlay className="max-h-[65vh] w-auto rounded-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

