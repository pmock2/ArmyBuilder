import React, { useEffect } from 'react';
import { Lightbulb, DoorOpen } from 'lucide-react';
import { activateDarknessCorruption } from '../utils/backroomsCorruption';

interface BackroomsDarknessOverlayProps {
  active: boolean;
  onRestoreLights: () => void;
  onReenterBackrooms: () => void;
}

export const BackroomsDarknessOverlay: React.FC<BackroomsDarknessOverlayProps> = ({
  active,
  onRestoreLights,
  onReenterBackrooms
}) => {
  useEffect(() => {
    if (!active) return;
    const rootEl = document.getElementById('root') || document.body;
    const restore = activateDarknessCorruption(rootEl);
    return () => {
      restore();
    };
  }, [active]);

  if (!active) return null;

  return (
    <>
      {/* Subtle eerie darkness vignette across the haunted app */}
      <div
        data-backrooms-exempt="true"
        className="pointer-events-none fixed inset-0 z-[120]"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(0,0,0,0) 42%, rgba(8,6,2,0.58) 100%)',
          boxShadow: 'inset 0 0 90px rgba(0,0,0,0.65)'
        }}
      />

      {/* Discreet light-switch escape pill (exempt from text corruption) */}
      <div
        data-backrooms-exempt="true"
        className="fixed bottom-4 right-4 z-[130] flex items-center gap-1.5"
      >
        <button
          onClick={onReenterBackrooms}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/85 hover:bg-amber-950/90 border border-amber-500/35 text-amber-200/80 hover:text-amber-100 text-[11px] font-mono shadow-lg backdrop-blur-md transition"
          title="Return to the Backrooms maze"
        >
          <DoorOpen className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden sm:inline">Backrooms</span>
        </button>
        <button
          onClick={onRestoreLights}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/85 hover:bg-amber-900/85 border border-amber-400/50 text-amber-100 text-[11px] font-mono shadow-[0_0_20px_rgba(245,180,60,0.25)] backdrop-blur-md transition"
          title="Restore normal names and rules"
        >
          <Lightbulb className="w-3.5 h-3.5 text-amber-300 animate-pulse" />
          <span>Turn on the lights</span>
        </button>
      </div>
    </>
  );
};
