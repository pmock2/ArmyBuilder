import React, { useState, useRef } from 'react';
import { X, Copy, Check, Download, Upload, ArrowLeftRight } from 'lucide-react';
import { SavedGame } from '../../types/playNow';
import {
  computeGameTotals,
  downloadGameJson,
  parseImportedGameJson,
  serializeGameForExport
} from '../../utils/playNowStorage';

interface PlayNowExportModalProps {
  game: SavedGame | null;
  onClose: () => void;
}

export const PlayNowExportModal: React.FC<PlayNowExportModalProps> = ({ game, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!game) return null;
  const totals = computeGameTotals(game);

  const handleCopy = async () => {
    const text = serializeGameForExport(game, false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="bg-theme-surface border border-theme-border rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card">
          <div className="min-w-0">
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
              Share / Export Game
            </h3>
            <p className="text-[11px] text-theme-text-muted truncate">
              {game.player.name} ({totals.playerTotal}) vs {game.opponent.name} ({totals.opponentTotal})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="btn-theme-primary w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied to Clipboard!' : 'Copy Game Text'}</span>
          </button>

          <button
            type="button"
            onClick={() => downloadGameJson(game)}
            className="btn-theme-secondary w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>
              Download .json File{game.photos?.length ? ` (includes ${game.photos.length} photo${game.photos.length > 1 ? 's' : ''})` : ''}
            </span>
          </button>

          <p className="text-[11px] text-theme-text-muted text-center pt-1">
            Your opponent can import this in Play Now and flip sides so their Win/Loss record matches.
          </p>
        </div>
      </div>
    </div>
  );
};

interface PlayNowImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportGame: (game: SavedGame) => void;
}

export const PlayNowImportModal: React.FC<PlayNowImportModalProps> = ({
  isOpen,
  onClose,
  onImportGame
}) => {
  const [rawText, setRawText] = useState('');
  const [swapSides, setSwapSides] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSubmit = () => {
    setError('');
    try {
      const imported = parseImportedGameJson(rawText, swapSides);
      onImportGame(imported);
      setRawText('');
      setSwapSides(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import game.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="bg-theme-surface border border-theme-border rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card">
          <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
            Import Shared Game
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-theme-secondary w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Choose .json File</span>
          </button>

          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (error) setError('');
            }}
            rows={5}
            placeholder="Or paste exported game JSON here..."
            className="w-full rounded-xl bg-theme-bg border border-theme-border px-3 py-2 text-xs font-mono text-theme-text placeholder:text-theme-text-muted focus:outline-none focus:border-theme-accent"
          />

          <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-theme-bg/70 border border-theme-border-subtle cursor-pointer select-none">
            <input
              type="checkbox"
              checked={swapSides}
              onChange={(e) => setSwapSides(e.target.checked)}
              className="rounded border-theme-border accent-sky-500"
            />
            <ArrowLeftRight className="w-3.5 h-3.5 text-theme-text-muted shrink-0" />
            <span className="text-xs text-theme-text-secondary">
              Swap sides (I was the opponent in this game)
            </span>
          </label>

          {error && (
            <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!rawText.trim()}
              className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-40"
            >
              Import Game
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
