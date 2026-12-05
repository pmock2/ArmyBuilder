import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, Radio, Copy, Check, QrCode, Loader2, Unlink, Camera, Wifi, WifiOff } from 'lucide-react';
import { SavedGame } from '../../types/playNow';
import {
  createLiveGameRoom,
  formatRoomQrPayload,
  joinLiveGameRoom,
  peekLiveGameRoom,
  LiveRoomPreview,
  normalizeRoomCode
} from '../../utils/playNowLiveSync';
import { generateQRCode, qrToSvgDataUrl } from '../../utils/qrCode';
import { detectQRFromVideoFrame } from '../../utils/qrScanner';

interface PlayNowLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  game: SavedGame;
  syncStatus: 'connecting' | 'connected' | 'offline';
  opponentConnected: boolean;
  connectedCount?: number;
  maxPlayers?: number;
  onRoomCreated: (roomCode: string) => void;
  onUnlinkRoom: () => void;
}

export const PlayNowLinkModal: React.FC<PlayNowLinkModalProps> = ({
  isOpen,
  onClose,
  game,
  syncStatus,
  opponentConnected,
  connectedCount = 1,
  maxPlayers,
  onRoomCreated,
  onUnlinkRoom
}) => {
  const effectiveMaxPlayers = maxPlayers || (game.isDoubles ? 4 : 2);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const roomCode = game.liveSync?.roomCode || '';
  const qrDataUrl = useMemo(() => {
    if (!roomCode) return '';
    try {
      const qr = generateQRCode(formatRoomQrPayload(roomCode), 'M');
      return qrToSvgDataUrl(qr, 3);
    } catch {
      return '';
    }
  }, [roomCode]);

  if (!isOpen) return null;

  const handleCreate = async () => {
    setCreating(true);
    setError('');
    try {
      const code = await createLiveGameRoom(game);
      onRoomCreated(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create live room.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = roomCode;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="bg-theme-surface border border-theme-border rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card">
          <div className="flex items-center gap-2">
            <Radio className={`w-4 h-4 ${roomCode ? 'text-emerald-400' : 'text-sky-400'}`} />
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
              Live Game Sync
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {!roomCode ? (
            <>
              <p className="text-xs text-theme-text-secondary leading-relaxed">
                {game.isDoubles
                  ? 'Link up to 4 devices so both teams can track scoring together in real time. Room state persists for 24 hours across screen locks and app switches.'
                  : 'Link your opponent’s device so both players can score in real time. Room state persists in the cloud for 24 hours—stays synced across screen locks and app switches.'}
              </p>

              {error && (
                <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={handleCreate}
                disabled={creating}
                className="btn-theme-primary w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
                <span>{creating ? 'Creating Live Room...' : 'Create Live Room'}</span>
              </button>
            </>
          ) : (
            <>
              {/* Status Strip */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-theme-bg border border-theme-border-subtle text-xs">
                <div className="flex items-center gap-2">
                  {syncStatus === 'offline' ? (
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span className="font-semibold text-theme-text">
                    {syncStatus === 'offline'
                      ? 'Offline (will sync on reconnect)'
                      : effectiveMaxPlayers > 2
                      ? `${connectedCount} / ${effectiveMaxPlayers} Players Connected`
                      : game.liveSync?.role === 'guest'
                      ? 'Synced with Host'
                      : opponentConnected
                      ? 'Opponent Connected'
                      : 'Waiting for opponent...'}
                  </span>
                </div>
                <span className="text-[10px] font-mono uppercase text-theme-text-muted">
                  {game.liveSync?.role}
                </span>
              </div>

              {/* Room Code + Copy */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-theme-card border border-theme-border">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-theme-text-muted">
                    Room Code
                  </div>
                  <div className="font-mono text-2xl font-black tracking-[0.22em] text-theme-text">
                    {roomCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="btn-theme-secondary px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* QR Code */}
              {qrDataUrl && (
                <div className="flex flex-col items-center gap-2">
                  <div className="p-2.5 rounded-2xl bg-white shadow-inner">
                    <img src={qrDataUrl} alt={`Room ${roomCode} QR`} className="w-44 h-44 block" />
                  </div>
                  <p className="text-[11px] text-theme-text-muted text-center">
                    Opponent taps <strong>Join Live</strong> in Play Now and scans this QR or enters the code.
                  </p>
                </div>
              )}

              {/* Disconnect */}
              <div className="pt-2 border-t border-theme-border-subtle flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onUnlinkRoom();
                    onClose();
                  }}
                  className="text-xs font-semibold text-red-400 hover:text-red-300 flex items-center gap-1.5"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect Live Sync</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-theme-secondary px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                >
                  Done
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

interface PlayNowJoinLiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  onJoinedGame: (game: SavedGame) => void;
}

export const PlayNowJoinLiveModal: React.FC<PlayNowJoinLiveModalProps> = ({
  isOpen,
  onClose,
  onJoinedGame
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [doublesPreview, setDoublesPreview] = useState<LiveRoomPreview | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setError('');
      setCodeInput('');
      setDoublesPreview(null);
    }
    return () => stopCamera();
  }, [isOpen]);

  const performJoin = async (rawCode: string, chosenTeam?: 'host' | 'guest') => {
    const clean = normalizeRoomCode(rawCode);
    if (clean.length !== 6) {
      setError('Enter a 6-character room code.');
      return;
    }
    stopCamera();
    setJoining(true);
    setError('');
    try {
      if (!chosenTeam) {
        const preview = await peekLiveGameRoom(clean);
        if (preview.isDoubles) {
          setDoublesPreview(preview);
          setJoining(false);
          return;
        }
      }
      const joined = await joinLiveGameRoom(clean, chosenTeam);
      onJoinedGame(joined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join live room.');
    } finally {
      setJoining(false);
    }
  };

  useEffect(() => {
    if (!scanning) return;
    let cancelled = false;
    let timerId: number | null = null;

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' }
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const scanLoop = async () => {
          if (cancelled || !videoRef.current || !canvasRef.current) return;
          const raw = await detectQRFromVideoFrame(videoRef.current, canvasRef.current);
          if (raw) {
            const code = normalizeRoomCode(raw);
            if (code.length === 6) {
              setCodeInput(code);
              performJoin(code);
              return;
            }
          }
          timerId = window.setTimeout(scanLoop, 300);
        };
        timerId = window.setTimeout(scanLoop, 400);
      } catch {
        setError('Could not access camera. Enter the 6-character room code manually.');
        setScanning(false);
      }
    };

    start();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [scanning]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="bg-theme-surface border border-theme-border rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-theme-border-subtle bg-theme-card">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-400" />
            <h3 className="font-warhammer text-sm sm:text-base font-bold text-theme-text">
              Join Live Game
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-theme-icon min-w-[32px] min-h-[32px] rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {doublesPreview ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-emerald-300">
                  Doubles Room • {doublesPreview.roomCode}
                </span>
                <span className="font-mono text-theme-text-muted">
                  {doublesPreview.connectedCount}/{doublesPreview.maxPlayers} connected
                </span>
              </div>
              <p className="text-xs text-theme-text-secondary">
                Choose which team you&apos;re playing on so the scoreboard matches your perspective:
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => performJoin(doublesPreview.roomCode, 'host')}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl border border-sky-500/50 bg-sky-950/35 hover:bg-sky-950/55 transition-colors disabled:opacity-50"
                >
                  <div className="text-xs font-bold text-sky-200">{doublesPreview.team1Name}</div>
                  <div className="text-[11px] text-theme-text-muted truncate">{doublesPreview.team1Faction}</div>
                </button>
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => performJoin(doublesPreview.roomCode, 'guest')}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl border border-rose-500/50 bg-rose-950/35 hover:bg-rose-950/55 transition-colors disabled:opacity-50"
                >
                  <div className="text-xs font-bold text-rose-200">{doublesPreview.team2Name}</div>
                  <div className="text-[11px] text-theme-text-muted truncate">{doublesPreview.team2Faction}</div>
                </button>
              </div>
              {error && (
                <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              <button
                type="button"
                onClick={() => setDoublesPreview(null)}
                className="btn-theme-secondary w-full py-2 rounded-xl text-xs font-semibold"
              >
                Back
              </button>
            </div>
          ) : scanning ? (
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden bg-black border border-theme-border aspect-square">
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                <canvas ref={canvasRef} className="hidden" />
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="btn-theme-secondary w-full py-2 rounded-xl text-xs font-semibold"
              >
                Cancel Camera
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-theme-text-muted">
                  6-Character Room Code
                </label>
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(normalizeRoomCode(e.target.value));
                    if (error) setError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && codeInput.length === 6) performJoin(codeInput);
                  }}
                  maxLength={6}
                  placeholder="ABC123"
                  className="w-full rounded-xl bg-theme-bg border border-theme-border px-3 py-2.5 text-center font-mono text-xl font-black tracking-[0.25em] uppercase text-theme-text placeholder:text-theme-text-muted/50 focus:outline-none focus:border-theme-accent"
                />
              </div>

              <button
                type="button"
                onClick={() => setScanning(true)}
                className="btn-theme-secondary w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5" />
                <QrCode className="w-3.5 h-3.5" />
                <span>Scan Host QR Code</span>
              </button>
            </>
          )}

          {error && (
            <p className="text-xs text-red-400 bg-red-950/40 border border-red-500/40 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          {!scanning && !doublesPreview && (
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
                onClick={() => performJoin(codeInput)}
                disabled={joining || codeInput.length !== 6}
                className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
              >
                {joining && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{joining ? 'Joining...' : 'Join Game'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
