import React, { useState, useRef } from 'react';
import {
  X,
  Copy,
  Check,
  Download,
  Upload,
  ArrowLeftRight,
  Image as ImageIcon,
  FileJson,
  Loader2,
  Trash2
} from 'lucide-react';
import { MissionDeckData, SavedGame } from '../../types/playNow';
import {
  computeGameTotals,
  downloadGameJson,
  parseImportedGameJson,
  serializeGameForExport,
  swapGamePerspective
} from '../../utils/playNowStorage';
import { importGameFromScoreSheetImage } from '../../services/aiScoreSheetImporter';
import { hasApiKey } from '../../services/geminiService';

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
              Download .json File
              {game.photos?.length
                ? ` (includes ${game.photos.length} photo${game.photos.length > 1 ? 's' : ''})`
                : ''}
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
  deck?: MissionDeckData | null;
  onClose: () => void;
  onImportGame: (game: SavedGame) => void;
}

export const PlayNowImportModal: React.FC<PlayNowImportModalProps> = ({
  isOpen,
  deck,
  onClose,
  onImportGame
}) => {
  const [tab, setTab] = useState<'screenshot' | 'json'>('screenshot');
  const [rawText, setRawText] = useState('');
  const [swapSides, setSwapSides] = useState(false);
  const [error, setError] = useState('');
  const [parsingStatus, setParsingStatus] = useState('');
  const [parsedGames, setParsedGames] = useState<SavedGame[]>([]);

  const jsonInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setRawText('');
    setSwapSides(false);
    setError('');
    setParsingStatus('');
    setParsedGames([]);
    onClose();
  };

  const handleJsonFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleJsonSubmit = () => {
    setError('');
    try {
      const imported = parseImportedGameJson(rawText, swapSides);
      onImportGame(imported);
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import game.');
    }
  };

  const handleScreenshotsSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    if (!hasApiKey()) {
      setError('Add your Gemini API key in AI Settings (key icon in the left nav) to scan Tabletop Battles screenshots.');
      return;
    }

    setError('');
    const nextGames: SavedGame[] = [];
    for (let i = 0; i < files.length; i++) {
      setParsingStatus(`Reading screenshot ${i + 1} of ${files.length}...`);
      try {
        const extracted = await importGameFromScoreSheetImage(files[i], deck);
        nextGames.push(extracted);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not read screenshot.';
        setError(`Screenshot ${i + 1}: ${msg}`);
      }
    }
    setParsingStatus('');
    if (nextGames.length > 0) {
      setParsedGames((prev) => [...prev, ...nextGames]);
    }
  };

  const handleSwapParsedGame = (idx: number) => {
    setParsedGames((prev) => prev.map((g, i) => (i === idx ? swapGamePerspective(g) : g)));
  };

  const handleRemoveParsedGame = (idx: number) => {
    setParsedGames((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleConfirmImportParsed = () => {
    for (const g of parsedGames) {
      onImportGame(g);
    }
    resetAndClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-3"
      onClick={resetAndClose}
    >
      <div
        className="bg-theme-surface border border-theme-border rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card shrink-0">
          <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
            Import Game
          </h3>
          <button
            type="button"
            onClick={resetAndClose}
            className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-theme-bg border border-theme-border-subtle">
            <button
              type="button"
              onClick={() => {
                setTab('screenshot');
                setError('');
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'screenshot'
                  ? 'bg-theme-accent text-white'
                  : 'text-theme-text-muted hover:text-theme-text'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Tabletop Battles</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('json');
                setError('');
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'json'
                  ? 'bg-theme-accent text-white'
                  : 'text-theme-text-muted hover:text-theme-text'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>JSON / Text</span>
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {tab === 'screenshot' ? (
            <>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleScreenshotsSelected}
                className="hidden"
              />

              <p className="text-xs text-theme-text-secondary leading-relaxed">
                Upload one or more <strong>Tabletop Battles</strong> share screenshots. AI will extract both players, factions, and round-by-round Primary &amp; Secondary scores.
              </p>

              <button
                type="button"
                disabled={Boolean(parsingStatus)}
                onClick={() => imageInputRef.current?.click()}
                className="btn-theme-secondary w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {parsingStatus ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                    <span>{parsingStatus}</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Choose Screenshot(s)</span>
                  </>
                )}
              </button>

              {parsedGames.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-theme-text-muted font-bold">
                    Ready to Import ({parsedGames.length})
                  </div>
                  {parsedGames.map((g, idx) => {
                    const t = computeGameTotals(g);
                    return (
                      <div
                        key={g.id}
                        className="rounded-xl border border-theme-border-subtle bg-theme-bg/80 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap font-mono text-xs sm:text-sm font-extrabold">
                              <span className="text-sky-300">{g.player.name}</span>
                              <span className="text-sky-200">{t.playerTotal}</span>
                              <span className="text-theme-text-muted">–</span>
                              <span className="text-rose-200">{t.opponentTotal}</span>
                              <span className="text-rose-300">{g.opponent.name}</span>
                            </div>
                            <div className="text-[11px] text-theme-text-muted truncate">
                              {g.player.factionName} vs {g.opponent.factionName}
                            </div>
                            <div className="text-[10px] font-mono text-theme-text-muted mt-0.5">
                              P:{t.playerPrimary}/{t.opponentPrimary} • S:{t.playerSecondary}/{t.opponentSecondary}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSwapParsedGame(idx)}
                              className="btn-theme-secondary px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1"
                              title="Swap player and opponent sides"
                            >
                              <ArrowLeftRight className="w-3 h-3" />
                              <span>Swap</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveParsedGame(idx)}
                              className="p-1 rounded-lg text-theme-text-muted hover:text-red-400"
                              title="Remove"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {error && (
                <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImportParsed}
                  disabled={parsedGames.length === 0 || Boolean(parsingStatus)}
                  className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-40"
                >
                  Import {parsedGames.length > 0 ? `${parsedGames.length} ` : ''}Game{parsedGames.length === 1 ? '' : 's'}
                </button>
              </div>
            </>
          ) : (
            <>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleJsonFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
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
                  onClick={resetAndClose}
                  className="btn-theme-secondary px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleJsonSubmit}
                  disabled={!rawText.trim()}
                  className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-40"
                >
                  Import Game
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
