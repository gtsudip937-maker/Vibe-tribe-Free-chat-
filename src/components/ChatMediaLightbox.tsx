import { useEffect, useRef, useState } from 'react';
import { Download, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  clampLightboxPan,
  clampLightboxZoom,
  stepLightboxZoom,
} from '../lib/chatMedia';
import { registerChildBackHandler } from '../lib/backNavigation';
import { triggerDeviceDownload } from '../utils/api';

export interface ActiveChatMediaLightbox {
  kind: 'image' | 'video';
  url: string;
  fileName: string;
  senderName?: string;
}

interface ChatMediaLightboxProps {
  media: ActiveChatMediaLightbox | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ChatMediaLightbox({
  media,
  onClose,
  onNotify,
}: ChatMediaLightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [downloading, setDownloading] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    if (!media) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [media?.url]);

  useEffect(() => {
    if (!media) return;
    const unregisterBack = registerChildBackHandler(() => {
      onClose();
      return true;
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (media.kind === 'image' && (e.key === '+' || e.key === '=')) {
        applyZoom(stepLightboxZoom(zoom, 0.5));
      } else if (media.kind === 'image' && e.key === '-') {
        applyZoom(stepLightboxZoom(zoom, -0.5));
      } else if (media.kind === 'image' && e.key === '0') {
        applyZoom(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregisterBack();
      window.removeEventListener('keydown', onKey);
    };
  }, [media, zoom, onClose]);

  if (!media) return null;

  function getStageBounds() {
    const rect = stageRef.current?.getBoundingClientRect();
    return {
      width: rect?.width || (typeof window !== 'undefined' ? window.innerWidth : 400),
      height: rect?.height || (typeof window !== 'undefined' ? window.innerHeight : 600),
    };
  }

  function applyZoom(nextZoomRaw: number) {
    const nextZoom = clampLightboxZoom(nextZoomRaw);
    setZoom(nextZoom);
    setPan((prev) => clampLightboxPan(prev, nextZoom, getStageBounds()));
  }

  async function handleDownload() {
    if (!media || downloading) return;
    setDownloading(true);
    try {
      const fallbackName =
        media.kind === 'video' ? 'vibetribe-video.mp4' : 'vibetribe-photo.jpg';
      await triggerDeviceDownload(media.url, media.fileName || fallbackName);
      onNotify('Saved directly to your device!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to download media.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={media.kind === 'video' ? 'Full-screen video player' : 'Full-screen photo viewer'}
      data-testid="chat-media-lightbox"
      className="fixed inset-0 z-[70] bg-black/95 backdrop-blur-md flex flex-col select-none"
      style={{
        paddingTop: 'var(--vt-safe-top)',
        paddingBottom: 'var(--vt-safe-bottom)',
      }}
    >
      {/* Top Bar */}
      <header className="h-14 px-3 sm:px-5 flex items-center justify-between gap-3 border-b border-white/10 bg-black/60 shrink-0 z-10">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold text-white truncate">
            {media.senderName || (media.kind === 'video' ? 'Shared Video' : 'Shared Photo')}
          </p>
          {media.fileName && (
            <p className="text-[11px] text-slate-400 truncate">{media.fileName}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="lightbox-download-btn"
            disabled={downloading}
            onClick={handleDownload}
            aria-label="Download media"
            className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:opacity-95 text-xs font-semibold text-white flex items-center gap-1.5 shadow disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            <span>{downloading ? 'Saving...' : 'Download'}</span>
          </button>
          <button
            type="button"
            data-testid="lightbox-close-btn"
            onClick={onClose}
            aria-label="Close media viewer"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Media Stage */}
      <div
        ref={stageRef}
        className="flex-1 relative overflow-hidden flex items-center justify-center p-2 sm:p-6"
        onClick={(e) => {
          if (e.target === e.currentTarget && zoom <= 1.01) {
            onClose();
          }
        }}
        onWheel={(e) => {
          if (media.kind !== 'image') return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.25 : -0.25;
          applyZoom(zoom + delta);
        }}
        onTouchStart={(e) => {
          if (media.kind !== 'image') return;
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom };
          } else if (e.touches.length === 1 && zoom > 1.01) {
            dragRef.current = {
              active: true,
              startX: e.touches[0].clientX,
              startY: e.touches[0].clientY,
              originX: pan.x,
              originY: pan.y,
            };
          }
        }}
        onTouchMove={(e) => {
          if (media.kind !== 'image') return;
          if (e.touches.length === 2 && pinchStartRef.current) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            if (pinchStartRef.current.dist > 0) {
              applyZoom(pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist));
            }
          } else if (e.touches.length === 1 && dragRef.current.active && zoom > 1.01) {
            const nx = dragRef.current.originX + (e.touches[0].clientX - dragRef.current.startX);
            const ny = dragRef.current.originY + (e.touches[0].clientY - dragRef.current.startY);
            setPan(clampLightboxPan({ x: nx, y: ny }, zoom, getStageBounds()));
          }
        }}
        onTouchEnd={() => {
          dragRef.current.active = false;
          pinchStartRef.current = null;
        }}
      >
        {media.kind === 'video' ? (
          <video
            key={media.url}
            src={media.url}
            controls
            autoPlay
            playsInline
            preload="auto"
            data-testid="lightbox-video-player"
            className="max-h-full max-w-full w-auto h-auto rounded-2xl bg-black shadow-2xl outline-none"
          />
        ) : (
          <img
            src={media.url}
            alt={media.fileName || 'Shared photo'}
            referrerPolicy="no-referrer"
            draggable={false}
            data-testid="lightbox-image-viewer"
            onDoubleClick={() => applyZoom(zoom > 1.2 ? 1 : 2.5)}
            onMouseDown={(e) => {
              if (zoom <= 1.01) return;
              dragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                originX: pan.x,
                originY: pan.y,
              };
            }}
            onMouseMove={(e) => {
              if (!dragRef.current.active || zoom <= 1.01) return;
              const nx = dragRef.current.originX + (e.clientX - dragRef.current.startX);
              const ny = dragRef.current.originY + (e.clientY - dragRef.current.startY);
              setPan(clampLightboxPan({ x: nx, y: ny }, zoom, getStageBounds()));
            }}
            onMouseUp={() => {
              dragRef.current.active = false;
            }}
            onMouseLeave={() => {
              dragRef.current.active = false;
            }}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transition: dragRef.current.active ? 'none' : 'transform 140ms ease-out',
              cursor: zoom > 1.01 ? 'grab' : 'zoom-in',
            }}
            className="max-h-full max-w-full object-contain rounded-lg shadow-2xl"
          />
        )}
      </div>

      {/* Bottom Zoom Controls for Images */}
      {media.kind === 'image' && (
        <div className="pb-4 pt-2 px-4 flex items-center justify-center shrink-0 z-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#16122B]/95 border border-white/15 shadow-xl">
            <button
              type="button"
              data-testid="lightbox-zoom-out"
              onClick={() => applyZoom(stepLightboxZoom(zoom, -0.5))}
              disabled={zoom <= 1}
              aria-label="Zoom out"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center disabled:opacity-35"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span
              data-testid="lightbox-zoom-label"
              className="min-w-[54px] text-center font-mono text-xs font-semibold text-violet-200 tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              data-testid="lightbox-zoom-in"
              onClick={() => applyZoom(stepLightboxZoom(zoom, 0.5))}
              disabled={zoom >= 4}
              aria-label="Zoom in"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center disabled:opacity-35"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="lightbox-zoom-reset"
              onClick={() => applyZoom(1)}
              disabled={zoom <= 1}
              aria-label="Reset zoom"
              title="Reset zoom (100%)"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center disabled:opacity-35"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
