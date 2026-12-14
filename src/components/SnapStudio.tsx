import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  RotateCw,
  RotateCcw,
  Crop,
  Sliders,
  Sparkles,
  Download,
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
  ArrowRight,
  ArrowLeft,
  Check,
  FlipHorizontal2,
  Grid3x3,
  Maximize,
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
import {
  DEFAULT_STUDIO_ADJUSTMENTS,
  buildFilterThumbnailCss,
  countActiveEdits,
  hasCustomAdjustments,
  type StudioEditorStep,
  type StudioToolTab,
} from '../lib/studioEditor';
import {
  buildCameraPreviewTransform,
  computeCaptureCropRect,
  formatRecordingClock,
  resolveCameraMirrorState,
  type CameraAspectRatio,
  type CameraCaptureMode,
  type CameraMirrorPreference,
} from '../lib/cameraMath';
import type { TranslationKeys } from '../lib/i18n';
import type { UserMentionTag, UserProfile } from '../types/vibe';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { SongPicker, type SelectedSongValue } from './SongPicker';
import { MediaLibraryPicker } from './MediaLibraryPicker';
import { PeopleTagPicker } from './PeopleTagPicker';
import { canMessageBetweenUsers } from '../lib/chatHelpers';
import { vibeSongPlayer } from '../utils/audioPlayer';
import {
  canCreatePromotionReel,
  sanitizePromoLabel,
  validatePromotionLink,
} from '../lib/promoReels';
import { PromotionReelControls } from './PromotionReelControls';
import type { CreateFormat, SelectedGalleryMedia } from '../lib/createGallery';
import defaultStudioPhoto from '../assets/images/vibe_post_studio_1796239142815.jpg';

interface SnapStudioProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  initialMode?: 'camera' | 'editor';
  initialEditorMedia?: SelectedGalleryMedia | null;
  onConsumeInitialMedia?: () => void;
  onOpenProGallery?: (format: CreateFormat) => void;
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
  initialMode = 'camera',
  initialEditorMedia = null,
  onConsumeInitialMedia,
  onOpenProGallery,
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
  const recordRafRef = useRef<number | null>(null);
  const recordCanvasStreamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'camera' | 'editor'>(initialEditorMedia ? 'editor' : initialMode);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirrorPreference, setMirrorPreference] = useState<CameraMirrorPreference>('auto');
  const [captureMode, setCaptureMode] = useState<CameraCaptureMode>('photo');
  const [aspectRatio, setAspectRatio] = useState<CameraAspectRatio>('full');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [shutterFlash, setShutterFlash] = useState<boolean>(false);
  const [focusReticle, setFocusReticle] = useState<{ x: number; y: number } | null>(null);
  const [flashOn, setFlashOn] = useState(false);
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string>('');
  const [recordedVideoFile, setRecordedVideoFile] = useState<File | null>(null);
  const [cameraError, setCameraError] = useState<string>('');

  // Editor media & filter state
  const [sourceImageSrc, setSourceImageSrc] = useState<string>(defaultStudioPhoto);
  const [editorStep, setEditorStep] = useState<StudioEditorStep>('edit');
  const [studioTab, setStudioTab] = useState<StudioToolTab>('filters');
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

  const [intensity, setIntensity] = useState(DEFAULT_STUDIO_ADJUSTMENTS.intensity);
  const [brightness, setBrightness] = useState(DEFAULT_STUDIO_ADJUSTMENTS.brightness);
  const [contrast, setContrast] = useState(DEFAULT_STUDIO_ADJUSTMENTS.contrast);
  const [saturation, setSaturation] = useState(DEFAULT_STUDIO_ADJUSTMENTS.saturation);
  const [rotation, setRotation] = useState(0);
  const [flipHorizontal, setFlipHorizontal] = useState(false);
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
  const [taggedUsers, setTaggedUsers] = useState<UserMentionTag[]>([]);
  const [publishFormat, setPublishFormat] = useState<'post' | 'story' | 'reel'>('post');
  const [snapSong, setSnapSong] = useState<SelectedSongValue>({
    songTitle: '',
    songArtist: '',
    songUrl: '',
  });
  const [isPromotionReel, setIsPromotionReel] = useState(false);
  const [promoUrl, setPromoUrl] = useState('');
  const [promoLabel, setPromoLabel] = useState('Shop Product');
  const [sendTargetId, setSendTargetId] = useState('');
  const [connections, setConnections] = useState<UserProfile[]>([]);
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
    if (!initialEditorMedia) return;
    if (initialEditorMedia.mediaType === 'video') {
      setRecordedVideoUrl(initialEditorMedia.url);
      setRecordedVideoFile(initialEditorMedia.file || null);
      setPublishFormat(initialEditorMedia.format || 'reel');
    } else {
      setRecordedVideoUrl('');
      setRecordedVideoFile(null);
      setSourceImageSrc(initialEditorMedia.url);
      setPublishFormat(initialEditorMedia.format || 'post');
    }
    setRotation(0);
    setFlipHorizontal(false);
    setEditorStep('edit');
    setMode('editor');
    onConsumeInitialMedia?.();
  }, [initialEditorMedia, onConsumeInitialMedia]);

  useEffect(() => {
    apiFetch<{ users: UserProfile[] }>('/api/social/users')
      .then((d) => {
        const peers = d.users.filter((u) => u.id !== currentUser?.id && canMessageBetweenUsers(u));
        setConnections(peers);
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

  const mirrorState = resolveCameraMirrorState({ facingMode, mirrorPreference });

  function cleanupRecordingPipeline() {
    if (recordRafRef.current !== null) {
      window.cancelAnimationFrame(recordRafRef.current);
      recordRafRef.current = null;
    }
    if (recordCanvasStreamRef.current) {
      for (const track of recordCanvasStreamRef.current.getTracks()) {
        track.stop();
      }
      recordCanvasStreamRef.current = null;
    }
  }

  // Camera stream lifecycle
  async function startCamera(facing: 'user' | 'environment') {
    setCameraError('');
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera is unavailable in this browser context. You can still select photos or videos from your Gallery below.'
      );
      return;
    }

    let stream: MediaStream | null = null;
    const candidates: MediaStreamConstraints[] = [
      { video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: true },
      { video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: true, audio: false },
    ];

    for (const constraints of candidates) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch {
        // Try next relaxed constraint
      }
    }

    if (!stream) {
      setCameraError(
        'Camera permission unavailable in this browser session. You can still upload photos or videos from your Device Gallery & Files below.'
      );
      return;
    }

    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
    }

    const track = stream.getVideoTracks()[0];
    if (track && 'applyConstraints' in track) {
      try {
        await track.applyConstraints({
          advanced: [{ torch: facing === 'environment' && flashOn } as MediaTrackConstraintSet],
        });
      } catch {
        // Torch not supported on desktop/iOS browsers
      }
    }
  }

  function stopCamera() {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    cleanupRecordingPipeline();
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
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
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !('applyConstraints' in track)) return;
    track
      .applyConstraints({
        advanced: [{ torch: facingMode === 'environment' && flashOn } as MediaTrackConstraintSet],
      })
      .catch(() => {});
  }, [flashOn, facingMode]);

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
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 180);

    const crop = computeCaptureCropRect({
      sourceWidth: vid.videoWidth,
      sourceHeight: vid.videoHeight,
      aspectRatio,
      zoom: zoomLevel,
    });

    const c = document.createElement('canvas');
    c.width = crop.outWidth;
    c.height = crop.outHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.save();
    if (mirrorState.shouldMirrorCapture) {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, c.width, c.height);
    ctx.restore();

    setSourceImageSrc(c.toDataURL('image/jpeg', 0.94));
    setRecordedVideoUrl('');
    setRotation(0);
    setFlipHorizontal(false);
    setCropSquare(aspectRatio === '1:1');
    setPublishFormat(aspectRatio === '9:16' ? 'story' : 'post');
    setEditorStep('edit');
    setMode('editor');
    onNotify('Photo captured in Studio preview — edit, save, send in chat, or choose Post.');
  }

  function handleCaptureClick() {
    if (timerSec === 0) {
      executeCapturePhoto();
      return;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
    }
    let remaining = timerSec;
    setCountdown(remaining);
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(0);
        executeCapturePhoto();
      } else {
        setCountdown(remaining);
      }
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

    const vid = videoRef.current;
    let targetStream: MediaStream = streamRef.current;

    // Render live camera frames onto an offscreen canvas so front/back mirroring, aspect ratio,
    // zoom, and live filters are baked identically into the recorded video!
    if (vid && vid.videoWidth && typeof HTMLCanvasElement.prototype.captureStream === 'function') {
      const crop = computeCaptureCropRect({
        sourceWidth: vid.videoWidth,
        sourceHeight: vid.videoHeight,
        aspectRatio,
        zoom: zoomLevel,
      });
      const maxDim = 1080;
      const scaleDown = Math.min(1, maxDim / Math.max(crop.outWidth, crop.outHeight));
      const recCanvas = document.createElement('canvas');
      recCanvas.width = Math.max(2, Math.round(crop.outWidth * scaleDown));
      recCanvas.height = Math.max(2, Math.round(crop.outHeight * scaleDown));
      const recCtx = recCanvas.getContext('2d');

      if (recCtx) {
        const shouldMirror = mirrorState.shouldMirrorCapture;
        const activeFilterCss = [
          buildCanvasFilterString(selectedFilter, { intensity, brightness, contrast, saturation }),
          selectedEffect?.cssFilterExtra || '',
        ]
          .filter(Boolean)
          .join(' ');

        const drawFrame = () => {
          if (!vid || vid.readyState < 2) {
            recordRafRef.current = window.requestAnimationFrame(drawFrame);
            return;
          }
          recCtx.save();
          recCtx.clearRect(0, 0, recCanvas.width, recCanvas.height);
          recCtx.filter = activeFilterCss || 'none';
          if (shouldMirror) {
            recCtx.translate(recCanvas.width, 0);
            recCtx.scale(-1, 1);
          }
          recCtx.drawImage(
            vid,
            crop.sx,
            crop.sy,
            crop.sw,
            crop.sh,
            0,
            0,
            recCanvas.width,
            recCanvas.height
          );
          recCtx.restore();
          recordRafRef.current = window.requestAnimationFrame(drawFrame);
        };
        drawFrame();

        const canvasStream = recCanvas.captureStream(30);
        streamRef.current.getAudioTracks().forEach((audioTrack) => {
          canvasStream.addTrack(audioTrack);
        });
        recordCanvasStreamRef.current = canvasStream;
        targetStream = canvasStream;
      }
    }

    const chunks: BlobPart[] = [];
    const rec = new MediaRecorder(targetStream);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      cleanupRecordingPipeline();
      const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      setRecordedVideoUrl(url);
      setPublishFormat('reel');
      setEditorStep('edit');
      setMode('editor');
      onNotify('Video recorded in Studio preview — not posted yet! Edit, save, or share.');
    };
    recorderRef.current = rec;
    rec.start();
    setRecording(true);
  }

  function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    if (file.type.startsWith('video/')) {
      setRecordedVideoUrl(url);
      setRecordedVideoFile(file);
      setPublishFormat('reel');
    } else {
      setRecordedVideoUrl('');
      setRecordedVideoFile(null);
      setSourceImageSrc(url);
      setPublishFormat('post');
    }
    setRotation(0);
    setFlipHorizontal(false);
    setEditorStep('edit');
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
    if (flipHorizontal) {
      ctx.scale(-1, 1);
    }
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
      if (recordedVideoFile) {
        const up = await uploadFilesToCloud([recordedVideoFile], source, 'public');
        return up.items[0];
      }
      if (recordedVideoUrl.startsWith('/api/media/') || recordedVideoUrl.startsWith('/uploads/')) {
        return {
          id: `existing-${Date.now()}`,
          url: recordedVideoUrl,
          mediaType: 'video' as const,
          source,
          privacy: 'public' as const,
          originalName: 'reel-video.mp4',
          sizeBytes: 0,
          createdAt: Date.now(),
        };
      }
      const res = await fetch(recordedVideoUrl);
      const blob = await res.blob();
      const file = new File([blob], `snap-${Date.now()}.webm`, { type: blob.type || 'video/webm' });
      const up = await uploadFilesToCloud([file], source, 'public');
      return up.items[0];
    }
    const blob = await renderCompositeBlob();
    const file = new File([blob], `snap-${Date.now()}.jpg`, { type: 'image/jpeg' });
    const up = await uploadFilesToCloud([file], source, 'public');
    return up.items[0];
  }

  async function handleAction(target: 'post' | 'story' | 'reel' | 'send') {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!checkPremiumLocksBeforeExport()) return;

    let validatedPromoUrl = '';
    let validatedPromoLabel = '';
    if (target === 'reel' && isPromotionReel) {
      if (!canCreatePromotionReel(currentUser)) {
        onNotify('Promotion Reels unlock at 1,000 followers (always active for Admin).');
        return;
      }
      const linkCheck = validatePromotionLink(promoUrl);
      if (!linkCheck.valid) {
        onNotify(linkCheck.error || 'Enter a valid product link for your Promotion Reel.');
        return;
      }
      validatedPromoUrl = linkCheck.normalizedUrl;
      validatedPromoLabel = sanitizePromoLabel(promoLabel);
    }

    setBusy(true);
    try {
      const uploaded = await uploadEditedSnap(target === 'story' ? 'story' : 'camera');
      const filterDesc = selectedEffect
        ? `${selectedFilter.name} + ${selectedEffect.name}`
        : selectedFilter.name;

      if (target === 'post' || target === 'reel') {
        await apiFetch('/api/social/posts', {
          method: 'POST',
          body: JSON.stringify({
            caption: caption || `Edited with ${filterDesc}`,
            mediaUrl: uploaded.url,
            mediaType: uploaded.mediaType === 'video' ? 'video' : 'image',
            filterName: filterDesc,
            isReel: target === 'reel',
            isPromotion: target === 'reel' && isPromotionReel,
            promoUrl: validatedPromoUrl,
            promoLabel: validatedPromoLabel,
            taggedUserIds: taggedUsers.map((u) => u.id),
            songTitle: snapSong.songTitle,
            songArtist: snapSong.songArtist,
            songUrl: snapSong.songUrl,
          }),
        });
        vibeSongPlayer.stop();
        setTaggedUsers([]);
        setIsPromotionReel(false);
        setPromoUrl('');
        setPromoLabel('Shop Product');
        onNotify(
          target === 'reel'
            ? isPromotionReel
              ? 'Promotion Reel published with product link!'
              : 'Reel published to VIBE TRIBE Reels!'
            : 'Post published to VIBE TRIBE feed!'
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
            mentionIds: taggedUsers.map((u) => u.id),
            songTitle: snapSong.songTitle,
            songArtist: snapSong.songArtist,
            songUrl: snapSong.songUrl,
          }),
        });
        vibeSongPlayer.stop();
        setTaggedUsers([]);
        onNotify('Published to your 24h Story!');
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
        onNotify('Snap sent in chat!');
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

  function handleCycleAspectRatio() {
    setAspectRatio((prev) =>
      prev === 'full' ? '9:16' : prev === '9:16' ? '3:4' : prev === '3:4' ? '1:1' : 'full'
    );
  }

  function handleCycleMirror() {
    const currentMirrored = resolveCameraMirrorState({ facingMode, mirrorPreference }).shouldMirrorPreview;
    const nextPref: CameraMirrorPreference = currentMirrored ? 'natural' : 'mirrored';
    setMirrorPreference(nextPref);
    onNotify(
      nextPref === 'mirrored'
        ? 'Mirror Camera ON — preview & capture match mirror orientation.'
        : 'Mirror Camera OFF — true natural orientation.'
    );
  }

  function handleViewfinderTap(e: React.MouseEvent<HTMLDivElement>) {
    if (cameraError) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    setFocusReticle({ x, y });
    window.setTimeout(() => {
      setFocusReticle((curr) => (curr && curr.x === x && curr.y === y ? null : curr));
    }, 900);
  }

  if (mode === 'camera') {
    const viewfinderAspectClass =
      aspectRatio === '1:1'
        ? 'w-full max-w-[min(92vw,480px)] aspect-square rounded-3xl border border-white/20 shadow-2xl'
        : aspectRatio === '3:4'
          ? 'w-full max-w-[min(94vw,460px)] aspect-[3/4] rounded-3xl border border-white/20 shadow-2xl'
          : aspectRatio === '9:16'
            ? 'h-full max-h-[82dvh] aspect-[9/16] max-w-full rounded-3xl border border-white/20 shadow-2xl'
            : 'w-full h-full';

    const previewTransform = buildCameraPreviewTransform({
      mirrored: mirrorState.shouldMirrorPreview,
      zoom: zoomLevel,
    });

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Full-Screen VIBE TRIBE Camera"
        className="fixed inset-0 z-[70] w-screen h-[100dvh] bg-black flex flex-col justify-between overflow-hidden select-none"
      >
        {/* Full-Screen / Framed Pro Camera Viewfinder */}
        {cameraError ? (
          <div className="absolute inset-0 flex items-center justify-center p-6 bg-gradient-to-b from-[#130D24] via-[#070510] to-black">
            <div className="p-6 rounded-3xl bg-[#141028]/90 border border-white/15 text-center max-w-sm space-y-4 shadow-2xl">
              <div className="w-14 h-14 mx-auto rounded-full bg-violet-500/20 border border-violet-400/35 flex items-center justify-center text-violet-200">
                <Camera className="w-7 h-7" />
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">{cameraError}</p>
              <div className="flex flex-col gap-2.5">
                {onOpenProGallery ? (
                  <button
                    type="button"
                    onClick={() => onOpenProGallery(publishFormat)}
                    className="w-full min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center justify-center gap-2"
                  >
                    <ImagePlus className="w-4 h-4" />
                    Open Creator Gallery
                  </button>
                ) : (
                  <label className="w-full min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer">
                    <ImagePlus className="w-4 h-4" />
                    Open Photo Gallery
                    <input
                      type="file"
                      accept="image/*,video/*"
                      onChange={handleGalleryUpload}
                      className="sr-only"
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => setMode('editor')}
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                >
                  Open Studio Editor
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            data-testid="camera-viewfinder"
            data-facing={facingMode}
            data-mirrored={String(mirrorState.shouldMirrorPreview)}
            data-zoom={String(zoomLevel)}
            data-aspect={aspectRatio}
            onClick={handleViewfinderTap}
            className="absolute inset-0 flex items-center justify-center bg-black"
          >
            <div className={`relative overflow-hidden bg-black transition-all duration-200 ${viewfinderAspectClass}`}>
              <video
                ref={videoRef}
                data-testid="camera-preview-video"
                autoPlay
                playsInline
                muted
                style={{
                  filter: combinedCssFilter,
                  transform: previewTransform,
                }}
                className="w-full h-full object-cover transition-transform duration-100 ease-out"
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

              {/* Rule of Thirds 3x3 Grid */}
              {showGrid && (
                <div
                  data-testid="camera-grid-overlay"
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                >
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
                </div>
              )}

              {/* Tap-to-Focus Reticle */}
              {focusReticle && (
                <div
                  aria-hidden="true"
                  style={{ left: `${focusReticle.x}%`, top: `${focusReticle.y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-xl border-2 border-amber-300 shadow-[0_0_14px_rgba(252,211,77,0.65)] pointer-events-none animate-ping"
                />
              )}
            </div>
          </div>
        )}

        {/* Shutter Blink & Front Retina Screen-Flash Glow */}
        {shutterFlash && (
          <div
            aria-hidden="true"
            className={`absolute inset-0 z-40 pointer-events-none ${
              flashOn && facingMode === 'user' ? 'bg-amber-50/95' : 'bg-white/75'
            }`}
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
        <div className="relative z-20 pt-[max(0.85rem,var(--vt-safe-top))] px-3.5 sm:px-5 bg-gradient-to-b from-black/80 via-black/35 to-transparent pb-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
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
              className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-black/80"
            >
              <X className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setMode('editor')}
              className="min-h-[44px] px-3.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 hover:bg-black/80 whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5 text-violet-300" />
              Studio
            </button>
          </div>

          {recording ? (
            <div className="px-3.5 py-1.5 rounded-full bg-rose-600/95 text-white text-xs font-bold tabular-nums flex items-center gap-2 shadow-lg animate-pulse">
              <span className="w-2 h-2 rounded-full bg-white" />
              REC {formatRecordingClock(recordingSec)}
            </div>
          ) : (
            <span className="text-[11px] font-medium text-white/85 truncate max-w-[140px] sm:max-w-[200px]">
              {facingMode === 'user' ? 'Front' : 'Back'} · {mirrorState.label}
            </span>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFlashOn((f) => !f)}
              aria-label="Toggle flash"
              aria-pressed={flashOn}
              className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center backdrop-blur-md border border-white/15 transition-colors ${
                flashOn ? 'bg-amber-400 text-slate-950' : 'bg-black/55 text-white hover:bg-black/80'
              }`}
            >
              <Zap className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTimerSec((s) => (s === 0 ? 3 : s === 3 ? 10 : 0))}
              aria-label="Photo timer"
              className="min-h-[44px] px-3 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md border border-white/15 text-xs font-medium text-white flex items-center gap-1 whitespace-nowrap"
            >
              <Timer className="w-4 h-4" />
              <span className="tabular-nums">{timerSec === 0 ? 'Off' : `${timerSec}s`}</span>
            </button>
          </div>
        </div>

        {/* Right-Edge Pro Camera Rail (Mirror, Grid, Aspect Ratio) */}
        {!cameraError && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2.5">
            <button
              type="button"
              data-testid="camera-mirror-toggle"
              onClick={handleCycleMirror}
              aria-label={mirrorState.shouldMirrorPreview ? 'Disable mirror orientation' : 'Enable mirror orientation'}
              aria-pressed={mirrorState.shouldMirrorPreview}
              title={mirrorState.label}
              className={`min-h-[44px] min-w-[44px] px-2 rounded-2xl backdrop-blur-md border flex flex-col items-center justify-center gap-0.5 transition-colors ${
                mirrorState.shouldMirrorPreview
                  ? 'bg-violet-600/80 border-violet-300/60 text-white'
                  : 'bg-black/60 border-white/15 text-slate-200 hover:bg-black/80'
              }`}
            >
              <FlipHorizontal2 className="w-4 h-4" />
              <span className="text-[9px] font-semibold leading-none">
                {mirrorState.shouldMirrorPreview ? 'Mirror' : 'Normal'}
              </span>
            </button>

            <button
              type="button"
              data-testid="camera-grid-toggle"
              onClick={() => setShowGrid((g) => !g)}
              aria-label="Toggle 3x3 framing grid"
              aria-pressed={showGrid}
              title="3x3 Framing Grid"
              className={`min-h-[44px] min-w-[44px] px-2 rounded-2xl backdrop-blur-md border flex flex-col items-center justify-center gap-0.5 transition-colors ${
                showGrid
                  ? 'bg-violet-600/80 border-violet-300/60 text-white'
                  : 'bg-black/60 border-white/15 text-slate-200 hover:bg-black/80'
              }`}
            >
              <Grid3x3 className="w-4 h-4" />
              <span className="text-[9px] font-semibold leading-none">Grid</span>
            </button>

            <button
              type="button"
              data-testid="camera-aspect-toggle"
              onClick={handleCycleAspectRatio}
              aria-label={`Aspect ratio ${aspectRatio}`}
              title="Cycle Aspect Ratio"
              className="min-h-[44px] min-w-[44px] px-2 rounded-2xl bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/15 text-white flex flex-col items-center justify-center gap-0.5"
            >
              <Maximize className="w-3.5 h-3.5" />
              <span className="text-[9px] font-bold leading-none tabular-nums uppercase">
                {aspectRatio}
              </span>
            </button>
          </div>
        )}

        {/* Bottom Fullscreen Camera Controls + Zoom + Filter Strip + Mode Switcher + Shutter Dock */}
        <div className="relative z-20 pb-[max(1.1rem,var(--vt-safe-bottom))] pt-6 px-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2.5">
          {/* Optical / Digital Zoom Bar */}
          {!cameraError && (
            <div className="flex items-center justify-center gap-1.5">
              {[1, 1.5, 2, 3].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoomLevel(z)}
                  aria-label={`Zoom ${z}x`}
                  aria-pressed={zoomLevel === z}
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold tabular-nums transition-colors border ${
                    zoomLevel === z
                      ? 'bg-white text-slate-950 border-white'
                      : 'bg-black/55 text-slate-200 border-white/15 hover:bg-black/80'
                  }`}
                >
                  {z}x
                </button>
              ))}
            </div>
          )}

          {/* Live Quick Filter Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 justify-start sm:justify-center no-scrollbar">
            {ALL_CATALOG_FILTERS.slice(0, 14).map((f) => {
              const active = selectedFilter.id === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => handleSelectFilter(f)}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-all ${
                    active
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-white/40 text-white'
                      : 'bg-black/55 border-white/15 text-slate-200 hover:bg-black/80'
                  }`}
                >
                  {f.name}
                </button>
              );
            })}
          </div>

          {/* Photo / Video Capture Mode Switcher */}
          <div className="flex items-center justify-center">
            <div
              role="tablist"
              aria-label="Camera capture mode"
              className="inline-flex items-center gap-1 p-1 rounded-full bg-black/65 border border-white/15 backdrop-blur-md"
            >
              {(
                [
                  ['photo', 'Photo'],
                  ['video', 'Video'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={captureMode === m}
                  disabled={recording}
                  onClick={() => setCaptureMode(m)}
                  className={`min-h-[32px] px-4 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                    captureMode === m
                      ? 'bg-white text-slate-950'
                      : 'text-slate-300 hover:text-white disabled:opacity-40'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Pro 3-Slot Shutter Dock (Gallery | Big Primary Shutter | Flip Front/Back) */}
          <div className="flex items-center justify-center gap-8 sm:gap-12 pt-0.5">
            {onOpenProGallery ? (
              <button
                type="button"
                data-testid="camera-open-gallery-btn"
                onClick={() => onOpenProGallery(captureMode === 'video' ? 'reel' : publishFormat)}
                className="flex flex-col items-center gap-1 group"
              >
                <span className="w-12 h-12 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center group-hover:bg-black/90">
                  <ImagePlus className="w-5 h-5 text-violet-300" />
                </span>
                <span className="text-[11px] font-semibold text-white">Gallery</span>
              </button>
            ) : (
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
            )}

            {captureMode === 'photo' ? (
              <button
                type="button"
                data-testid="camera-shutter-btn"
                onClick={handleCaptureClick}
                aria-label="Capture Photo"
                className="flex flex-col items-center gap-1 group"
              >
                <span className="w-[74px] h-[74px] rounded-full border-4 border-white p-1 flex items-center justify-center shadow-2xl group-active:scale-95 transition-transform">
                  <span className="w-full h-full rounded-full bg-white flex items-center justify-center text-[#0B1026]">
                    <Camera className="w-6 h-6" />
                  </span>
                </span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="camera-record-btn"
                onClick={handleToggleRecord}
                aria-label={recording ? 'Stop Recording' : 'Start Recording Video'}
                className="flex flex-col items-center gap-1 group"
              >
                <span
                  className={`w-[74px] h-[74px] rounded-full border-4 p-1.5 flex items-center justify-center shadow-2xl group-active:scale-95 transition-all ${
                    recording ? 'border-rose-400 animate-pulse' : 'border-white'
                  }`}
                >
                  {recording ? (
                    <span className="w-7 h-7 rounded-md bg-rose-600 flex items-center justify-center text-white">
                      <Square className="w-4 h-4 fill-white" />
                    </span>
                  ) : (
                    <span className="w-full h-full rounded-full bg-rose-600 flex items-center justify-center text-white">
                      <Video className="w-6 h-6" />
                    </span>
                  )}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="camera-flip-btn"
              disabled={recording}
              onClick={() => {
                setFacingMode((m) => (m === 'user' ? 'environment' : 'user'));
                setMirrorPreference('auto');
              }}
              aria-label={`Switch to ${facingMode === 'user' ? 'back' : 'front'} camera`}
              className="flex flex-col items-center gap-1 group disabled:opacity-40"
            >
              <span className="w-12 h-12 rounded-full bg-black/70 border border-white/25 text-white flex items-center justify-center group-hover:bg-black/90">
                <SwitchCamera className="w-5 h-5 text-pink-300" />
              </span>
              <span className="text-[11px] font-semibold text-white">
                {facingMode === 'user' ? 'Front' : 'Back'}
              </span>
            </button>
          </div>
        </div>
        <canvas ref={canvasRef} className="hidden" />
      </div>
    );
  }

  const activeEditsCount = countActiveEdits({
    filterId: selectedFilter.id,
    defaultFilterId: INITIAL_FILTERS[0].id,
    hasEffect: Boolean(selectedEffect),
    hasTemplate: Boolean(selectedTemplate),
    adjustments: { intensity, brightness, contrast, saturation },
    rotation,
    flipHorizontal,
    cropSquare,
    hasOverlayText: Boolean(overlayText.trim()),
    stickersCount: placedStickers.length,
  });

  function renderPreviewStage(compactForPublish = false) {
    return (
      <div
        style={
          selectedTemplate
            ? { background: selectedTemplate.bgGradient, borderColor: tplAccentColor }
            : undefined
        }
        className="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-[#070511] border border-white/15 transition-colors shadow-xl"
      >
        {recordedVideoUrl ? (
          <div
            className={`relative flex items-center justify-center bg-black ${
              compactForPublish
                ? 'h-48 sm:h-64'
                : 'h-[27dvh] min-h-[175px] max-h-[245px] sm:h-[340px] lg:h-auto lg:min-h-[360px] lg:max-h-[480px]'
            }`}
          >
            <video
              src={recordedVideoUrl}
              controls
              playsInline
              style={{ filter: combinedCssFilter }}
              className="w-full h-full object-contain mx-auto"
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
          <div
            className={`relative flex items-center justify-center overflow-hidden bg-black ${
              compactForPublish
                ? 'h-52 sm:h-72'
                : 'h-[27dvh] min-h-[175px] max-h-[245px] sm:h-[340px] lg:h-auto lg:min-h-[360px] lg:max-h-[480px]'
            }`}
          >
            <img
              src={sourceImageSrc}
              alt="Edited photo preview"
              style={{
                filter: combinedCssFilter,
                transform: `rotate(${rotation}deg)${flipHorizontal ? ' scaleX(-1)' : ''}`,
                aspectRatio: cropSquare ? '1 / 1' : undefined,
              }}
              className={`h-full w-full ${cropSquare ? 'object-cover max-w-[460px]' : 'object-contain'}`}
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
                    transform: `rotate(${rotation}deg)${flipHorizontal ? ' scaleX(-1)' : ''}`,
                    aspectRatio: cropSquare ? '1 / 1' : undefined,
                  }}
                  className={`h-full w-full ${cropSquare ? 'object-cover max-w-[460px]' : 'object-contain'}`}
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
                className="absolute bottom-3 inset-x-3 rounded-2xl bg-[#070913]/75 backdrop-blur-md border px-3 py-2 text-center pointer-events-none"
              >
                <p style={{ color: tplTextColor }} className="font-display text-sm sm:text-lg font-bold leading-tight">
                  {tplHeadline}
                </p>
                <p style={{ color: tplAccentColor }} className="text-[11px] font-semibold mt-0.5">
                  {tplSubline}
                </p>
              </div>
            )}

            {overlayText && !selectedTemplate && (
              <div className="absolute bottom-4 inset-x-4 text-center pointer-events-none">
                <span className="px-3 py-1 rounded-lg bg-black/55 text-white font-display text-base sm:text-xl font-bold">
                  {overlayText}
                </span>
              </div>
            )}

            {placedStickers.map((s, idx) => (
              <span
                key={idx}
                style={{ left: `${s.x}%`, top: `${s.y}%` }}
                className="absolute text-2xl sm:text-3xl -translate-x-1/2 -translate-y-1/2 pointer-events-none"
              >
                {s.emoji}
              </span>
            ))}

            {/* Subtle Active Look Tag Overlay */}
            <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
              <span className="px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md text-[11px] font-medium text-white truncate max-w-[65%]">
                {selectedFilter.name}
                {selectedEffect ? ` + ${selectedEffect.name}` : ''}
              </span>
              {activeEditsCount > 0 && (
                <span className="px-2 py-1 rounded-lg bg-violet-600/80 backdrop-blur-md text-[10px] font-semibold text-white tabular-nums">
                  {activeEditsCount} edit{activeEditsCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Quick Studio Action Bar (Always Attached Under Preview) */}
        {!compactForPublish && (
          <>
            <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 bg-[#131026] border-t border-white/10 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="min-h-[34px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-medium text-white flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Rotate
                </button>
                <button
                  type="button"
                  onClick={() => setFlipHorizontal((f) => !f)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
                    flipHorizontal ? 'bg-violet-500/30 text-violet-200 border border-violet-400/40' : 'bg-white/5 hover:bg-white/10 text-white'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" /> Flip
                </button>
                <button
                  type="button"
                  onClick={() => setCropSquare((c) => !c)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
                    cropSquare ? 'bg-violet-500/30 text-violet-200 border border-violet-400/40' : 'bg-white/5 text-white'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" /> {cropSquare ? '1:1' : 'Original'}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawMode((d) => !d)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
                    drawMode ? 'bg-pink-500/30 text-pink-200 border border-pink-400/40' : 'bg-white/5 text-white'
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
                    className="w-7 h-7 rounded-lg bg-transparent cursor-pointer shrink-0"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setCompareBefore((b) => !b)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
                    compareBefore ? 'bg-violet-500/30 text-violet-200 border border-violet-400/40' : 'bg-white/5 text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" /> Compare
                </button>
              </div>

              <button
                type="button"
                onClick={handleAiGrade}
                className="min-h-[34px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-semibold text-white flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto Grade
              </button>
            </div>

            {compareBefore && (
              <div className="px-3 py-2 bg-[#0D0A1B] border-t border-white/5 flex items-center gap-3">
                <span className="text-[11px] text-slate-400">Before</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={compareSplit}
                  onChange={(e) => setCompareSplit(Number(e.target.value))}
                  aria-label="Before and after split slider"
                  className="flex-1 accent-violet-500"
                />
                <span className="text-[11px] text-slate-400">After</span>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div data-testid="pro-post-studio" className="space-y-3 sm:space-y-5">
      {/* Compact Top Studio Navigation Bar (Instagram/CapCut 2-Step Header) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl sm:rounded-3xl bg-[#131026] border border-white/10 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex items-center gap-2 min-w-0">
          {editorStep === 'publish' ? (
            <button
              type="button"
              onClick={() => setEditorStep('edit')}
              className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              Edit Media
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMode('camera')}
              className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <Camera className="w-4 h-4 text-pink-300" />
              Camera
            </button>
          )}

          {onOpenProGallery ? (
            <button
              type="button"
              data-testid="studio-open-gallery-btn"
              onClick={() => onOpenProGallery(publishFormat)}
              className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-xs font-medium text-slate-100 flex items-center gap-1.5 whitespace-nowrap"
            >
              <ImagePlus className="w-4 h-4 text-violet-300" />
              <span>Gallery</span>
            </button>
          ) : (
            <label className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <ImagePlus className="w-4 h-4 text-violet-300" />
              <span>Gallery</span>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={handleGalleryUpload}
                className="sr-only"
              />
            </label>
          )}
        </div>

        {/* Step Indicator Switch */}
        <div className="hidden sm:flex items-center p-1 rounded-xl bg-[#0B0918] border border-white/10">
          <button
            type="button"
            onClick={() => setEditorStep('edit')}
            className={`h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              editorStep === 'edit'
                ? 'bg-white/15 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            1. Edit &amp; Filters
          </button>
          <button
            type="button"
            onClick={() => setEditorStep('publish')}
            className={`h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              editorStep === 'publish'
                ? 'bg-white/15 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            2. Caption &amp; Post
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {editorStep === 'edit' ? (
            <button
              type="button"
              data-testid="studio-next-publish"
              onClick={() => setEditorStep('publish')}
              className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white flex items-center gap-1.5 shadow-lg whitespace-nowrap"
            >
              <span>Next</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction(publishFormat)}
              className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white flex items-center gap-1.5 shadow-lg whitespace-nowrap disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              <span>
                {busy
                  ? 'Sharing...'
                  : publishFormat === 'reel'
                    ? 'Share Reel'
                    : publishFormat === 'story'
                      ? 'Share Story'
                      : 'Share Post'}
              </span>
            </button>
          )}
        </div>
      </div>

      {editorStep === 'edit' ? (
        /* STEP 1: Split-Screen Pro Editor — Pinned Sticky Preview on Mobile + Instant Bottom Tool Dock */
        <div className="flex flex-col lg:grid lg:grid-cols-12 gap-3 sm:gap-5 items-start">
          {/* Pinned Live Preview Stage (stays visible right above Filters/Adjustments with ZERO scroll!) */}
          <div
            data-testid="studio-sticky-preview"
            className="w-full lg:col-span-7 sticky top-[calc(58px+var(--vt-safe-top))] lg:top-20 z-20 bg-[#0B0A1A] pb-1 lg:pb-0"
          >
            {renderPreviewStage(false)}
          </div>

          {/* Interactive Tool Dock directly under/beside the Preview */}
          <div className="w-full lg:col-span-5 rounded-2xl sm:rounded-3xl bg-[#131026] border border-white/10 p-2.5 sm:p-5 space-y-2.5 sm:space-y-3.5">
            {/* Pro Tool Category Tabs */}
            <div
              role="tablist"
              aria-label="Studio editing tools"
              className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-[#0B0918] border border-white/10"
            >
              {(
                [
                  { id: 'filters', label: 'Filters', icon: Sliders },
                  { id: 'effects', label: 'Effects', icon: Layers },
                  { id: 'templates', label: 'Frames', icon: LayoutTemplate },
                  { id: 'adjust', label: 'Adjust', icon: Sparkles },
                  { id: 'overlay', label: 'Text', icon: TypeIcon },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = studioTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStudioTab(tab.id)}
                    className={`min-h-[42px] px-1 rounded-xl text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {studioTab === 'filters' && (
              <div className="space-y-3">
                {/* Horizontal Live Visual Filter Preview Strip (Instagram-style instant preview strip!) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Live Filter Preview ({filteredCatalog.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFavFiltersOnly((v) => !v)}
                      aria-label="Filter favourite presets"
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 border ${
                        showFavFiltersOnly
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : 'bg-[#0B0918] border-white/10 text-slate-300'
                      }`}
                    >
                      <Star className={`w-3 h-3 ${showFavFiltersOnly ? 'fill-amber-300 text-amber-300' : ''}`} />
                      Saved ({favFilterIds.length})
                    </button>
                  </div>

                  <div className="flex items-stretch gap-2 overflow-x-auto pb-1.5">
                    {filteredCatalog.slice(0, 36).map((filter) => {
                      const locked = !canUseFilter(filter, isPremium);
                      const active = selectedFilter.id === filter.id;
                      const thumbFilter = buildFilterThumbnailCss(filter);
                      return (
                        <button
                          key={`strip-${filter.id}`}
                          type="button"
                          onClick={() => handleSelectFilter(filter)}
                          className={`w-[72px] shrink-0 rounded-xl p-1 border text-center transition-all ${
                            active
                              ? 'bg-violet-500/25 border-pink-400 ring-1 ring-pink-400/60'
                              : 'bg-[#0D0A1B] border-white/10 hover:border-white/25'
                          }`}
                        >
                          <div className="relative w-full h-14 rounded-lg overflow-hidden bg-black">
                            {recordedVideoUrl ? (
                              <div
                                style={{ filter: thumbFilter }}
                                className="w-full h-full bg-gradient-to-br from-violet-500 via-pink-500 to-amber-400"
                              />
                            ) : (
                              <img
                                src={sourceImageSrc}
                                alt={filter.name}
                                style={{ filter: thumbFilter }}
                                className="w-full h-full object-cover"
                              />
                            )}
                            {locked && (
                              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/75 flex items-center justify-center">
                                <Lock className="w-2.5 h-2.5 text-pink-300" />
                              </span>
                            )}
                          </div>
                          <span className="block text-[10px] font-semibold text-white truncate mt-1">
                            {filter.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Search + 20 Category Filter Bar */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder={`Search ${ALL_CATALOG_FILTERS.length} filters across 20 styles...`}
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
                  />
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {(['All', ...FILTER_CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 ${
                        selectedCategory === cat
                          ? 'bg-violet-500/35 text-violet-100 border border-violet-400/50'
                          : 'bg-[#0B0918] text-slate-400 border border-white/5 hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {recentFilters.length > 0 && !filterQuery && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span className="text-[10px] text-slate-400 shrink-0">Recent:</span>
                    {recentFilters.map((rf) => (
                      <button
                        key={rf.id}
                        type="button"
                        onClick={() => handleSelectFilter(rf)}
                        className={`px-2 py-0.5 rounded-md text-[11px] whitespace-nowrap shrink-0 border ${
                          selectedFilter.id === rf.id
                            ? 'bg-pink-500/25 border-pink-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        {rf.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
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
                  <p className="text-xs text-slate-300 font-semibold">{EFFECTS_CATALOG.length} Visual Effects</p>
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
                            {fx.tier === 'free' ? 'Free' : 'Pro'}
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
                  <p className="text-xs text-slate-300 font-semibold">{TEMPLATES_CATALOG.length} Story &amp; Frame Templates</p>
                  {selectedTemplate && (
                    <button
                      type="button"
                      onClick={() => handleSelectTemplate(null)}
                      className="text-xs text-pink-300 hover:text-white"
                    >
                      Remove Frame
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

                <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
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

            {studioTab === 'adjust' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-200">Color &amp; Tone Adjustments</p>
                  {hasCustomAdjustments({ intensity, brightness, contrast, saturation }) && (
                    <button
                      type="button"
                      onClick={() => {
                        setIntensity(DEFAULT_STUDIO_ADJUSTMENTS.intensity);
                        setBrightness(DEFAULT_STUDIO_ADJUSTMENTS.brightness);
                        setContrast(DEFAULT_STUDIO_ADJUSTMENTS.contrast);
                        setSaturation(DEFAULT_STUDIO_ADJUSTMENTS.saturation);
                      }}
                      className="text-xs text-pink-300 hover:text-white flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  )}
                </div>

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
            )}

            {studioTab === 'overlay' && (
              <div className="space-y-3.5">
                <div>
                  <label htmlFor="studio-overlay-text" className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Overlay Text on Media
                  </label>
                  <div className="flex items-center gap-2">
                    <TypeIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="studio-overlay-text"
                      type="text"
                      value={overlayText}
                      onChange={(e) => setOverlayText(e.target.value)}
                      placeholder="Type text to place on photo..."
                      className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <Smile className="w-4 h-4 text-pink-300" /> Stickers &amp; Emojis
                    </span>
                    {(placedStickers.length > 0 || drawMode || overlayText) && (
                      <button
                        type="button"
                        onClick={() => {
                          setOverlayText('');
                          setPlacedStickers([]);
                          const c = drawCanvasRef.current;
                          if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                        }}
                        className="text-xs text-rose-300 hover:text-white"
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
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
                        className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/15 text-base"
                      >
                        {em}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setStickerPickerOpen(true)}
                      className="px-3 h-9 rounded-xl bg-violet-500/20 border border-violet-400/30 text-xs font-semibold text-violet-200 hover:bg-violet-500/35"
                    >
                      + 100+ Emojis
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* STEP 2: Clean Publish Screen (Caption, Music, Tag People, Format & Share) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-3">
            {renderPreviewStage(true)}
            <div className="flex items-center justify-between px-1 text-xs text-slate-400">
              <span>Filter: <strong className="text-slate-200">{selectedFilter.name}</strong></span>
              <button
                type="button"
                onClick={() => setEditorStep('edit')}
                className="text-violet-300 hover:text-white font-semibold"
              >
                Adjust Look
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-3xl bg-[#131026] border border-white/10 p-4 sm:p-6 space-y-4">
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

            <div>
              <label htmlFor="studio-caption" className="block text-xs text-slate-300 mb-1.5">
                Caption &amp; Hashtags
              </label>
              <textarea
                id="studio-caption"
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={`Write a caption for your ${publishFormat.toUpperCase()}...`}
                className="w-full p-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500 resize-none"
              />
            </div>

            <PeopleTagPicker
              label="Tag People (@)"
              selected={taggedUsers}
              onChange={setTaggedUsers}
              placeholder="Search @username to tag..."
            />

            <SongPicker
              value={snapSong}
              onChange={setSnapSong}
              onNotify={onNotify}
              compact
              contextLabel={
                publishFormat === 'reel'
                  ? 'Reel'
                  : publishFormat === 'story'
                    ? 'Story'
                    : 'Post'
              }
            />

            {publishFormat === 'reel' && (
              <PromotionReelControls
                currentUser={currentUser}
                isPromotion={isPromotionReel}
                promoUrl={promoUrl}
                promoLabel={promoLabel}
                onTogglePromotion={setIsPromotionReel}
                onChangePromoUrl={setPromoUrl}
                onChangePromoLabel={setPromoLabel}
                idPrefix="studio-reel-promo"
              />
            )}

            <p className="text-[11px] text-slate-400">
              Captured photos &amp; videos stay in Studio preview until you publish or export.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleSaveToDevice}
                className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {t.saveToDevice}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction(publishFormat)}
                className="min-h-[44px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-lg"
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

            {connections.length > 0 && (
              <div className="flex items-center gap-2 pt-3 border-t border-white/10">
                <select
                  aria-label="Select connection to send snap"
                  value={sendTargetId}
                  onChange={(e) => setSendTargetId(e.target.value)}
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                >
                  {connections.map((f) => (
                    <option key={f.id} value={f.id}>
                      Send in Chat to {f.displayName} (@{f.username})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAction('send')}
                  className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </div>
            )}
          </div>
        </div>
      )}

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
