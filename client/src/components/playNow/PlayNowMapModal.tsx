import React, { useState, useEffect } from 'react';
import { X, ZoomIn, ZoomOut, RotateCw } from 'lucide-react';
import { MissionDeckDeployment, MissionDeckLayout } from '../../types/playNow';

interface PlayNowMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  layout?: MissionDeckLayout | null;
  deployment?: MissionDeckDeployment | null;
  initialTab?: 'layout' | 'deployment';
}

export const PlayNowMapModal: React.FC<PlayNowMapModalProps> = ({
  isOpen,
  onClose,
  layout,
  deployment
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [rotated, setRotated] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setZoom(1);
      setRotated(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const activeImage = layout
    ? `${import.meta.env.BASE_URL}${layout.image}`
    : deployment
    ? `${import.meta.env.BASE_URL}${deployment.image}`
    : '';

  const activeTitle = layout
    ? `Layout ${layout.letter} (#${layout.number})`
    : deployment
    ? deployment.name
    : 'Battlefield Map';

  return (
    <div
      className="fixed inset-0 z-[70] bg-black flex flex-col"
      onClick={onClose}
    >
      {/* Slim Top Controls Bar */}
      <div
        className="flex items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 bg-theme-surface/95 border-b border-theme-border shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-warhammer text-xs sm:text-sm font-bold text-theme-text truncate min-w-0">
          {activeTitle}
        </h2>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setRotated((r) => !r);
              setZoom(1);
            }}
            className={`px-2 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1 transition-colors ${
              rotated
                ? 'bg-theme-accent/25 border-theme-accent text-theme-text'
                : 'bg-theme-bg border-theme-border text-theme-text-secondary hover:text-theme-text'
            }`}
            title="Rotate map 90° to fill portrait screen"
            aria-label="Rotate map"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Rotate</span>
          </button>

          <div className="flex items-center gap-0.5 bg-theme-bg border border-theme-border rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              disabled={zoom <= 1}
              className="p-1 rounded text-theme-text-secondary hover:text-theme-text disabled:opacity-40"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-theme-text px-1 min-w-[38px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
              disabled={zoom >= 3}
              className="p-1 rounded text-theme-text-secondary hover:text-theme-text disabled:opacity-40"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[30px] min-h-[30px] rounded-lg"
            aria-label="Close full-screen map"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Edge-to-Edge Map Viewport */}
      <div
        className={`flex-1 min-h-0 overflow-auto p-1 flex ${
          zoom > 1 ? 'items-start justify-start' : 'items-center justify-center'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {activeImage ? (
          rotated ? (
            <div className="w-full h-full flex items-center justify-center overflow-auto">
              <img
                src={activeImage}
                alt={activeTitle}
                style={{
                  transform: `rotate(90deg) scale(${zoom})`,
                  width: 'calc(100vh - 54px)',
                  height: 'calc(100vw - 8px)',
                  maxWidth: 'none',
                  objectFit: 'contain'
                }}
                className="transition-transform duration-150"
              />
            </div>
          ) : (
            <img
              src={activeImage}
              alt={activeTitle}
              style={
                zoom === 1
                  ? { width: '100%', height: '100%', objectFit: 'contain' }
                  : { width: `${Math.round(zoom * 100)}%`, maxWidth: 'none', height: 'auto' }
              }
              className="transition-all duration-150"
            />
          )
        ) : (
          <div className="text-sm text-theme-text-muted py-12">Map image unavailable.</div>
        )}
      </div>
    </div>
  );
};
