import React, { useState } from 'react';
import { X, ZoomIn, ZoomOut, Map as MapIcon, Layers } from 'lucide-react';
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
  deployment,
  initialTab = 'layout'
}) => {
  const [tab, setTab] = useState<'layout' | 'deployment'>(
    initialTab === 'layout' && layout ? 'layout' : deployment ? 'deployment' : 'layout'
  );
  const [zoom, setZoom] = useState<number>(1);

  if (!isOpen) return null;

  const activeImage =
    tab === 'layout' && layout
      ? `${import.meta.env.BASE_URL}${layout.image}`
      : deployment
      ? `${import.meta.env.BASE_URL}${deployment.image}`
      : '';

  const activeTitle =
    tab === 'layout' && layout
      ? `Layout ${layout.letter} (#${layout.number}) — ${layout.name}`
      : deployment
      ? `Deployment: ${deployment.name}`
      : 'Battlefield Map';

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/95 backdrop-blur-md flex flex-col"
      onClick={onClose}
    >
      {/* Top Controls Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-3 bg-theme-surface/95 border-b border-theme-border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <h2 className="font-warhammer text-sm sm:text-base font-bold text-theme-text truncate">
            {activeTitle}
          </h2>
          <p className="text-[11px] text-theme-text-muted">
            44&quot; × 60&quot; Battlefield • Official Table Setup Measurements
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {layout && deployment && (
            <div className="flex items-center rounded-xl bg-theme-bg border border-theme-border p-0.5">
              <button
                type="button"
                onClick={() => {
                  setTab('layout');
                  setZoom(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                  tab === 'layout'
                    ? 'bg-theme-accent text-white'
                    : 'text-theme-text-secondary hover:text-theme-text'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Terrain Layout</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('deployment');
                  setZoom(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                  tab === 'deployment'
                    ? 'bg-theme-accent text-white'
                    : 'text-theme-text-secondary hover:text-theme-text'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Deployment Zones</span>
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 bg-theme-bg border border-theme-border rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              disabled={zoom <= 1}
              className="p-1.5 rounded-lg text-theme-text-secondary hover:text-theme-text disabled:opacity-40"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono text-theme-text px-1.5">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))))}
              disabled={zoom >= 2.5}
              className="p-1.5 rounded-lg text-theme-text-secondary hover:text-theme-text disabled:opacity-40"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[36px] min-h-[36px] rounded-xl"
            aria-label="Close full-screen map"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Map Viewport */}
      <div
        className="flex-1 overflow-auto p-3 sm:p-6 flex items-start justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {activeImage ? (
          <img
            src={activeImage}
            alt={activeTitle}
            style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom === 1 ? '920px' : 'none' }}
            className="h-auto rounded-xl border border-theme-border shadow-2xl bg-white/5 transition-all duration-150"
          />
        ) : (
          <div className="text-sm text-theme-text-muted py-12">Map image unavailable.</div>
        )}
      </div>
    </div>
  );
};
