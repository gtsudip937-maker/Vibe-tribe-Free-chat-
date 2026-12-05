import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  RotateCw,
  Crop,
  Sliders,
  Sparkles,
  Download,
  CloudUpload,
  Send,
  Type as TypeIcon,
  PenTool,
  Smile,
  Zap,
  Timer,
  SwitchCamera,
  Video,
  Square,
  ImagePlus,
  Lock,
  Eye,
  Star,
  Search,
  Layers,
  LayoutTemplate,
  X,
} from 'lucide-react';
import {
  ALL_CATALOG_FILTERS,
  FILTER_CATEGORIES,
  INITIAL_FILTERS,
  buildCanvasFilterString,
  canUseFilter,
  searchAndFilterCatalog,
  type PhotoFilter,
} from '../lib/filters';
import {
  EFFECTS_CATALOG,
  TEMPLATES_CATALOG,
  applyCanvasEffectOverlay,
  canUseEffect,
  canUseTemplate,
  type StudioEffect,
  type EditableTemplate,
} from '../lib/effectsAndTemplates';
import type { TranslationKeys } from '../lib/i18n';
import type { UserProfile } from '../types/vibe';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { SongPicker, type SelectedSongValue } from './SongPicker';
import { MediaLibraryPicker } from './MediaLibraryPicker';
import { vibeSongPlayer } from '../utils/audioPlayer';

interface SnapStudioProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onOpenStore: () => void;
  onPublished: () => void;
  onExitCamera?: () => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

const STICKERS = ['✨', '💜', '🔥', '🌈', '🦋', '🎧', '📸', '🌙'];
const FAV_FILTER_KEY = 'vt_fav_filters_v1';
const RECENT_FILTER_KEY = 'vt_recent_filters_v1';

export function SnapStudio({
  t,
  currentUser,
  onNotify,
  onRequireAuth,
  onOpenStore,
  onPublished,
  onExitCamera,
  onFullscreenChange,
}: SnapStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [mode, setMode] = useState<'camera' | 'editor'>('camera');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashOn, setFlashOn] = useState(false);
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string>('');
  const [cameraError, setCameraError] = useState<string>('');

  // Editor media & filter state
  const [sourceImageSrc, setSourceImageSrc] = useState<string>(
    '/src/assets/images/vibe_post_studio_1796239142815.jpg'
  );
  const [studioTab, setStudioTab] = useState<'filters' | 'effects' | 'templates'>('filters');
  const [selectedFilter, setSelectedFilter] = useState<PhotoFilter>(INITIAL_FILTERS[0]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [filterQuery, setFilterQuery] = useState('');
  const [showFavFiltersOnly, setShowFavFiltersOnly] = useState(false);

  const [favFilterIds, setFavFilterIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_FILTER_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [recentFilterIds, setRecentFilterIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_FILTER_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  // 22 Trending Effects
  const [selectedEffect, setSelectedEffect] = useState<StudioEffect | null>(null);

  // 22 Editable Templates
  const [selectedTemplate, setSelectedTemplate] = useState<EditableTemplate | null>(null);
  const [tplHeadline, setTplHeadline] = useState('');
  const [tplSubline, setTplSubline] = useState('');
  const [tplTextColor, setTplTextColor] = useState('#FFFFFF');
  const [tplAccentColor, setTplAccentColor] = useState('#A855F7');

  const [intensity, setIntensity] = useState(100);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [cropSquare, setCropSquare] = useState(false);
  const [compareBefore, setCompareBefore] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);

  // Overlays: Text, Stickers, Draw
  const [overlayText, setOverlayText] = useState('');
  const [placedStickers, setPlacedStickers] = useState<Array<{ emoji: string; x: number; y: number }>>([]);
  const [drawMode, setDrawMode] = useState(false);
  const [drawColor, setDrawColor] = useState('#EC4899');
  const [isDrawing, setIsDrawing] = useState(false);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);

  // Send / Publish state
  const [caption, setCaption] = useState('');
  const [publishFormat, setPublishFormat] = useState<'post' | 'story' | 'reel'>('reel');
  const [snapSong, setSnapSong] = useState<SelectedSongValue>({
    songTitle: '',
    songArtist: '',
    songUrl: '',
  });
  const [sendTargetId, setSendTargetId] = useState('');
  const [friendsList, setFriendsList] = useState<UserProfile[]>([]);
  const [busy, setBusy] = useState(false);

  const isPremium = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');

  const filteredCatalog = useMemo(() => {
    const base = searchAndFilterCatalog(ALL_CATALOG_FILTERS, filterQuery, selectedCategory);
    if (!showFavFiltersOnly) return base;
    return base.filter((f) => favFilterIds.includes(f.id));
  }, [filterQuery, selectedCategory, showFavFiltersOnly, favFilterIds]);

  const recentFilters = useMemo(
    () =>
      recentFilterIds
        .map((id) => ALL_CATALOG_FILTERS.find((f) => f.id === id))
        .filter((f): f is PhotoFilter => Boolean(f)),
    [recentFilterIds]
  );

  useEffect(() => {
    apiFetch<{ users: UserProfile[] }>('/api/social/users')
      .then((d) => {
        const peers = d.users.filter((u) => u.id !== currentUser?.id);
        setFriendsList(peers);
        if (peers[0]) setSendTargetId(peers[0].id);
      })
      .catch(() => {});
  }, [currentUser?.id]);

  function toggleFavFilter(id: string) {
    setFavFilterIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 80);
      try {
        localStorage.setItem(FAV_FILTER_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }

  function handleSelectFilter(filter: PhotoFilter) {
    if (!canUseFilter(filter, isPremium)) {
      onNotify(`${filter.name} (${filter.category}) is a Premium filter. Previewing live — upgrade to export!`);
    }
    setSelectedFilter(filter);
    setRecentFilterIds((prev) => {
      const next = [filter.id, ...prev.filter((id) => id !== filter.id)].slice(0, 12);
      try {
        localStorage.setItem(RECENT_FILTER_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }

  function handleSelectEffect(effect: StudioEffect | null) {
    if (effect && !canUseEffect(effect, isPremium)) {
      onNotify(`${effect.name} effect requires VIBE TRIBE Premium to export.`);
    }
    setSelectedEffect(effect);
  }

  function handleSelectTemplate(tpl: EditableTemplate | null) {
    if (!tpl) {
      setSelectedTemplate(null);
      return;
    }
    if (!canUseTemplate(tpl, isPremium)) {
      onNotify(`${tpl.name} template requires VIBE TRIBE Premium to export.`);
    }
    setSelectedTemplate(tpl);
    setTplHeadline(tpl.defaultHeadline);
    setTplSubline(tpl.defaultSubline);
    setTplTextColor(tpl.textColor);
    setTplAccentColor(tpl.accentColor);
    setPlacedStickers(
      tpl.defaultStickers.map((emoji, idx) => ({ emoji, x: 14 + idx * 72, y: 18 }))
    );
  }

  // Camera stream lifecycle
  async function startCamera(facing: 'user' | 'environment') {
    setCameraError('');
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      const track = stream.getVideoTracks()[0];
      if (track && 'applyConstraints' in track) {
        try {
          await track.applyConstraints({
            advanced: [{ torch: flashOn } as MediaTrackConstraintSet],
          });
        } catch {
          // Torch not supported on desktop/iOS browsers
        }
      }
    } catch {
      setCameraError(
        'Camera permission unavailable in this browser session. You can still upload photos or videos from your Device Gallery & Files below.'
      );
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }

  useEffect(() => {
    onFullscreenChange?.(mode === 'camera');
    if (mode === 'camera') {
      startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [mode, facingMode]);

  useEffect(() => {
    return () => onFullscreenChange?.(false);
  }, []);

  useEffect(() => {
    if (!recording) {
      setRecordingSec(0);
      return;
    }
    const id = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  function executeCapturePhoto() {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth) {
      onNotify('Camera frame not ready yet.');
      return;
    }
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    setSourceImageSrc(c.toDataURL('image/jpeg', 0.92));
    setRecordedVideoUrl('');
    setMode('editor');
    onNotify('Photo captured in Studio preview — edit, save, send in chat, or choose Post.');
  }

  function handleCaptureClick() {
    if (timerSec === 0) {
      executeCapturePhoto();
      return;
    }
    setCountdown(timerSec);
    const interval = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          executeCapturePhoto();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }

  function handleToggleRecord() {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    if (!streamRef.current) {
      onNotify('Start camera access first to record video.');
      return;
    }
    const chunks: BlobPart[] = [];
    const rec = new MediaRecorder(streamRef.current);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      setRecordedVideoUrl(url);
      setMode('editor');
      onNotify('Video recorded in Studio preview — not posted yet! Edit, save, or share.');
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
  }

  function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    if (file.type.startsWith('video/')) {
      setRecordedVideoUrl(url);
    } else {
      setRecordedVideoUrl('');
      setSourceImageSrc(url);
    }
    setMode('editor');
  }

  // Render composite image to high-quality canvas for export/save
  async function renderCompositeBlob(): Promise<Blob> {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = sourceImageSrc;
    });

    const out = document.createElement('canvas');
    const size = cropSquare ? Math.min(img.width, img.height) : 0;
    const w = cropSquare ? size : img.width;
    const h = cropSquare ? size : img.height;
    const rotated = rotation % 180 !== 0;
    out.width = rotated ? h : w;
    out.height = rotated ? w : h;

    const ctx = out.getContext('2d')!;
    ctx.save();
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const baseFilter = buildCanvasFilterString(selectedFilter, {
      intensity,
      brightness,
      contrast,
      saturation,
    });
    ctx.filter = selectedEffect ? `${baseFilter} ${selectedEffect.cssFilterExtra}` : baseFilter;

    const sx = cropSquare ? (img.width - size) / 2 : 0;
    const sy = cropSquare ? (img.height - size) / 2 : 0;
    ctx.drawImage(img, sx, sy, w, h, -w / 2, -h / 2, w, h);
    ctx.restore();

    if (selectedFilter.tint) {
      ctx.fillStyle = selectedFilter.tint;
      ctx.fillRect(0, 0, out.width, out.height);
    }

    if (selectedEffect) {
      applyCanvasEffectOverlay(ctx, out.width, out.height, selectedEffect, intensity);
    }

    if (selectedTemplate) {
      ctx.save();
      ctx.strokeStyle = tplAccentColor || selectedTemplate.frameColor;
      ctx.lineWidth = Math.max(8, Math.round(out.width * 0.018));
      ctx.strokeRect(12, 12, out.width - 24, out.height - 24);

      if (tplHeadline.trim() || tplSubline.trim()) {
        ctx.fillStyle = 'rgba(7, 9, 19, 0.62)';
        ctx.fillRect(24, out.height - Math.round(out.height * 0.2), out.width - 48, Math.round(out.height * 0.16));
        ctx.fillStyle = tplTextColor || selectedTemplate.textColor;
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.max(24, Math.round(out.width * 0.045))}px Outfit, sans-serif`;
        ctx.fillText(tplHeadline, out.width / 2, out.height - Math.round(out.height * 0.11));
        ctx.fillStyle = tplAccentColor || selectedTemplate.accentColor;
        ctx.font = `600 ${Math.max(16, Math.round(out.width * 0.026))}px sans-serif`;
        ctx.fillText(tplSubline, out.width / 2, out.height - Math.round(out.height * 0.065));
      }
      ctx.restore();
    }

    if (drawCanvasRef.current) {
      ctx.drawImage(drawCanvasRef.current, 0, 0, out.width, out.height);
    }

    if (overlayText.trim()) {
      ctx.font = `700 ${Math.max(24, Math.round(out.width * 0.045))}px Outfit, sans-serif`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 10;
      ctx.fillText(overlayText, out.width / 2, out.height * 0.85);
    }

    for (const s of placedStickers) {
      ctx.font = `${Math.max(32, Math.round(out.width * 0.06))}px sans-serif`;
      ctx.fillText(s.emoji, (s.x / 100) * out.width, (s.y / 100) * out.height);
    }

    return new Promise((resolve) => out.toBlob((b) => resolve(b!), 'image/jpeg', 0.94));
  }

  function checkPremiumLocksBeforeExport(): boolean {
    if (!canUseFilter(selectedFilter, isPremium)) {
      onNotify(`"${selectedFilter.name}" filter requires VIBE TRIBE Premium.`);
      onOpenStore();
      return false;
    }
    if (selectedEffect && !canUseEffect(selectedEffect, isPremium)) {
      onNotify(`"${selectedEffect.name}" effect requires VIBE TRIBE Premium.`);
      onOpenStore();
      return false;
    }
    if (selectedTemplate && !canUseTemplate(selectedTemplate, isPremium)) {
      onNotify(`"${selectedTemplate.name}" template requires VIBE TRIBE Premium.`);
      onOpenStore();
      return false;
    }
    return true;
  }

  async function handleSaveToDevice() {
    if (!checkPremiumLocksBeforeExport()) return;
    try {
      if (recordedVideoUrl) {
        await triggerDeviceDownload(recordedVideoUrl, `vibetribe-snap-${Date.now()}.webm`);
      } else {
        const blob = await renderCompositeBlob();
        const url = URL.createObjectURL(blob);
        await triggerDeviceDownload(url, `vibetribe-${selectedFilter.id}-${Date.now()}.jpg`);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      onNotify('Exported HD image to your Device Gallery / Downloads folder.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save file.');
    }
  }

  async function uploadEditedSnap(source: 'camera' | 'story' | 'gallery') {
    if (recordedVideoUrl) {
      const res = await fetch(recordedVideoUrl);
      const blob = await res.blob();
      const file = new File([blob], `snap-${Date.now()}.webm`, { type: 'video/webm' });
      const up = await uploadFilesToCloud([file], source, 'public');
      return up.items[0];
    }
    const blob = await renderCompositeBlob();
    const file = new File([blob], `snap-${Date.now()}.jpg`, { type: 'image/jpeg' });
    const up = await uploadFilesToCloud([file], source, 'public');
    return up.items[0];
  }

  async function handleAction(target: 'cloud' | 'post' | 'story' | 'reel' | 'send') {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!checkPremiumLocksBeforeExport()) return;

    setBusy(true);
    try {
      const uploaded = await uploadEditedSnap(target === 'story' ? 'story' : 'camera');
      const filterDesc = selectedEffect
        ? `${selectedFilter.name} + ${selectedEffect.name}`
        : selectedFilter.name;

      if (target === 'cloud') {
        onNotify('Saved securely to your VIBE TRIBE Cloud Library.');
      } else if (target === 'post' || target === 'reel') {
        await apiFetch('/api/social/posts', {
          method: 'POST',
          body: JSON.stringify({
            caption: caption || `Edited with ${filterDesc}`,
            mediaUrl: uploaded.url,
            mediaType: uploaded.mediaType === 'video' ? 'video' : 'image',
            filterName: filterDesc,
            isReel: target === 'reel',
            songTitle: snapSong.songTitle,
            songArtist: snapSong.songArtist,
            songUrl: snapSong.songUrl,
          }),
        });
        vibeSongPlayer.stop();
        onNotify(
          target === 'reel'
            ? 'Reel published to VIBE TRIBE Reels!'
            : 'Snap posted to VIBE TRIBE feed!'
        );
        onPublished();
      } else if (target === 'story') {
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaUrl: uploaded.url,
            mediaType: uploaded.mediaType === 'video' ? 'video' : 'image',
            caption,
            privacy: 'everyone',
            allowSave: true,
            songTitle: snapSong.songTitle,
            songArtist: snapSong.songArtist,
            songUrl: snapSong.songUrl,
          }),
        });
        vibeSongPlayer.stop();
        onNotify('Snap published to your 24h Story!');
        onPublished();
      } else if (target === 'send' && sendTargetId) {
        await apiFetch(`/api/chat/messages/${sendTargetId}`, {
          method: 'POST',
          body: JSON.stringify({
            text: caption || `Sent a Snap (${filterDesc})`,
            mediaUrl: uploaded.url,
            mediaType: uploaded.mediaType === 'video' ? 'video' : 'image',
            fileName: uploaded.originalName,
          }),
        });
        onNotify('Snap sent to friend!');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAiGrade() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!isPremium) {
      onNotify('Smart Studio Photo Effects are included in VIBE TRIBE Premium Membership.');
      onOpenStore();
      return;
    }
    try {
      const data = await apiFetch<{
        preset: {
          presetName: string;
          brightness: number;
          contrast: number;
          saturation: number;
          intensity: number;
        };
      }>('/api/media/ai-effect', {
        method: 'POST',
        body: JSON.stringify({ mood: caption || selectedFilter.name }),
      });
      setBrightness(Math.round(data.preset.brightness));
      setContrast(Math.round(data.preset.contrast));
      setSaturation(Math.round(data.preset.saturation));
      setIntensity(Math.round(data.preset.intensity));
      onNotify(`Applied Smart Grade: ${data.preset.presetName}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Smart Photo Effect unavailable');
    }
  }

  const baseCssFilter = buildCanvasFilterString(selectedFilter, {
    intensity,
    brightness,
    contrast,
    saturation,
  });
  const combinedCssFilter = [
    baseCssFilter,
    selectedEffect?.cssFilterExtra || '',
    selectedEffect?.blurPx ? `blur(${selectedEffect.blurPx}px)` : '',
  ]
    .filter(Boolean)
    .join(' ');

  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawMode || !drawCanvasRef.current) return;
    setIsDrawing(true);
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const ctx = drawCanvasRef.current.getContext('2d')!;
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(
      ((e.clientX - rect.left) / rect.width) * drawCanvasRef.current.width,
      ((e.clientY - rect.top) / rect.height) * drawCanvasRef.current.height
    );
  }

  function moveDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawing || !drawMode || !drawCanvasRef.current) return;
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const ctx = drawCanvasRef.current.getContext('2d')!;
    ctx.lineTo(
      ((e.clientX - rect.left) / rect.width) * drawCanvasRef.current.width,
      ((e.clientY - rect.top) / rect.height) * drawCanvasRef.current.height
    );
    ctx.stroke();
  }

  if (mode === 'camera') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Full-Screen VIBE TRIBE Camera"
        className="fixed inset-0 z-[70] w-screen h-[100dvh] bg-black flex flex-col justify-between overflow-hidden select-none"
      >
        {/* Full-Screen Edge-to-Edge Camera Stream */}
        {cameraError ? (
                <div className="absolute inset-0 flex items-center justify-center p-6 bg-gradient-to-b from-[#130D24] via-[#070510] to-black">
                  <div className="p-6 rounded-3xl bg-[#141028]/90 border border-white/15 text-center max-w-sm space-y-4 shadow-2xl">
                    <div className="w-14 h-14 mx-auto rounded-full bg-violet-500/20 border border-violet-400/35 flex items-center justify-center text-violet-200">
                      <Camera className="w-7 h-7" />
                    </div>
                    <p className="text-sm text-slate-200 leading-relaxed">{cameraError}</p>
                    <div className="flex flex-col gap-2.5">
                      <label className="w-full min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer">
                        <ImagePlus className="w-4 h-4" />
                        Select Photo / Video from Gallery
                        <input
                          type="file"
                          accept="image/*,video/*"
                          capture="environment"
                          onChange={handleGalleryUpload}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setMode('editor')}
                        className="w-full min-h-[42px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                      >
                        Open Studio Editor
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ filter: combinedCssFilter }}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}

              {selectedEffect && !cameraError && (
                <div
                  aria-hidden="true"
                  style={{
                    background: selectedEffect.overlayGradient,
                    mixBlendMode: selectedEffect.mixBlendMode,
                  }}
                  className="absolute inset-0 pointer-events-none"
                />
              )}

              {countdown > 0 && (
                <div className="absolute inset-0 z-30 bg-black/45 flex items-center justify-center">
                  <span className="font-display text-7xl font-bold text-white tabular-nums drop-shadow-2xl">
                    {countdown}
                  </span>
                </div>
              )}

              {/* Top Floating Fullscreen Camera Bar */}
              <div className="relative z-20 pt-[max(0.9rem,env(safe-area-inset-top))] px-4 bg-gradient-to-b from-black/75 via-black/30 to-transparent pb-6 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (recording && recorderRef.current) {
                        recorderRef.current.stop();
                        setRecording(false);
                      }
                      if (onExitCamera) onExitCamera();
                      else setMode('editor');
                    }}
                    aria-label="Close full-screen camera"
                    className="min-h-[42px] min-w-[42px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-black/80"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('editor')}
                    className="min-h-[40px] px-3.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 hover:bg-black/80"
                  >
                    <Sliders className="w-3.5 h-3.5 text-violet-300" />
                    Studio Editor
                  </button>
                </div>

                {recording ? (
                  <div className="px-3.5 py-1.5 rounded-full bg-rose-600/90 text-white text-xs font-bold tabular-nums flex items-center gap-2 shadow-lg animate-pulse">
                    <span className="w-2 h-2 rounded-full bg-white" />
                    REC {String(Math.floor(recordingSec / 60)).padStart(2, '0')}:
                    {String(recordingSec % 60).padStart(2, '0')}
                  </div>
                ) : (
                  <span className="hidden sm:inline-flex px-3 py-1 rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-[11px] font-medium text-violet-200 truncate max-w-[180px]">
                    {selectedFilter.name}
                  </span>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFlashOn((f) => !f)}
                    aria-label="Toggle flash"
                    className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center backdrop-blur-md border border-white/15 ${
                      flashOn ? 'bg-amber-400 text-slate-950' : 'bg-black/55 text-white'
                    }`}
                  >
                    <Zap className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimerSec((s) => (s === 0 ? 3 : s === 3 ? 10 : 0))}
                    aria-label="Photo timer"
                    className="min-h-[40px] px-3 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs font-medium text-white flex items-center gap-1"
                  >
                    <Timer className="w-4 h-4" />
                    <span className="tabular-nums">{timerSec === 0 ? 'Off' : `${timerSec}s`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                    aria-label="Switch front/back camera"
                    className="min-h-[40px] min-w-[40px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center"
                  >
                    <SwitchCamera className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Bottom Fullscreen Camera Controls + Live Quick Filters */}
              <div className="relative z-20 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-8 px-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-4">
                <p className="text-[11px] text-center text-slate-200/80">
                  Private Capture · Photos &amp; videos open in Studio preview and never auto-post
                </p>

                {/* Live Quick Filter Strip */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1 justify-start sm:justify-center">
                  {ALL_CATALOG_FILTERS.slice(0, 14).map((f) => {
                    const active = selectedFilter.id === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => handleSelectFilter(f)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-all ${
                          active
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-white/40 text-white scale-105'
                            : 'bg-black/55 border-white/15 text-slate-200 hover:bg-black/80'
                        }`}
                      >
                        {f.name}
                      </button>
                    );
                  })}
                </div>

                {/* Shutter Dock */}
                <div className="flex items-center justify-center gap-6 sm:gap-10">
                  <label className="flex flex-col items-center gap-1 cursor-pointer group">
                    <span className="w-12 h-12 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center group-hover:bg-black/90">
                      <ImagePlus className="w-5 h-5 text-violet-300" />
                    </span>
                    <span className="text-[11px] font-semibold text-white">Gallery</span>
                    <input
                      type="file"
                      accept="image/*,video/*"
                      onChange={handleGalleryUpload}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleCaptureClick}
                    aria-label="Capture Photo"
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span className="w-[72px] h-[72px] rounded-full border-4 border-white p-1 flex items-center justify-center shadow-2xl group-active:scale-95 transition-transform">
                      <span className="w-full h-full rounded-full bg-white flex items-center justify-center text-[#0B1026]">
                        <Camera className="w-6 h-6" />
                      </span>
                    </span>
                    <span className="text-[11px] font-semibold text-white">Photo</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleRecord}
                    aria-label={recording ? 'Stop Recording' : 'Record Video'}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span
                      className={`w-12 h-12 rounded-full border flex items-center justify-center transition-colors ${
                        recording
                          ? 'bg-rose-600 border-rose-300 text-white animate-pulse'
                          : 'bg-black/70 border-white/25 text-pink-300 group-hover:bg-black/90'
                      }`}
                    >
                      {recording ? <Square className="w-5 h-5 fill-white" /> : <Video className="w-5 h-5" />}
                    </span>
                    <span className="text-[11px] font-semibold text-white">
                      {recording ? 'Stop' : 'Record'}
                    </span>
                  </button>
                </div>
              </div>
        <canvas ref={canvasRef} className="hidden" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Studio Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-[#131026] border border-white/10 p-4">
        <div>
          <h2 className="font-display text-xl font-bold text-white">Snap Camera &amp; Pro Studio</h2>
          <p className="text-xs text-slate-400">
            {ALL_CATALOG_FILTERS.length} Filters (20 Categories) · {EFFECTS_CATALOG.length} Trending Effects · {TEMPLATES_CATALOG.length} Editable Templates
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex p-1 rounded-xl bg-[#0B0918] border border-white/10">
            <button
              type="button"
              onClick={() => setMode('camera')}
              className="min-h-[38px] px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 text-slate-300 hover:text-white"
            >
              <Camera className="w-4 h-4" />
              Camera
            </button>
            <button
              type="button"
              onClick={() => setMode('editor')}
              className="min-h-[38px] px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white"
            >
              <Sliders className="w-4 h-4" />
              Studio Editor
            </button>
          </div>

          <label className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer">
            <ImagePlus className="w-4 h-4 text-violet-300" />
            <span>Gallery / Files</span>
            <input
              type="file"
              accept="image/*,video/*"
              onChange={handleGalleryUpload}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Viewport Column */}
        <div className="lg:col-span-7 space-y-4">
          <div
              style={
                selectedTemplate
                  ? { background: selectedTemplate.bgGradient, borderColor: tplAccentColor }
                  : undefined
              }
              className="relative rounded-3xl overflow-hidden bg-[#0A0814] border-2 border-white/10 transition-colors"
            >
              {recordedVideoUrl ? (
                <div className="relative">
                  <video
                    src={recordedVideoUrl}
                    controls
                    style={{ filter: combinedCssFilter }}
                    className="w-full max-h-[460px] object-contain mx-auto"
                  />
                  {selectedEffect && (
                    <div
                      aria-hidden="true"
                      style={{
                        background: selectedEffect.overlayGradient,
                        mixBlendMode: selectedEffect.mixBlendMode,
                      }}
                      className="absolute inset-0 pointer-events-none"
                    />
                  )}
                </div>
              ) : (
                <div className="relative flex items-center justify-center overflow-hidden min-h-[340px] max-h-[480px]">
                  <img
                    src={sourceImageSrc}
                    alt="Edited photo preview"
                    style={{
                      filter: combinedCssFilter,
                      transform: `rotate(${rotation}deg)`,
                      aspectRatio: cropSquare ? '1 / 1' : undefined,
                    }}
                    className={`max-h-[460px] w-full ${cropSquare ? 'object-cover max-w-[460px]' : 'object-contain'}`}
                  />

                  {compareBefore && (
                    <div
                      style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                      className="absolute inset-0 flex items-center justify-center pointer-events-none"
                    >
                      <img
                        src={sourceImageSrc}
                        alt="Original before comparison"
                        style={{
                          transform: `rotate(${rotation}deg)`,
                          aspectRatio: cropSquare ? '1 / 1' : undefined,
                        }}
                        className={`max-h-[460px] w-full ${cropSquare ? 'object-cover max-w-[460px]' : 'object-contain'}`}
                      />
                    </div>
                  )}

                  {selectedFilter.tint && (
                    <div
                      aria-hidden="true"
                      style={{ backgroundColor: selectedFilter.tint }}
                      className="absolute inset-0 pointer-events-none"
                    />
                  )}

                  {selectedEffect && (
                    <div
                      aria-hidden="true"
                      style={{
                        background: selectedEffect.overlayGradient,
                        mixBlendMode: selectedEffect.mixBlendMode,
                      }}
                      className="absolute inset-0 pointer-events-none"
                    />
                  )}

                  <canvas
                    ref={drawCanvasRef}
                    width={800}
                    height={600}
                    onPointerDown={startDraw}
                    onPointerMove={moveDraw}
                    onPointerUp={() => setIsDrawing(false)}
                    onPointerLeave={() => setIsDrawing(false)}
                    className={`absolute inset-0 w-full h-full ${drawMode ? 'cursor-crosshair' : 'pointer-events-none'}`}
                  />

                  {selectedTemplate && (tplHeadline.trim() || tplSubline.trim()) && (
                    <div
                      style={{ borderColor: `${tplAccentColor}88` }}
                      className="absolute bottom-4 inset-x-4 rounded-2xl bg-[#070913]/75 backdrop-blur-md border px-4 py-2.5 text-center pointer-events-none"
                    >
                      <p style={{ color: tplTextColor }} className="font-display text-lg font-bold leading-tight">
                        {tplHeadline}
                      </p>
                      <p style={{ color: tplAccentColor }} className="text-xs font-semibold mt-0.5">
                        {tplSubline}
                      </p>
                    </div>
                  )}

                  {overlayText && !selectedTemplate && (
                    <div className="absolute bottom-6 inset-x-4 text-center pointer-events-none">
                      <span className="px-3 py-1 rounded-lg bg-black/45 text-white font-display text-xl font-bold">
                        {overlayText}
                      </span>
                    </div>
                  )}

                  {placedStickers.map((s, idx) => (
                    <span
                      key={idx}
                      style={{ left: `${s.x}%`, top: `${s.y}%` }}
                      className="absolute text-3xl -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                    >
                      {s.emoji}
                    </span>
                  ))}
                </div>
              )}

              {/* Quick Studio Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#131026] border-t border-white/10">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-white flex items-center gap-1.5"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotate
                  </button>
                  <button
                    type="button"
                    onClick={() => setCropSquare((c) => !c)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs flex items-center gap-1.5 ${
                      cropSquare ? 'bg-violet-500/30 text-violet-200' : 'bg-white/5 text-white'
                    }`}
                  >
                    <Crop className="w-3.5 h-3.5" /> {cropSquare ? '1:1 Crop' : 'Original'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawMode((d) => !d)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs flex items-center gap-1.5 ${
                      drawMode ? 'bg-pink-500/30 text-pink-200' : 'bg-white/5 text-white'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" /> Draw
                  </button>
                  {drawMode && (
                    <input
                      type="color"
                      value={drawColor}
                      onChange={(e) => setDrawColor(e.target.value)}
                      aria-label="Drawing ink color"
                      className="w-8 h-8 rounded-lg bg-transparent cursor-pointer"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setCompareBefore((b) => !b)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs flex items-center gap-1.5 ${
                      compareBefore ? 'bg-violet-500/30 text-violet-200' : 'bg-white/5 text-white'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" /> Before/After
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAiGrade}
                  className="min-h-[38px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Smart Grade
                </button>
              </div>

              {compareBefore && (
                <div className="px-4 py-2 bg-[#0D0A1B] border-t border-white/5 flex items-center gap-3">
                  <span className="text-xs text-slate-400">Before</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={compareSplit}
                    onChange={(e) => setCompareSplit(Number(e.target.value))}
                    aria-label="Before and after split slider"
                    className="flex-1 accent-violet-500"
                  />
                  <span className="text-xs text-slate-400">After</span>
                </div>
              )}
            </div>

          {/* Save & Share Actions */}
          <div className="rounded-3xl bg-[#131026] border border-white/10 p-4 space-y-3">
            <div
              role="tablist"
              aria-label="Creation format"
              className="flex items-center justify-center gap-2 p-1.5 rounded-2xl bg-[#0B0918] border border-white/10"
            >
              {(
                [
                  ['post', 'POST'],
                  ['story', 'STORY'],
                  ['reel', 'REEL'],
                ] as const
              ).map(([fmt, label]) => (
                <button
                  key={fmt}
                  type="button"
                  role="tab"
                  aria-selected={publishFormat === fmt}
                  onClick={() => setPublishFormat(fmt)}
                  className={`flex-1 h-9 rounded-xl text-xs font-bold tracking-wider transition-colors ${
                    publishFormat === fmt
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={`Write a caption for your ${publishFormat.toUpperCase()}...`}
              className="w-full h-11 px-4 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
            />

            <SongPicker
              value={snapSong}
              onChange={setSnapSong}
              onNotify={onNotify}
              compact
            />
            <p className="text-[11px] text-slate-400">
              Captured photos &amp; videos stay private in Studio preview until you explicitly choose Save, Send in Chat, or Publish.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleSaveToDevice}
                className="min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {t.saveToDevice}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('cloud')}
                className="min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
              >
                <CloudUpload className="w-4 h-4" />
                {t.saveToCloud}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction(publishFormat)}
                className="min-h-[42px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
              >
                {busy
                  ? 'Publishing...'
                  : publishFormat === 'reel'
                    ? 'Post Reel'
                    : publishFormat === 'story'
                      ? 'Share Story'
                      : 'Post to Feed'}
              </button>
            </div>

            {friendsList.length > 0 && (
              <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                <select
                  aria-label="Select friend to send snap"
                  value={sendTargetId}
                  onChange={(e) => setSendTargetId(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                >
                  {friendsList.map((f) => (
                    <option key={f.id} value={f.id}>
                      Send Snap to {f.displayName} (@{f.username})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAction('send')}
                  className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Snap
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Filters (220+), Effects (22), Templates (22) & Adjustments Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
            {/* Sub-tool Switcher */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#0B0918] border border-white/10">
              <button
                type="button"
                onClick={() => setStudioTab('filters')}
                className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  studioTab === 'filters'
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'text-slate-300'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                Filters ({ALL_CATALOG_FILTERS.length})
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('effects')}
                className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  studioTab === 'effects'
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'text-slate-300'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Effects ({EFFECTS_CATALOG.length})
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('templates')}
                className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  studioTab === 'templates'
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'text-slate-300'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                Templates ({TEMPLATES_CATALOG.length})
              </button>
            </div>

            {studioTab === 'filters' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={filterQuery}
                      onChange={(e) => setFilterQuery(e.target.value)}
                      placeholder="Search 220 filters across 20 categories..."
                      className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFavFiltersOnly((v) => !v)}
                    aria-label="Filter favourite presets"
                    className={`h-9 px-2.5 rounded-xl text-xs font-medium flex items-center gap-1 border ${
                      showFavFiltersOnly
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-[#0B0918] border-white/10 text-slate-300'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${showFavFiltersOnly ? 'fill-amber-300 text-amber-300' : ''}`} />
                    {favFilterIds.length}
                  </button>
                </div>

                {/* 20 Named Categories Strip */}
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {(['All', ...FILTER_CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                        selectedCategory === cat
                          ? 'bg-violet-500/35 text-violet-100 border border-violet-400/50'
                          : 'bg-[#0B0918] text-slate-400 border border-white/5 hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Recently Used Strip */}
                {recentFilters.length > 0 && !filterQuery && (
                  <div className="space-y-1">
                    <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Recently Used</p>
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {recentFilters.map((rf) => (
                        <button
                          key={rf.id}
                          type="button"
                          onClick={() => handleSelectFilter(rf)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] whitespace-nowrap border ${
                            selectedFilter.id === rf.id
                              ? 'bg-pink-500/25 border-pink-400 text-white'
                              : 'bg-white/5 border-white/10 text-slate-300'
                          }`}
                        >
                          {rf.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                  {filteredCatalog.map((filter) => {
                    const locked = !canUseFilter(filter, isPremium);
                    const active = selectedFilter.id === filter.id;
                    const isFav = favFilterIds.includes(filter.id);
                    return (
                      <div
                        key={filter.id}
                        className={`p-2 rounded-xl border transition-colors flex items-start justify-between gap-1 ${
                          active
                            ? 'bg-gradient-to-r from-[#8B5CF6]/25 to-[#EC4899]/25 border-violet-400 text-white'
                            : 'bg-[#0D0A1B] border-white/5 text-slate-300 hover:border-white/20'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectFilter(filter)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-medium truncate">{filter.name}</span>
                            {locked && <Lock className="w-3 h-3 text-pink-300 shrink-0" />}
                          </div>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {filter.category} · {filter.tier === 'free' ? 'Free' : 'Pro'}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFavFilter(filter.id)}
                          aria-label={`Favourite ${filter.name}`}
                          className="p-0.5 shrink-0"
                        >
                          <Star className={`w-3 h-3 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-600'}`} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {studioTab === 'effects' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-300 font-semibold">22 Trending Visual Effects</p>
                  {selectedEffect && (
                    <button
                      type="button"
                      onClick={() => handleSelectEffect(null)}
                      className="text-xs text-pink-300 hover:text-white"
                    >
                      Clear Effect
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                  {EFFECTS_CATALOG.map((fx) => {
                    const locked = !canUseEffect(fx, isPremium);
                    const active = selectedEffect?.id === fx.id;
                    return (
                      <button
                        key={fx.id}
                        type="button"
                        onClick={() => handleSelectEffect(active ? null : fx)}
                        className={`p-2.5 rounded-xl text-left border transition-colors ${
                          active
                            ? 'bg-gradient-to-r from-[#8B5CF6]/25 to-[#EC4899]/25 border-pink-400 text-white'
                            : 'bg-[#0D0A1B] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold truncate">{fx.name}</span>
                          {locked && <Lock className="w-3 h-3 text-pink-300 shrink-0" />}
                        </div>
                        <div className="flex items-center justify-between mt-1">
                          <span
                            style={{ color: fx.accentColor }}
                            className="text-[10px] font-bold uppercase"
                          >
                            {fx.badge}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {fx.tier === 'free' ? 'Free' : 'Premium'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {studioTab === 'templates' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-300 font-semibold">22 Editable Story &amp; Frame Templates</p>
                  {selectedTemplate && (
                    <button
                      type="button"
                      onClick={() => handleSelectTemplate(null)}
                      className="text-xs text-pink-300 hover:text-white"
                    >
                      Remove Template
                    </button>
                  )}
                </div>

                {selectedTemplate && (
                  <div className="p-3 rounded-2xl bg-[#0B0918] border border-violet-400/30 space-y-2">
                    <input
                      type="text"
                      value={tplHeadline}
                      onChange={(e) => setTplHeadline(e.target.value)}
                      placeholder="Template headline..."
                      className="w-full h-9 px-3 rounded-xl bg-[#16122B] border border-white/10 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={tplSubline}
                      onChange={(e) => setTplSubline(e.target.value)}
                      placeholder="Template subtitle..."
                      className="w-full h-9 px-3 rounded-xl bg-[#16122B] border border-white/10 text-xs text-white"
                    />
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                      <label className="flex items-center gap-1.5">
                        Text Color
                        <input
                          type="color"
                          value={tplTextColor}
                          onChange={(e) => setTplTextColor(e.target.value)}
                          className="w-6 h-6 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center gap-1.5">
                        Frame Accent
                        <input
                          type="color"
                          value={tplAccentColor}
                          onChange={(e) => setTplAccentColor(e.target.value)}
                          className="w-6 h-6 rounded bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                  {TEMPLATES_CATALOG.map((tpl) => {
                    const locked = !canUseTemplate(tpl, isPremium);
                    const active = selectedTemplate?.id === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(active ? null : tpl)}
                        style={{ background: tpl.bgGradient }}
                        className={`p-2.5 rounded-xl text-left border transition-all ${
                          active ? 'border-white ring-2 ring-violet-400' : 'border-white/15 hover:border-white/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span style={{ color: tpl.textColor }} className="text-xs font-bold truncate">
                            {tpl.name}
                          </span>
                          {locked && <Lock className="w-3 h-3 text-pink-200 shrink-0" />}
                        </div>
                        <p style={{ color: tpl.accentColor }} className="text-[10px] mt-0.5 truncate">
                          {tpl.defaultStickers.join(' ')} · {tpl.tier === 'free' ? 'Free' : 'Pro'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Sliders */}
            <div className="space-y-2.5 pt-3 border-t border-white/10">
              {[
                { label: 'Filter & Effect Intensity', val: intensity, set: setIntensity, min: 0, max: 100 },
                { label: 'Brightness', val: brightness, set: setBrightness, min: 50, max: 150 },
                { label: 'Contrast', val: contrast, set: setContrast, min: 50, max: 150 },
                { label: 'Saturation', val: saturation, set: setSaturation, min: 0, max: 200 },
              ].map((s) => (
                <div key={s.label} className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-300">
                    <span>{s.label}</span>
                    <span className="font-mono tabular-nums text-violet-300">{s.val}%</span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    value={s.val}
                    onChange={(e) => s.set(Number(e.target.value))}
                    aria-label={s.label}
                    className="w-full accent-violet-500"
                  />
                </div>
              ))}
            </div>

            {/* Text & Stickers + Media Library */}
            <div className="space-y-3 pt-3 border-t border-white/10">
              <div className="flex items-center gap-2">
                <TypeIcon className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={overlayText}
                  onChange={(e) => setOverlayText(e.target.value)}
                  placeholder="Add overlay text..."
                  className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <Smile className="w-4 h-4 text-slate-400 mr-1" />
                {STICKERS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() =>
                      setPlacedStickers((prev) => [
                        ...prev,
                        { emoji: em, x: 25 + ((prev.length * 17) % 55), y: 30 + ((prev.length * 13) % 45) },
                      ])
                    }
                    className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 text-base"
                  >
                    {em}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setStickerPickerOpen(true)}
                  className="px-2.5 h-8 rounded-lg bg-violet-500/20 border border-violet-400/30 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/35"
                >
                  + 100+ Emojis
                </button>
                {(placedStickers.length > 0 || drawMode) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlacedStickers([]);
                      const c = drawCanvasRef.current;
                      if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                    }}
                    className="ml-auto text-xs text-rose-300 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <MediaLibraryPicker
        open={stickerPickerOpen}
        initialTab="emojis"
        isPremium={isPremium}
        onClose={() => setStickerPickerOpen(false)}
        onSelectToken={(_tok, label) => {
          const emojiMatch = label.match(/[\p{Emoji}]/u)?.[0] || '✨';
          setPlacedStickers((prev) => [
            ...prev,
            { emoji: emojiMatch, x: 22 + ((prev.length * 19) % 56), y: 26 + ((prev.length * 17) % 48) },
          ]);
          setStickerPickerOpen(false);
        }}
        onNotify={onNotify}
        onOpenStore={onOpenStore}
        currentUserLoggedIn={Boolean(currentUser)}
        onRequireAuth={onRequireAuth}
      />
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
