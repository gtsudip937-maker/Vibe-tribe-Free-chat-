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
  Undo2,
  Trash2,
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
  buildExtendedFilterCss,
  buildFilterThumbnailCss,
  computeAspectCropDimensions,
  countActiveEdits,
  getCropAspectCss,
  hasCustomAdjustments,
  type StudioAdjustParam,
  type StudioCropAspect,
  type StudioEditorStep,
  type StudioTextStyle,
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
  const [warmth, setWarmth] = useState(DEFAULT_STUDIO_ADJUSTMENTS.warmth);
  const [fade, setFade] = useState(DEFAULT_STUDIO_ADJUSTMENTS.fade);
  const [vignette, setVignette] = useState(DEFAULT_STUDIO_ADJUSTMENTS.vignette);
  const [softBlur, setSoftBlur] = useState(DEFAULT_STUDIO_ADJUSTMENTS.softBlur);
  const [activeAdjustParam, setActiveAdjustParam] = useState<StudioAdjustParam>('brightness');
  const [rotation, setRotation] = useState(0);
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const [cropAspect, setCropAspect] = useState<StudioCropAspect>('original');
  const [showAllFiltersDrawer, setShowAllFiltersDrawer] = useState(false);
  const [compareBefore, setCompareBefore] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);

  // Overlays: Draggable Styled Text, Draggable Stickers, Brush Draw with Undo
  const [overlayText, setOverlayText] = useState('');
  const [textStyle, setTextStyle] = useState<StudioTextStyle>('pill');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [textPos, setTextPos] = useState<{ x: number; y: number }>({ x: 50, y: 80 });
  const [placedStickers, setPlacedStickers] = useState<Array<{ emoji: string; x: number; y: number }>>([]);
  const [draggingItem, setDraggingItem] = useState<{ kind: 'text' | 'sticker'; index?: number } | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [drawColor, setDrawColor] = useState('#FFFFFF');
  const [drawSize, setDrawSize] = useState<number>(6);
  const [isDrawing, setIsDrawing] = useState(false);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [showHudGrid, setShowHudGrid] = useState(false);
  const drawHistoryRef = useRef<string[]>([]);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const cropSquare = cropAspect === '1:1';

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
    onFullscreenChange?.(mode === 'camera' || (mode === 'editor' && editorStep === 'edit'));
    if (mode === 'camera') {
      startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [mode, facingMode, editorStep]);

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
    setCropAspect(aspectRatio === '1:1' ? '1:1' : aspectRatio === '9:16' ? '9:16' : aspectRatio === '3:4' ? '4:5' : 'original');
    setPublishFormat(aspectRatio === '9:16' ? 'story' : 'post');
    setEditorStep('edit');
    setMode('editor');
    onNotify('Photo ready in Instagram-style HUD Editor!');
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
    const cropRect = computeAspectCropDimensions(img.width, img.height, cropAspect);
    const rotated = rotation % 180 !== 0;
    out.width = rotated ? cropRect.sh : cropRect.sw;
    out.height = rotated ? cropRect.sw : cropRect.sh;

    const ctx = out.getContext('2d')!;
    ctx.save();
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    if (flipHorizontal) {
      ctx.scale(-1, 1);
    }
    ctx.filter = buildExtendedFilterCss(
      selectedFilter,
      { intensity, brightness, contrast, saturation, warmth, fade, vignette, softBlur },
      selectedEffect?.cssFilterExtra,
      selectedEffect?.blurPx
    );
    ctx.drawImage(
      img,
      cropRect.sx,
      cropRect.sy,
      cropRect.sw,
      cropRect.sh,
      -cropRect.sw / 2,
      -cropRect.sh / 2,
      cropRect.sw,
      cropRect.sh
    );
    ctx.restore();

    if (selectedFilter.tint) {
      ctx.fillStyle = selectedFilter.tint;
      ctx.fillRect(0, 0, out.width, out.height);
    }

    if (vignette > 0) {
      const grad = ctx.createRadialGradient(
        out.width / 2,
        out.height / 2,
        Math.min(out.width, out.height) * 0.28,
        out.width / 2,
        out.height / 2,
        Math.max(out.width, out.height) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vignette / 115).toFixed(2)})`);
      ctx.fillStyle = grad;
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

    if (overlayText.trim() && !selectedTemplate) {
      const tx = (textPos.x / 100) * out.width;
      const ty = (textPos.y / 100) * out.height;
      const fontSize = Math.max(24, Math.round(out.width * 0.052));
      ctx.save();
      ctx.font = `700 ${fontSize}px Outfit, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (textStyle === 'pill') {
        const metrics = ctx.measureText(overlayText);
        const padX = Math.round(fontSize * 0.55);
        const boxW = metrics.width + padX * 2;
        const boxH = Math.round(fontSize * 1.45);
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.beginPath();
        ctx.roundRect(tx - boxW / 2, ty - boxH / 2, boxW, boxH, Math.round(fontSize * 0.35));
        ctx.fill();
      } else if (textStyle === 'neon') {
        ctx.shadowColor = textColor === '#FFFFFF' ? '#EC4899' : textColor;
        ctx.shadowBlur = 24;
      } else if (textStyle === 'outline') {
        ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.14));
        ctx.strokeStyle = 'rgba(0,0,0,0.9)';
        ctx.strokeText(overlayText, tx, ty);
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = 12;
      }
      ctx.fillStyle = textColor;
      ctx.fillText(overlayText, tx, ty);
      ctx.restore();
    }

    for (const s of placedStickers) {
      ctx.save();
      ctx.font = `${Math.max(32, Math.round(out.width * 0.068))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.emoji, (s.x / 100) * out.width, (s.y / 100) * out.height);
      ctx.restore();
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

  const combinedCssFilter = buildExtendedFilterCss(
    selectedFilter,
    { intensity, brightness, contrast, saturation, warmth, fade, vignette, softBlur },
    selectedEffect?.cssFilterExtra,
    selectedEffect?.blurPx
  );

  function pushDrawHistory() {
    if (!drawCanvasRef.current) return;
    try {
      const snap = drawCanvasRef.current.toDataURL('image/png');
      drawHistoryRef.current = [...drawHistoryRef.current.slice(-14), snap];
    } catch {
      // Ignore
    }
  }

  function handleUndoDraw() {
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const prev = drawHistoryRef.current.pop();
    ctx.clearRect(0, 0, c.width, c.height);
    if (!prev) return;
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0);
    img.src = prev;
  }

  function handleClearDraw() {
    const c = drawCanvasRef.current;
    if (!c) return;
    pushDrawHistory();
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  }

  function handleResetAllEdits() {
    setSelectedFilter(INITIAL_FILTERS[0]);
    setSelectedEffect(null);
    setSelectedTemplate(null);
    setIntensity(DEFAULT_STUDIO_ADJUSTMENTS.intensity);
    setBrightness(DEFAULT_STUDIO_ADJUSTMENTS.brightness);
    setContrast(DEFAULT_STUDIO_ADJUSTMENTS.contrast);
    setSaturation(DEFAULT_STUDIO_ADJUSTMENTS.saturation);
    setWarmth(DEFAULT_STUDIO_ADJUSTMENTS.warmth);
    setFade(DEFAULT_STUDIO_ADJUSTMENTS.fade);
    setVignette(DEFAULT_STUDIO_ADJUSTMENTS.vignette);
    setSoftBlur(DEFAULT_STUDIO_ADJUSTMENTS.softBlur);
    setRotation(0);
    setFlipHorizontal(false);
    setCropAspect('original');
    setOverlayText('');
    setPlacedStickers([]);
    setTextPos({ x: 50, y: 80 });
    drawHistoryRef.current = [];
    const c = drawCanvasRef.current;
    if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    onNotify('All photo edits reset.');
  }

  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawMode || !drawCanvasRef.current) return;
    pushDrawHistory();
    setIsDrawing(true);
    const rect = drawCanvasRef.current.getBoundingClientRect();
    const ctx = drawCanvasRef.current.getContext('2d')!;
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = drawSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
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

  function handleStagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingItem || !stageBoxRef.current) return;
    const rect = stageBoxRef.current.getBoundingClientRect();
    const x = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(8, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    if (draggingItem.kind === 'text') {
      setTextPos({ x, y });
    } else if (draggingItem.kind === 'sticker' && typeof draggingItem.index === 'number') {
      const idx = draggingItem.index;
      setPlacedStickers((prev) => prev.map((s, i) => (i === idx ? { ...s, x, y } : s)));
    }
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
              <Crop className="w-3.5 h-3.5" />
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

  const currentAdjustments = {
    intensity,
    brightness,
    contrast,
    saturation,
    warmth,
    fade,
    vignette,
    softBlur,
  };

  const activeEditsCount = countActiveEdits({
    filterId: selectedFilter.id,
    defaultFilterId: INITIAL_FILTERS[0].id,
    hasEffect: Boolean(selectedEffect),
    hasTemplate: Boolean(selectedTemplate),
    adjustments: currentAdjustments,
    rotation,
    flipHorizontal,
    cropSquare,
    cropAspect,
    hasOverlayText: Boolean(overlayText.trim()),
    stickersCount: placedStickers.length,
  });

  const adjustParamConfigs: Array<{
    id: StudioAdjustParam;
    label: string;
    val: number;
    set: (v: number) => void;
    min: number;
    max: number;
    def: number;
    suffix: string;
  }> = [
    { id: 'brightness', label: 'Brightness', val: brightness, set: setBrightness, min: 50, max: 150, def: 100, suffix: '%' },
    { id: 'contrast', label: 'Contrast', val: contrast, set: setContrast, min: 50, max: 150, def: 100, suffix: '%' },
    { id: 'saturation', label: 'Saturation', val: saturation, set: setSaturation, min: 0, max: 200, def: 100, suffix: '%' },
    { id: 'warmth', label: 'Warmth', val: warmth, set: setWarmth, min: -50, max: 50, def: 0, suffix: '' },
    { id: 'fade', label: 'Fade', val: fade, set: setFade, min: 0, max: 60, def: 0, suffix: '' },
    { id: 'vignette', label: 'Vignette', val: vignette, set: setVignette, min: 0, max: 100, def: 0, suffix: '' },
    { id: 'softBlur', label: 'Soft Blur', val: softBlur, set: setSoftBlur, min: 0, max: 6, def: 0, suffix: 'px' },
    { id: 'intensity', label: 'Filter Strength', val: intensity, set: setIntensity, min: 0, max: 100, def: 100, suffix: '%' },
  ];

  const activeAdjustMeta =
    adjustParamConfigs.find((a) => a.id === activeAdjustParam) || adjustParamConfigs[0];

  const textStyleClass =
    textStyle === 'pill'
      ? 'px-3.5 py-1.5 rounded-xl bg-black/75 backdrop-blur-sm'
      : textStyle === 'neon'
        ? 'drop-shadow-[0_0_16px_rgba(236,72,153,0.95)]'
        : textStyle === 'outline'
          ? '[text-shadow:_-2px_-2px_0_#000,_2px_-2px_0_#000,_-2px_2px_0_#000,_2px_2px_0_#000]'
          : 'drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]';

  function renderPreviewStage(compactForPublish = false) {
    const aspectCss = getCropAspectCss(cropAspect);
    return (
      <div
        ref={!compactForPublish ? stageBoxRef : undefined}
        onPointerMove={!compactForPublish ? handleStagePointerMove : undefined}
        onPointerUp={!compactForPublish ? () => setDraggingItem(null) : undefined}
        onPointerLeave={!compactForPublish ? () => setDraggingItem(null) : undefined}
        style={
          selectedTemplate
            ? { background: selectedTemplate.bgGradient, borderColor: tplAccentColor }
            : undefined
        }
        className={`relative overflow-hidden bg-black flex items-center justify-center ${
          compactForPublish
            ? 'rounded-2xl sm:rounded-3xl border border-white/15 h-56 sm:h-72 shadow-xl'
            : 'w-full h-full max-w-full max-h-full select-none'
        }`}
      >
        <div
          style={aspectCss ? { aspectRatio: aspectCss } : undefined}
          className={`relative overflow-hidden bg-black flex items-center justify-center ${
            aspectCss
              ? 'max-w-full max-h-full h-full w-auto border border-white/15 shadow-2xl'
              : 'w-full h-full'
          }`}
        >
          {recordedVideoUrl ? (
            <>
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
            </>
          ) : (
            <>
              <img
                src={sourceImageSrc}
                alt="Edited photo preview"
                draggable={false}
                style={{
                  filter: combinedCssFilter,
                  transform: `rotate(${rotation}deg)${flipHorizontal ? ' scaleX(-1)' : ''}`,
                }}
                className={`w-full h-full ${aspectCss ? 'object-cover' : 'object-contain'}`}
              />

              {compareBefore && (
                <div
                  style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                >
                  <img
                    src={sourceImageSrc}
                    alt="Original before comparison"
                    draggable={false}
                    style={{
                      transform: `rotate(${rotation}deg)${flipHorizontal ? ' scaleX(-1)' : ''}`,
                    }}
                    className={`w-full h-full ${aspectCss ? 'object-cover' : 'object-contain'}`}
                  />
                  <div
                    style={{ left: `${compareSplit}%` }}
                    className="absolute inset-y-0 w-0.5 bg-white/90 shadow-lg"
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

              {vignette > 0 && (
                <div
                  aria-hidden="true"
                  style={{
                    background: `radial-gradient(circle, rgba(0,0,0,0) 40%, rgba(0,0,0,${Math.min(0.85, vignette / 115).toFixed(2)}) 100%)`,
                  }}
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

              {showHudGrid && !compactForPublish && (
                <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/30" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/30" />
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/30" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/30" />
                </div>
              )}

              <canvas
                ref={drawCanvasRef}
                width={800}
                height={600}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={() => setIsDrawing(false)}
                onPointerLeave={() => setIsDrawing(false)}
                className={`absolute inset-0 w-full h-full touch-none ${drawMode && !compactForPublish ? 'cursor-crosshair z-10' : 'pointer-events-none'}`}
              />

              {selectedTemplate && (tplHeadline.trim() || tplSubline.trim()) && (
                <div
                  style={{ borderColor: `${tplAccentColor}88` }}
                  className="absolute bottom-4 inset-x-4 rounded-2xl bg-[#070913]/75 backdrop-blur-md border px-3 py-2 text-center pointer-events-none"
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
                <div
                  onPointerDown={(e) => {
                    if (compactForPublish || drawMode) return;
                    e.stopPropagation();
                    setDraggingItem({ kind: 'text' });
                  }}
                  style={{ left: `${textPos.x}%`, top: `${textPos.y}%`, color: textColor }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 font-display text-lg sm:text-2xl font-bold whitespace-nowrap ${
                    compactForPublish || drawMode ? 'pointer-events-none' : 'cursor-grab active:cursor-grabbing z-20'
                  } ${textStyleClass}`}
                >
                  {overlayText}
                </div>
              )}

              {placedStickers.map((s, idx) => (
                <div
                  key={`${s.emoji}-${idx}`}
                  onPointerDown={(e) => {
                    if (compactForPublish || drawMode) return;
                    e.stopPropagation();
                    setDraggingItem({ kind: 'sticker', index: idx });
                  }}
                  style={{ left: `${s.x}%`, top: `${s.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 text-3xl sm:text-4xl group ${
                    compactForPublish || drawMode ? 'pointer-events-none' : 'cursor-grab active:cursor-grabbing z-20'
                  }`}
                >
                  <span>{s.emoji}</span>
                  {!compactForPublish && !drawMode && (
                    <button
                      type="button"
                      aria-label={`Remove sticker ${s.emoji}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlacedStickers((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      className="opacity-0 group-hover:opacity-100 absolute -top-2 -right-2 w-5 h-5 rounded-full bg-black/80 border border-white/30 text-white text-[10px] flex items-center justify-center transition-opacity"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="pro-post-studio" className="space-y-3 sm:space-y-5">
      {editorStep === 'edit' ? (
        /* STEP 1: Full-Screen Instagram-Style Translucent Darkroom HUD Photo Editor */
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Instagram-style HUD photo editor"
          data-testid="ig-hud-photo-editor"
          className="fixed inset-0 z-[70] w-screen h-[100dvh] bg-black text-white flex flex-col overflow-hidden"
        >
          {/* Floating Top Translucent HUD Bar */}
          <header
            style={{ paddingTop: 'max(0.65rem, var(--vt-safe-top))' }}
            className="px-3 sm:px-5 pb-2.5 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2 z-30 shrink-0"
          >
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setMode('camera')}
                aria-label="Back to camera"
                className="min-h-[40px] min-w-[40px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/15 text-white flex items-center justify-center gap-1"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline text-xs font-semibold">Camera</span>
              </button>
              {onOpenProGallery ? (
                <button
                  type="button"
                  data-testid="studio-open-gallery-btn"
                  onClick={() => onOpenProGallery(publishFormat)}
                  aria-label="Choose from gallery"
                  className="min-h-[40px] min-w-[40px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/15 text-white flex items-center justify-center gap-1"
                >
                  <ImagePlus className="w-4 h-4 text-violet-300" />
                  <span className="hidden sm:inline text-xs font-semibold">Gallery</span>
                </button>
              ) : (
                <label className="min-h-[40px] min-w-[40px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/15 text-white flex items-center justify-center gap-1 cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-violet-300" />
                  <span className="hidden sm:inline text-xs font-semibold">Gallery</span>
                  <input type="file" accept="image/*,video/*" onChange={handleGalleryUpload} className="sr-only" />
                </label>
              )}
            </div>

            <div className="min-w-0 text-center px-1 hidden xs:block sm:block">
              <p className="text-[11px] font-semibold text-white/95 truncate max-w-[140px] sm:max-w-[240px]">
                {selectedFilter.name}
                {selectedEffect ? ` + ${selectedEffect.name}` : ''}
              </p>
              {activeEditsCount > 0 && (
                <p className="text-[10px] text-violet-300 font-medium tabular-nums">
                  {activeEditsCount} edit{activeEditsCount > 1 ? 's' : ''} active
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeEditsCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetAllEdits}
                  aria-label="Reset all edits"
                  title="Reset all edits"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/15 text-white flex items-center justify-center"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                aria-pressed={compareBefore}
                aria-label="Compare before and after"
                onClick={() => setCompareBefore((b) => !b)}
                className={`min-h-[40px] min-w-[40px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  compareBefore
                    ? 'bg-white text-slate-950 border-white'
                    : 'bg-white/10 hover:bg-white/20 text-white border-white/15'
                }`}
              >
                <Eye className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Auto Grade"
                title="Auto Grade"
                onClick={handleAiGrade}
                className="min-h-[40px] min-w-[40px] rounded-full bg-violet-500/30 hover:bg-violet-500/45 backdrop-blur-md border border-violet-300/40 text-violet-100 flex items-center justify-center"
              >
                <Sparkles className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="studio-next-publish"
                onClick={() => {
                  setDrawMode(false);
                  setEditorStep('publish');
                }}
                className="min-h-[40px] px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white flex items-center gap-1 shadow-lg whitespace-nowrap"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* Full-Bleed Photo Canvas Stage */}
          <div
            data-testid="studio-sticky-preview"
            className="flex-1 min-h-0 relative flex items-center justify-center px-2 sm:px-6 overflow-hidden"
          >
            {renderPreviewStage(false)}

            {compareBefore && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[min(88vw,340px)] px-3 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 flex items-center gap-2 z-30">
                <span className="text-[10px] font-semibold text-slate-300">Before</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={compareSplit}
                  onChange={(e) => setCompareSplit(Number(e.target.value))}
                  aria-label="Before and after split slider"
                  className="flex-1 accent-white"
                />
                <span className="text-[10px] font-semibold text-white">After</span>
              </div>
            )}
          </div>

          {/* Bottom Translucent Instagram-Style HUD Control Dock */}
          <div
            style={{ paddingBottom: 'max(0.6rem, var(--vt-safe-bottom))' }}
            className="bg-gradient-to-t from-black via-black/92 to-black/75 backdrop-blur-xl border-t border-white/10 pt-2.5 px-3 sm:px-5 space-y-2.5 z-30 shrink-0"
          >
            {/* Active Tool Tray */}
            {studioTab === 'filters' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 flex-1 no-scrollbar">
                    {filteredCatalog.slice(0, 32).map((filter) => {
                      const locked = !canUseFilter(filter, isPremium);
                      const active = selectedFilter.id === filter.id;
                      const thumbFilter = buildFilterThumbnailCss(filter);
                      return (
                        <button
                          key={`hud-f-${filter.id}`}
                          type="button"
                          onClick={() => handleSelectFilter(filter)}
                          className={`w-[62px] sm:w-[70px] shrink-0 text-center space-y-1 group`}
                        >
                          <div
                            className={`relative w-full aspect-square rounded-xl overflow-hidden bg-zinc-900 border-2 transition-all ${
                              active ? 'border-white scale-105' : 'border-transparent group-hover:border-white/30'
                            }`}
                          >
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
                          <span className={`block text-[10px] truncate ${active ? 'text-white font-bold' : 'text-slate-400'}`}>
                            {filter.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllFiltersDrawer((v) => !v)}
                    className="min-h-[40px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white shrink-0 flex flex-col items-center justify-center"
                  >
                    <Search className="w-3.5 h-3.5 mb-0.5" />
                    <span>{ALL_CATALOG_FILTERS.length}+</span>
                  </button>
                </div>

                {selectedFilter.id !== INITIAL_FILTERS[0].id && (
                  <div className="flex items-center gap-3 px-1">
                    <span className="text-[10px] text-slate-300 w-16 shrink-0">Strength</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={intensity}
                      onChange={(e) => setIntensity(Number(e.target.value))}
                      aria-label="Filter strength"
                      className="flex-1 accent-white"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-white w-9 text-right">{intensity}%</span>
                  </div>
                )}

                {showAllFiltersDrawer && (
                  <div className="p-2.5 rounded-2xl bg-[#121020] border border-white/15 space-y-2 max-h-44 overflow-y-auto">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={filterQuery}
                        onChange={(e) => setFilterQuery(e.target.value)}
                        placeholder={`Search ${ALL_CATALOG_FILTERS.length} filters...`}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-black/60 border border-white/10 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFavFiltersOnly((v) => !v)}
                        className={`h-8 px-2 rounded-lg text-[10px] font-semibold border flex items-center gap-1 ${
                          showFavFiltersOnly ? 'bg-amber-500/20 border-amber-400/50 text-amber-200' : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${showFavFiltersOnly ? 'fill-amber-300' : ''}`} />
                        {favFilterIds.length}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAllFiltersDrawer(false)}
                        className="h-8 px-2 rounded-lg bg-white/10 text-xs"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      {(['All', ...FILTER_CATEGORIES] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setSelectedCategory(cat)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap shrink-0 ${
                            selectedCategory === cat ? 'bg-white text-slate-950' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    {recentFilters.length > 0 && !filterQuery && (
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        <span className="text-[10px] text-slate-400 shrink-0">Recent:</span>
                        {recentFilters.map((rf) => (
                          <button
                            key={rf.id}
                            type="button"
                            onClick={() => handleSelectFilter(rf)}
                            className="px-2 py-0.5 rounded bg-white/10 text-[10px] text-white shrink-0"
                          >
                            {rf.name}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {filteredCatalog.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-1 px-2 py-1 rounded-lg bg-white/5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => handleSelectFilter(f)}
                            className="truncate text-left flex-1 text-white"
                          >
                            {f.name}
                          </button>
                          <button
                            type="button"
                            aria-label={`Favourite ${f.name}`}
                            onClick={() => toggleFavFilter(f.id)}
                          >
                            <Star className={`w-3 h-3 ${favFilterIds.includes(f.id) ? 'fill-amber-400 text-amber-400' : 'text-slate-600'}`} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {studioTab === 'adjust' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-3 px-1">
                  <span className="text-[11px] font-semibold text-white w-24 truncate">
                    {activeAdjustMeta.label}
                  </span>
                  <input
                    type="range"
                    min={activeAdjustMeta.min}
                    max={activeAdjustMeta.max}
                    step={activeAdjustMeta.id === 'softBlur' ? 0.5 : 1}
                    value={activeAdjustMeta.val}
                    onChange={(e) => activeAdjustMeta.set(Number(e.target.value))}
                    aria-label={activeAdjustMeta.label}
                    className="flex-1 accent-white"
                  />
                  <span className="text-[11px] font-mono tabular-nums text-white w-12 text-right">
                    {activeAdjustMeta.val}{activeAdjustMeta.suffix}
                  </span>
                  {activeAdjustMeta.val !== activeAdjustMeta.def && (
                    <button
                      type="button"
                      onClick={() => activeAdjustMeta.set(activeAdjustMeta.def)}
                      className="text-[10px] text-pink-300 font-semibold shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                  {adjustParamConfigs.map((item) => {
                    const active = activeAdjustParam === item.id;
                    const modified = item.val !== item.def;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveAdjustParam(item.id)}
                        className={`min-h-[38px] px-3 rounded-xl border text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                          active
                            ? 'bg-white text-slate-950 border-white'
                            : modified
                              ? 'bg-violet-500/25 border-violet-400/50 text-white'
                              : 'bg-white/10 border-white/10 text-slate-200'
                        }`}
                      >
                        <span>{item.label}</span>
                        {modified && !active && <span className="w-1.5 h-1.5 rounded-full bg-pink-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {studioTab === 'crop' && (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                {(
                  [
                    ['original', 'Original'],
                    ['1:1', '1:1'],
                    ['4:5', '4:5'],
                    ['9:16', '9:16'],
                    ['16:9', '16:9'],
                  ] as const
                ).map(([asp, label]) => (
                  <button
                    key={asp}
                    type="button"
                    onClick={() => setCropAspect(asp)}
                    className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold shrink-0 ${
                      cropAspect === asp
                        ? 'bg-white text-slate-950 border-white'
                        : 'bg-white/10 border-white/10 text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <span className="w-px h-6 bg-white/15 shrink-0" />
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="min-h-[38px] px-3 rounded-xl bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center gap-1 shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 90°
                </button>
                <button
                  type="button"
                  onClick={() => setFlipHorizontal((f) => !f)}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1 shrink-0 ${
                    flipHorizontal
                      ? 'bg-violet-500/35 border-violet-300/60 text-white'
                      : 'bg-white/10 border-white/10 text-white'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" /> Flip
                </button>
                <button
                  type="button"
                  onClick={() => setShowHudGrid((g) => !g)}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1 shrink-0 ${
                    showHudGrid
                      ? 'bg-violet-500/35 border-violet-300/60 text-white'
                      : 'bg-white/10 border-white/10 text-white'
                  }`}
                >
                  <Grid3x3 className="w-3.5 h-3.5" /> Grid
                </button>
              </div>
            )}

            {studioTab === 'effects' && (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                <button
                  type="button"
                  onClick={() => handleSelectEffect(null)}
                  className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold shrink-0 ${
                    !selectedEffect ? 'bg-white text-slate-950 border-white' : 'bg-white/10 border-white/10 text-slate-200'
                  }`}
                >
                  None
                </button>
                {EFFECTS_CATALOG.map((fx) => {
                  const locked = !canUseEffect(fx, isPremium);
                  const active = selectedEffect?.id === fx.id;
                  return (
                    <button
                      key={fx.id}
                      type="button"
                      onClick={() => handleSelectEffect(active ? null : fx)}
                      className={`min-h-[42px] px-3 rounded-xl border text-left shrink-0 ${
                        active
                          ? 'bg-gradient-to-r from-[#8B5CF6]/40 to-[#EC4899]/40 border-white text-white'
                          : 'bg-white/10 border-white/10 text-slate-200'
                      }`}
                    >
                      <span className="text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap">
                        {fx.name}
                        {locked && <Lock className="w-3 h-3 text-pink-300" />}
                      </span>
                      <span style={{ color: fx.accentColor }} className="text-[9px] font-bold uppercase block">
                        {fx.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {studioTab === 'text' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    id="studio-overlay-text"
                    type="text"
                    value={overlayText}
                    onChange={(e) => setOverlayText(e.target.value)}
                    placeholder="Type text & drag on photo..."
                    className="flex-1 h-9 px-3 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400"
                  />
                  {overlayText && (
                    <button
                      type="button"
                      aria-label="Clear overlay text"
                      onClick={() => setOverlayText('')}
                      className="h-9 px-2.5 rounded-xl bg-rose-500/25 text-rose-200 text-xs"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                  {(
                    [
                      ['classic', 'Classic'],
                      ['pill', 'Pill'],
                      ['neon', 'Neon'],
                      ['outline', 'Outline'],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTextStyle(st)}
                      className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold shrink-0 border ${
                        textStyle === st ? 'bg-white text-slate-950 border-white' : 'bg-white/10 text-white border-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {['#FFFFFF', '#FDE047', '#F472B6', '#38BDF8', '#4ADE80', '#111827'].map((col) => (
                    <button
                      key={col}
                      type="button"
                      aria-label={`Text color ${col}`}
                      onClick={() => setTextColor(col)}
                      style={{ backgroundColor: col }}
                      className={`w-6 h-6 rounded-full border shrink-0 ${
                        textColor === col ? 'border-white ring-2 ring-pink-400' : 'border-white/30'
                      }`}
                    />
                  ))}
                  <span className="w-px h-5 bg-white/15 shrink-0" />
                  {STICKERS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() =>
                        setPlacedStickers((prev) => [
                          ...prev,
                          { emoji: em, x: 25 + ((prev.length * 17) % 55), y: 28 + ((prev.length * 13) % 44) },
                        ])
                      }
                      className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-base shrink-0"
                    >
                      {em}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setStickerPickerOpen(true)}
                    className="h-8 px-2.5 rounded-lg bg-violet-500/30 border border-violet-300/40 text-[11px] font-semibold text-white shrink-0"
                  >
                    + More
                  </button>
                </div>
              </div>
            )}

            {studioTab === 'draw' && (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                {['#FFFFFF', '#EC4899', '#A855F7', '#FACC15', '#22D3EE', '#4ADE80', '#EF4444', '#000000'].map((col) => (
                  <button
                    key={col}
                    type="button"
                    aria-label={`Brush color ${col}`}
                    onClick={() => {
                      setDrawColor(col);
                      setDrawMode(true);
                    }}
                    style={{ backgroundColor: col }}
                    className={`w-7 h-7 rounded-full border shrink-0 ${
                      drawColor === col ? 'border-white ring-2 ring-violet-400 scale-110' : 'border-white/30'
                    }`}
                  />
                ))}
                <span className="w-px h-6 bg-white/15 shrink-0" />
                {[
                  { label: 'S', size: 3 },
                  { label: 'M', size: 7 },
                  { label: 'L', size: 14 },
                ].map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => {
                      setDrawSize(b.size);
                      setDrawMode(true);
                    }}
                    className={`w-8 h-8 rounded-lg text-xs font-bold shrink-0 border ${
                      drawSize === b.size ? 'bg-white text-slate-950 border-white' : 'bg-white/10 text-white border-white/10'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleUndoDraw}
                  className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white flex items-center gap-1 shrink-0"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </button>
                <button
                  type="button"
                  onClick={handleClearDraw}
                  className="h-8 px-2.5 rounded-lg bg-rose-500/20 text-[11px] font-semibold text-rose-200 shrink-0"
                >
                  Clear
                </button>
              </div>
            )}

            {studioTab === 'templates' && (
              <div className="space-y-2">
                {selectedTemplate && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={tplHeadline}
                      onChange={(e) => setTplHeadline(e.target.value)}
                      placeholder="Headline..."
                      className="h-8 px-2.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={tplSubline}
                      onChange={(e) => setTplSubline(e.target.value)}
                      placeholder="Subline..."
                      className="h-8 px-2.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white"
                    />
                  </div>
                )}
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => handleSelectTemplate(null)}
                    className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold shrink-0 ${
                      !selectedTemplate ? 'bg-white text-slate-950 border-white' : 'bg-white/10 border-white/10 text-slate-200'
                    }`}
                  >
                    No Frame
                  </button>
                  {TEMPLATES_CATALOG.map((tpl) => {
                    const locked = !canUseTemplate(tpl, isPremium);
                    const active = selectedTemplate?.id === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(active ? null : tpl)}
                        style={{ background: tpl.bgGradient }}
                        className={`min-h-[40px] px-3 rounded-xl border text-left shrink-0 ${
                          active ? 'border-white ring-1 ring-white' : 'border-white/20'
                        }`}
                      >
                        <span style={{ color: tpl.textColor }} className="text-[11px] font-bold flex items-center gap-1 whitespace-nowrap">
                          {tpl.name}
                          {locked && <Lock className="w-3 h-3 text-pink-200" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Primary Instagram-Style Bottom HUD Icon Tab Rail */}
            <nav
              role="tablist"
              aria-label="Photo editor HUD tools"
              className="flex items-center justify-between sm:justify-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar pt-1 border-t border-white/10"
            >
              {(
                [
                  { id: 'filters', label: 'Filters', icon: Sliders },
                  { id: 'adjust', label: 'Adjust', icon: Sparkles },
                  { id: 'crop', label: 'Crop', icon: Crop },
                  { id: 'effects', label: 'Effects', icon: Layers },
                  { id: 'text', label: 'Text', icon: TypeIcon },
                  { id: 'draw', label: 'Draw', icon: PenTool },
                  { id: 'templates', label: 'Frames', icon: LayoutTemplate },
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
                    onClick={() => {
                      setStudioTab(tab.id);
                      setDrawMode(tab.id === 'draw');
                    }}
                    className={`min-h-[44px] min-w-[48px] px-2 sm:px-3.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active ? 'text-white bg-white/15' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-pink-300' : ''}`} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      ) : (
        /* STEP 2: Clean Publish Screen (Caption, Music, Tag People, Format & Share) */
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl sm:rounded-3xl bg-[#131026] border border-white/10 px-3 py-2.5 sm:px-4 sm:py-3">
            <button
              type="button"
              onClick={() => setEditorStep('edit')}
              className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              Edit Media
            </button>
            <span className="text-xs font-semibold text-slate-300">Caption &amp; Share</span>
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
          </div>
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
        </>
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
