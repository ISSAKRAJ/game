import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bot,
  Camera,
  Check,
  Copy,
  Play,
  ShieldAlert,
  Trash2,
  UserPlus,
  LogOut,
} from 'lucide-react';
import {
  PLAYER_PALETTE,
  type PlayerColorKey,
  type RgbColor,
  type RoomSettings,
  type RoomState,
} from '../../shared/protocol';
import { startCameraStream, stopCameraStream } from '../vision/cameraManager';
import { PersonDetectorService } from '../vision/personDetector';
import type { ServerNetworkInfo } from './HomeScreen';

interface LobbyModalProps {
  room: RoomState;
  myPlayerId: string;
  onUpdateSettings: (settings: Partial<RoomSettings>) => void;
  onUpdatePlayer: (patch: { color?: PlayerColorKey; signatureRgb?: RgbColor; team?: 'alpha' | 'bravo' }) => void;
  onToggleReady: () => void;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onStartMatch: () => void;
  onLeave: () => void;
  errorMsg: string | null;
}

export function LobbyModal({
  room,
  myPlayerId,
  onUpdateSettings,
  onUpdatePlayer,
  onToggleReady,
  onAddBot,
  onRemoveBot,
  onStartMatch,
  onLeave,
  errorMsg,
}: LobbyModalProps) {
  const isHost = room.hostId === myPlayerId;
  const me = room.players.find((p) => p.id === myPlayerId);

  const [qrUrl, setQrUrl] = useState<string>('');
  const [joinLink, setJoinLink] = useState<string>('');
  const [copied, setCopied] = useState(false);

  // Outfit Color Scanner for accurate 3+ player camera matching
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedRgb, setScannedRgb] = useState<RgbColor | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const samplerRef = useRef<PersonDetectorService | null>(null);

  useEffect(() => {
    const buildQr = (full: string) => {
      setJoinLink(full);
      QRCode.toDataURL(full, {
        width: 180,
        margin: 1,
        color: { dark: '#00f0ff', light: '#060a14' },
      })
        .then(setQrUrl)
        .catch(() => {});
    };

    fetch('/api/server-info')
      .then((r) => {
        if (!r.ok || !(r.headers.get('content-type') || '').includes('application/json')) {
          throw new Error('static');
        }
        return r.json();
      })
      .then((info: ServerNetworkInfo) => {
        const base =
          window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
            ? info.recommendedJoinUrl
            : window.location.origin;
        buildQr(`${base}/?room=${room.code}`);
      })
      .catch(() => {
        buildQr(`${window.location.origin}/?room=${room.code}`);
      });
  }, [room.code]);

  useEffect(() => {
    if (!scannerOpen) {
      stopCameraStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      return;
    }
    let cancelled = false;
    (async () => {
      if (!videoRef.current) return;
      const res = await startCameraStream(videoRef.current, 'user');
      if (cancelled) {
        stopCameraStream(res.stream, videoRef.current);
        return;
      }
      streamRef.current = res.stream;
    })();
    return () => {
      cancelled = true;
      stopCameraStream(streamRef.current, videoRef.current);
      streamRef.current = null;
    };
  }, [scannerOpen]);

  const handleCaptureOutfit = () => {
    if (!videoRef.current) return;
    if (!samplerRef.current) {
      samplerRef.current = new PersonDetectorService();
    }
    const rgb = samplerRef.current.sampleCenterOutfitRgb(videoRef.current);
    setScannedRgb(rgb);
    onUpdatePlayer({ signatureRgb: rgb });
    setScannerOpen(false);
  };

  const handleCopy = () => {
    if (!joinLink) return;
    navigator.clipboard?.writeText(joinLink).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const humanReadyCount = room.players.filter((p) => p.ready).length;
  const canStart = isHost && room.players.length >= 2;

  return (
    <div className="tactical-bg tactical-grid-overlay scroll-y" style={{ width: '100%', height: '100%', padding: '20px 16px 36px' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Top Header */}
        <div
          className="glass-panel"
          style={{
            padding: '14px 20px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', letterSpacing: '0.1em' }} className="font-display">
                BATTLE ROOM CODE
              </div>
              <div className="font-display" style={{ fontSize: '1.85rem', fontWeight: 900, color: '#00f0ff', letterSpacing: '0.2em' }}>
                {room.code}
              </div>
            </div>

            <div style={{ borderLeft: '1px solid rgba(255,255,255,0.12)', paddingLeft: 16 }}>
              <div className="font-display" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                {room.players.length} / 12 OPERATORS
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                {humanReadyCount} ready • {room.settings.teamMode === 'teams' ? 'Squads 2v2' : 'Free-For-All'}
              </div>
            </div>
          </div>

          <button type="button" className="btn-tactical btn-ghost" onClick={onLeave}>
            <LogOut size={15} /> LEAVE ROOM
          </button>
        </div>

        {errorMsg && (
          <div
            style={{
              padding: '10px 14px',
              border: '1px solid rgba(255,46,99,0.55)',
              background: 'rgba(255,46,99,0.14)',
              color: '#ffd0dc',
            }}
          >
            {errorMsg}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 16,
          }}
        >
          {/* Squad Roster */}
          <section className="glass-panel" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="font-display" style={{ fontSize: '0.92rem', letterSpacing: '0.08em' }}>
                DEPLOYED SQUAD
              </h3>
              {isHost && (
                <button type="button" className="btn-tactical" style={{ padding: '6px 11px', fontSize: '0.72rem' }} onClick={onAddBot}>
                  <UserPlus size={14} /> + HOLO-BOT
                </button>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {room.players.map((p) => {
                const pal = PLAYER_PALETTE[p.color];
                const rgbStyle = `rgb(${p.signatureRgb.r}, ${p.signatureRgb.g}, ${p.signatureRgb.b})`;
                return (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      background: p.id === myPlayerId ? 'rgba(0,240,255,0.08)' : 'rgba(6,10,20,0.72)',
                      border: `1px solid ${p.id === myPlayerId ? 'rgba(0,240,255,0.35)' : 'rgba(255,255,255,0.08)'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: '50%',
                          background: pal.hex,
                          boxShadow: `0 0 10px ${pal.hex}`,
                        }}
                      />
                      <div>
                        <div className="font-display" style={{ fontSize: '0.84rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                          {p.name}
                          {p.id === room.hostId && (
                            <span style={{ fontSize: '0.64rem', color: '#ffb800', border: '1px solid rgba(255,184,0,0.4)', padding: '1px 5px' }}>
                              HOST
                            </span>
                          )}
                          {p.isBot && (
                            <span style={{ fontSize: '0.64rem', color: '#00f0ff', border: '1px solid rgba(0,240,255,0.4)', padding: '1px 5px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <Bot size={11} /> HOLO-BOT
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span>Outfit Track:</span>
                          <span style={{ width: 12, height: 8, background: rgbStyle, border: '1px solid rgba(255,255,255,0.3)' }} />
                          {room.settings.teamMode === 'teams' && (
                            <span style={{ color: p.team === 'alpha' ? '#00f0ff' : '#ff2e63', fontWeight: 700 }}>
                              TEAM {p.team?.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {p.ready ? (
                        <span className="font-display" style={{ fontSize: '0.7rem', color: '#19ff8c', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Check size={13} /> READY
                        </span>
                      ) : (
                        <span className="font-display" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          STANDBY
                        </span>
                      )}
                      {isHost && p.isBot && (
                        <button
                          type="button"
                          onClick={() => onRemoveBot(p.id)}
                          style={{ background: 'none', border: 'none', color: '#ff6b8b', cursor: 'pointer' }}
                          title="Remove Bot"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Outfit Signature Calibration + Team Switch */}
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn-tactical btn-ghost" style={{ flex: 1, fontSize: '0.74rem' }} onClick={() => setScannerOpen((v) => !v)}>
                <Camera size={15} /> {scannerOpen ? 'CLOSE SCANNER' : 'SCAN MY OUTFIT COLOR'}
              </button>
              {room.settings.teamMode === 'teams' && me && (
                <button
                  type="button"
                  className="btn-tactical btn-ghost"
                  style={{ fontSize: '0.74rem' }}
                  onClick={() => onUpdatePlayer({ team: me.team === 'alpha' ? 'bravo' : 'alpha' })}
                >
                  SWITCH TEAM
                </button>
              )}
            </div>

            {scannedRgb && (
              <div style={{ fontSize: '0.8rem', color: '#9de5ff', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Locked Outfit RGB:</span>
                <span
                  style={{
                    width: 18,
                    height: 12,
                    background: `rgb(${scannedRgb.r}, ${scannedRgb.g}, ${scannedRgb.b})`,
                    border: '1px solid #fff',
                  }}
                />
                <span>Helps cameras identify you in 3+ player battles!</span>
              </div>
            )}

            {scannerOpen && (
              <div style={{ position: 'relative', border: '1px solid rgba(0,240,255,0.4)', overflow: 'hidden' }}>
                <video ref={videoRef} playsInline muted style={{ width: '100%', height: 190, objectFit: 'cover', display: 'block' }} />
                <div
                  style={{
                    position: 'absolute',
                    left: '35%',
                    top: '35%',
                    width: '30%',
                    height: '30%',
                    border: '2px dashed #00f0ff',
                    pointerEvents: 'none',
                  }}
                />
                <button
                  type="button"
                  className="btn-tactical"
                  onClick={handleCaptureOutfit}
                  style={{ position: 'absolute', bottom: 10, left: '50%', transform: 'translateX(-50%)', padding: '7px 14px', fontSize: '0.74rem' }}
                >
                  LOCK SHIRT COLOR
                </button>
              </div>
            )}
          </section>

          {/* Match Rules + Mobile QR Invite */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* QR Invite Card */}
            <div className="glass-panel" style={{ padding: '18px 20px', display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              {qrUrl && (
                <img
                  src={qrUrl}
                  alt="Join Room QR"
                  style={{ width: 128, height: 128, border: '1px solid rgba(0,240,255,0.4)', flexShrink: 0 }}
                />
              )}
              <div style={{ flex: 1, minWidth: 190, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="font-display" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#00f0ff' }}>
                  INVITE FRIENDS ON WI-FI
                </div>
                <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.38 }}>
                  Scan this QR code on friends' phones. On mobile, accept the local HTTPS security
                  prompt once to enable live AR camera & gyroscope.
                </p>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input-tactical" readOnly value={joinLink} style={{ fontSize: '0.72rem', padding: '7px 10px' }} />
                  <button type="button" className="btn-tactical" style={{ padding: '7px 12px', fontSize: '0.72rem' }} onClick={handleCopy}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Match Configuration */}
            <div className="glass-panel" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h3 className="font-display" style={{ fontSize: '0.9rem', letterSpacing: '0.08em' }}>
                COMBAT PARAMETERS {isHost ? '' : '(HOST CONTROLLED)'}
              </h3>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: 4 }}>MODE</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['ffa', 'teams'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={!isHost}
                        className={`btn-tactical ${room.settings.teamMode === m ? '' : 'btn-ghost'}`}
                        style={{ flex: 1, padding: '7px', fontSize: '0.72rem' }}
                        onClick={() => onUpdateSettings({ teamMode: m })}
                      >
                        {m === 'ffa' ? 'FFA' : 'TEAMS'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: 4 }}>MAX HP</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {([100, 150, 200] as const).map((hp) => (
                      <button
                        key={hp}
                        type="button"
                        disabled={!isHost}
                        className={`btn-tactical ${room.settings.maxHp === hp ? '' : 'btn-ghost'}`}
                        style={{ flex: 1, padding: '7px', fontSize: '0.72rem' }}
                        onClick={() => onUpdateSettings({ maxHp: hp })}
                      >
                        {hp}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: 4 }}>DURATION</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {([120, 180, 300] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={!isHost}
                        className={`btn-tactical ${room.settings.matchDurationSec === sec ? '' : 'btn-ghost'}`}
                        style={{ flex: 1, padding: '7px', fontSize: '0.72rem' }}
                        onClick={() => onUpdateSettings({ matchDurationSec: sec })}
                      >
                        {sec / 60}M
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: 4 }}>KILL LIMIT</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[5, 10, 15].map((kl) => (
                      <button
                        key={kl}
                        type="button"
                        disabled={!isHost}
                        className={`btn-tactical ${room.settings.killLimit === kl ? '' : 'btn-ghost'}`}
                        style={{ flex: 1, padding: '7px', fontSize: '0.72rem' }}
                        onClick={() => onUpdateSettings({ killLimit: kl })}
                      >
                        {kl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                {!isHost && (
                  <button type="button" className="btn-tactical" style={{ flex: 1, padding: '13px' }} onClick={onToggleReady}>
                    {me?.ready ? 'CANCEL READY' : 'MARK READY'}
                  </button>
                )}
                {isHost && (
                  <button
                    type="button"
                    className="btn-tactical btn-crimson"
                    style={{ flex: 1, padding: '14px' }}
                    disabled={!canStart}
                    onClick={onStartMatch}
                  >
                    <Play size={16} /> {canStart ? 'DEPLOY SQUAD TO AR ARENA' : 'NEED 2 PLAYERS OR + HOLO-BOT'}
                  </button>
                )}
              </div>

              {isHost && room.players.length < 2 && (
                <div style={{ fontSize: '0.82rem', color: '#ffcf70', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldAlert size={15} />
                  Waiting for a friend to join — or click &ldquo;+ HOLO-BOT&rdquo; to test Power Battles right now!
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
