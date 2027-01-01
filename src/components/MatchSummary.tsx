import { Download, Home, PackageOpen, RotateCcw, Trophy } from 'lucide-react';
import { PLAYER_PALETTE, type RoomState } from '../../shared/protocol';
import type { SoloMatchResult } from './ArGameView';

interface MatchSummaryProps {
  mode: 'solo' | 'pvp';
  soloResult: SoloMatchResult | null;
  room: RoomState | null;
  myPlayerId: string | null;
  recordedClipUrl: string | null;
  onOpenGacha: () => void;
  onRematch: () => void;
  onReturnHome: () => void;
}

export function MatchSummary({
  mode,
  soloResult,
  room,
  myPlayerId,
  recordedClipUrl,
  onOpenGacha,
  onRematch,
  onReturnHome,
}: MatchSummaryProps) {
  const sortedPlayers = room
    ? [...room.players].sort((a, b) => b.kills - a.kills || b.score - a.score)
    : [];
  const winner = room ? sortedPlayers.find((p) => p.id === room.winnerId) || sortedPlayers[0] : null;
  const isHost = room?.hostId === myPlayerId;

  return (
    <div className="tactical-bg tactical-grid-overlay scroll-y" style={{ width: '100%', height: '100%', padding: '24px 16px' }}>
      <div style={{ maxWidth: 860, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="glass-panel chamfer-card" style={{ padding: '26px 24px', textAlign: 'center' }}>
          <Trophy size={38} color="#ffb800" style={{ marginBottom: 10 }} />
          <div className="font-display" style={{ fontSize: '0.78rem', color: '#00f0ff', letterSpacing: '0.16em' }}>
            AFTER-ACTION COMBAT REPORT
          </div>

          {mode === 'solo' && soloResult ? (
            <>
              <h1 className="font-display" style={{ fontSize: '1.9rem', fontWeight: 900, marginTop: 6 }}>
                WAVE {soloResult.waveReached} REACHED
              </h1>
              <p style={{ color: 'var(--text-muted)', marginTop: 6 }}>
                Final Tactical Score: <strong style={{ color: '#fff' }}>{soloResult.score}</strong> • Survived{' '}
                {soloResult.survivedSec}s
              </p>

              <div
                style={{
                  marginTop: 20,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: 12,
                }}
              >
                {[
                  ['ALIENS DESTROYED', soloResult.kills, '#00f0ff'],
                  [
                    'ACCURACY',
                    `${soloResult.shotsFired > 0 ? Math.round((soloResult.shotsHit / soloResult.shotsFired) * 100) : 0}%`,
                    '#19ff8c',
                  ],
                  ['CREDITS EARNED', `+${soloResult.creditsEarned}`, '#ffb800'],
                  ['ENERGY ORB HITS', soloResult.energyHits, '#7df9ff'],
                  ['DAMAGE BLOCKED', soloResult.damageBlocked, '#00e5ff'],
                ].map(([label, val, col]) => (
                  <div
                    key={String(label)}
                    style={{ padding: '12px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(5,9,18,0.75)' }}
                  >
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{label}</div>
                    <div className="font-display" style={{ fontSize: '1.3rem', fontWeight: 800, color: String(col), marginTop: 4 }}>
                      {val}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <h1 className="font-display" style={{ fontSize: '1.85rem', fontWeight: 900, marginTop: 6 }}>
                {room?.settings.teamMode === 'teams'
                  ? room.winnerTeam
                    ? `TEAM ${room.winnerTeam.toUpperCase()} VICTORY`
                    : 'TACTICAL DRAW'
                  : winner
                    ? `${winner.name.toUpperCase()} DOMINATES`
                    : 'MATCH COMPLETE'}
              </h1>

              <div style={{ marginTop: 18, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.15)', color: 'var(--text-muted)' }}>
                      <th style={{ padding: '8px 6px' }}>OPERATOR</th>
                      <th style={{ padding: '8px 6px' }}>KILLS</th>
                      <th style={{ padding: '8px 6px' }}>DEATHS</th>
                      <th style={{ padding: '8px 6px' }}>DMG DEALT</th>
                      <th style={{ padding: '8px 6px' }}>BLOCKED</th>
                      <th style={{ padding: '8px 6px' }}>SCORE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedPlayers.map((p) => {
                      const pal = PLAYER_PALETTE[p.color];
                      return (
                        <tr
                          key={p.id}
                          style={{
                            borderBottom: '1px solid rgba(255,255,255,0.06)',
                            background: p.id === myPlayerId ? 'rgba(0,240,255,0.08)' : 'transparent',
                          }}
                        >
                          <td style={{ padding: '10px 6px', fontWeight: 700, color: pal.hex }}>{p.name}</td>
                          <td style={{ padding: '10px 6px' }}>{p.kills}</td>
                          <td style={{ padding: '10px 6px' }}>{p.deaths}</td>
                          <td style={{ padding: '10px 6px' }}>{p.damageDealt}</td>
                          <td style={{ padding: '10px 6px', color: '#7df9ff' }}>{p.damageBlocked}</td>
                          <td className="font-display" style={{ padding: '10px 6px', fontWeight: 700 }}>
                            {p.score}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
          <button type="button" className="btn-tactical btn-amber" onClick={onOpenGacha}>
            <PackageOpen size={16} /> OPEN SUPPLY DROPS
          </button>

          {recordedClipUrl && (
            <a
              href={recordedClipUrl}
              download={`aether-strike-battle-${Date.now()}.webm`}
              className="btn-tactical"
              style={{ textDecoration: 'none' }}
            >
              <Download size={16} /> DOWNLOAD BATTLE RECORDING
            </a>
          )}

          {(mode === 'solo' || isHost) && (
            <button type="button" className="btn-tactical btn-crimson" onClick={onRematch}>
              <RotateCcw size={16} /> {mode === 'solo' ? 'DEPLOY AGAIN' : 'RETURN TO ROOM LOBBY'}
            </button>
          )}

          <button type="button" className="btn-tactical btn-ghost" onClick={onReturnHome}>
            <Home size={16} /> COMMAND HOME
          </button>
        </div>
      </div>
    </div>
  );
}
