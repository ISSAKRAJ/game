import { Crosshair, Radar, X } from 'lucide-react';
import type { ProjectedEntityHud, RadarIncomingBlip } from '../engine/arThreeEngine';

interface TacticalSectorMapProps {
  entities: ProjectedEntityHud[];
  incomingBlips: RadarIncomingBlip[];
  cameraYaw: number;
  onFocusEntity: (entityId: string) => void;
  onClose: () => void;
}

/**
 * Full-size live 360° interactive Tactical Sector Map for Solo Alien Tracking.
 * Click any alien blip or table row to smoothly glide the 360° AR view straight onto it.
 */
export function TacticalSectorMap({
  entities,
  incomingBlips,
  cameraYaw,
  onFocusEntity,
  onClose,
}: TacticalSectorMapProps) {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 18;
  const maxRange = 18;

  const cosY = Math.cos(cameraYaw);
  const sinY = Math.sin(cameraYaw);
  const toSvg = (wx: number, wz: number) => {
    const rx = wx * cosY + wz * sinY;
    const rz = -wx * sinY + wz * cosY;
    const d = Math.hypot(rx, rz);
    const clamped = Math.min(d, maxRange);
    const scale = (r / maxRange) * (d > 0.001 ? clamped / d : 0);
    return { px: cx + rx * scale, py: cy + rz * scale };
  };

  const sorted = [...entities].sort((a, b) => a.distance - b.distance);

  return (
    <div
      className="ar-ui-interactive modal-backdrop"
      onClick={onClose}
    >
      <div
        className="glass-panel chamfer-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(660px, 100%)',
          maxHeight: 'calc(100dvh - 20px)',
          overflowY: 'auto',
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Radar size={18} color="#00f0ff" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div className="font-display" style={{ fontSize: '0.86rem', fontWeight: 800, letterSpacing: '0.08em' }}>
                LIVE 360° SECTOR TRACKER
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                Tap any alien blip or row to smoothly face it
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn-tactical btn-ghost"
            style={{ padding: '6px 10px', flexShrink: 0 }}
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="sector-map-grid">
          {/* Overhead live SVG radar */}
          <div style={{ display: 'grid', placeItems: 'center' }}>
            <svg
              viewBox={`0 0 ${size} ${size}`}
              style={{
                width: '100%',
                maxWidth: 260,
                height: 'auto',
                background: 'rgba(4,9,18,0.88)',
                borderRadius: 12,
                border: '1px solid rgba(0,240,255,0.32)',
              }}
            >
              {/* Range rings */}
              {[6, 12, 18].map((dist) => {
                const rr = (dist / maxRange) * r;
                return (
                  <g key={dist}>
                    <circle cx={cx} cy={cy} r={rr} fill="none" stroke="rgba(0,240,255,0.18)" strokeWidth="1" />
                    <text x={cx + 4} y={cy - rr + 10} fill="rgba(0,240,255,0.55)" fontSize="8" fontFamily="Orbitron, sans-serif">
                      {dist}m
                    </text>
                  </g>
                );
              })}

              {/* Cross axis */}
              <line x1={cx - r} y1={cy} x2={cx + r} y2={cy} stroke="rgba(0,240,255,0.12)" />
              <line x1={cx} y1={cy - r} x2={cx} y2={cy + r} stroke="rgba(0,240,255,0.12)" />

              {/* Player FOV cone pointing UP */}
              <path
                d={`M ${cx} ${cy} L ${cx - Math.sin(0.58) * r} ${cy - Math.cos(0.58) * r} A ${r} ${r} 0 0 1 ${cx + Math.sin(0.58) * r} ${cy - Math.cos(0.58) * r} Z`}
                fill="rgba(0, 240, 255, 0.1)"
              />

              {/* Alien trails & clickable blips */}
              {sorted.map((ent, idx) => {
                const pos = toSvg(ent.worldX, ent.worldZ);
                const pts = ent.trail.map((p) => {
                  const tp = toSvg(p.x, p.z);
                  return `${tp.px},${tp.py}`;
                });
                const labelDy = idx % 2 === 0 ? -(ent.isBoss ? 14 : 11) : ent.isBoss ? 19 : 16;
                return (
                  <g
                    key={ent.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      onFocusEntity(ent.id);
                      onClose();
                    }}
                  >
                    {pts.length > 1 && (
                      <polyline
                        points={pts.join(' ')}
                        fill="none"
                        stroke={ent.colorHex}
                        strokeOpacity="0.48"
                        strokeWidth={ent.isBoss ? 2.5 : 1.5}
                      />
                    )}
                    {ent.attackFlash > 0.05 && (
                      <circle cx={pos.px} cy={pos.py} r={12} fill="none" stroke="#ff2e63" strokeWidth="1.5" strokeOpacity={ent.attackFlash} />
                    )}
                    <circle cx={pos.px} cy={pos.py} r={ent.isBoss ? 8 : 5.5} fill={ent.colorHex} />
                    <rect
                      x={pos.px - 14}
                      y={pos.py + labelDy - 8}
                      width={28}
                      height={11}
                      rx={3}
                      fill="rgba(4,9,18,0.88)"
                    />
                    <text
                      x={pos.px}
                      y={pos.py + labelDy}
                      textAnchor="middle"
                      fill="#eef6ff"
                      fontSize="7.5"
                      fontFamily="Orbitron, sans-serif"
                    >
                      {Math.round(ent.distance)}m
                    </text>
                  </g>
                );
              })}

              {/* Incoming plasma threats */}
              {incomingBlips.map((b) => {
                const pos = toSvg(b.x, b.z);
                return (
                  <g key={b.id}>
                    <line x1={pos.px} y1={pos.py} x2={cx} y2={cy} stroke="rgba(255,46,99,0.45)" strokeDasharray="3 3" />
                    <circle cx={pos.px} cy={pos.py} r={b.isEnergyBall ? 4 : 2.5} fill="#ffb800" />
                  </g>
                );
              })}

              {/* Player center triangle */}
              <polygon points={`${cx},${cy - 8} ${cx + 6},${cy + 6} ${cx},${cy + 3} ${cx - 6},${cy + 6}`} fill="#ffffff" />
            </svg>
          </div>

          {/* Exact ordered hostile tracking table */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
            <div className="font-display" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', letterSpacing: '0.08em' }}>
              ACTIVE HOSTILES ({sorted.length})
            </div>
            {sorted.length === 0 ? (
              <div style={{ padding: 14, color: 'var(--text-muted)', fontSize: '0.86rem', border: '1px solid rgba(255,255,255,0.08)' }}>
                SECTOR CLEAR — AWAITING NEXT WAVE
              </div>
            ) : (
              sorted.map((ent, idx) => {
                const deg = Math.round((ent.bearingRad * 180) / Math.PI);
                const dirStr = deg >= 0 ? `${deg}° R` : `${Math.abs(deg)}° L`;
                const hpPct = Math.round((ent.hp / Math.max(1, ent.maxHp)) * 100);
                return (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => {
                      onFocusEntity(ent.id);
                      onClose();
                    }}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '22px 1fr auto',
                      gap: 8,
                      alignItems: 'center',
                      padding: '8px 10px',
                      textAlign: 'left',
                      background: 'rgba(8, 15, 28, 0.84)',
                      border: `1px solid ${ent.isBoss ? 'rgba(255,159,28,0.45)' : 'rgba(255,255,255,0.12)'}`,
                      color: '#eef6ff',
                      cursor: 'pointer',
                    }}
                  >
                    <span className="font-display" style={{ fontSize: '0.7rem', color: ent.colorHex }}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div>
                      <div className="font-display" style={{ fontSize: '0.7rem', fontWeight: 700 }}>
                        {ent.name}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {ent.distance.toFixed(1)}m • {Math.abs(deg) < 18 ? 'DEAD AHEAD' : dirStr} • HP {hpPct}%
                      </div>
                    </div>
                    <Crosshair size={14} color={ent.colorHex} />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
