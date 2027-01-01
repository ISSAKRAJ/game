import { useEffect, useState } from 'react';
import {
  Crosshair,
  Shield,
  Sparkles,
  Users,
  Video,
  Zap,
  Smartphone,
  ChevronRight,
  PackageOpen,
  Coins,
  Gem,
} from 'lucide-react';
import { PLAYER_PALETTE, type PlayerColorKey } from '../../shared/protocol';
import {
  RARITY_META,
  SKIN_CATALOG,
  WEAPON_CATALOG,
  WEAPON_ORDER,
  type GachaProfile,
} from '../game/arsenal';
import { WeaponSilhouetteSvg } from './GachaModal';

export interface ServerNetworkInfo {
  httpPort: number;
  httpsPort: number;
  lanIps: string[];
  httpUrl: string;
  httpsLanUrl: string;
  recommendedJoinUrl: string;
}

interface HomeScreenProps {
  playerName: string;
  playerColor: PlayerColorKey;
  initialRoomCode: string;
  gachaProfile: GachaProfile;
  onOpenGacha: (tab: 'drops' | 'arsenal') => void;
  onNameChange: (name: string) => void;
  onColorChange: (color: PlayerColorKey) => void;
  onStartSolo: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  errorMsg: string | null;
  busy: boolean;
}

export function HomeScreen({
  playerName,
  playerColor,
  initialRoomCode,
  gachaProfile,
  onOpenGacha,
  onNameChange,
  onColorChange,
  onStartSolo,
  onCreateRoom,
  onJoinRoom,
  errorMsg,
  busy,
}: HomeScreenProps) {
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [netInfo, setNetInfo] = useState<ServerNetworkInfo | null>(null);

  useEffect(() => {
    if (initialRoomCode) setJoinCode(initialRoomCode);
  }, [initialRoomCode]);

  useEffect(() => {
    fetch('/api/server-info')
      .then((r) => {
        if (!r.ok || !(r.headers.get('content-type') || '').includes('application/json')) {
          throw new Error('static');
        }
        return r.json();
      })
      .then((data: ServerNetworkInfo) => setNetInfo(data))
      .catch(() => setNetInfo(null));
  }, []);

  const colorKeys = Object.keys(PLAYER_PALETTE) as PlayerColorKey[];

  return (
    <div className="tactical-bg tactical-grid-overlay scroll-y" style={{ width: '100%', height: '100%', padding: '20px 16px 36px' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* Header Bar */}
        <header
          className="glass-panel"
          style={{
            padding: '16px 22px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 44,
                height: 44,
                display: 'grid',
                placeItems: 'center',
                border: '1px solid rgba(0,240,255,0.45)',
                background: 'rgba(0,240,255,0.08)',
              }}
            >
              <Crosshair size={24} color="#00f0ff" />
            </div>
            <div>
              <div className="font-display" style={{ fontSize: '1.3rem', fontWeight: 900, letterSpacing: '0.12em' }}>
                AETHER STRIKE <span style={{ color: '#00f0ff' }}>// AR</span>
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                TACTICAL MIXED-REALITY COMBAT & LIVE PERSON TRACKING
              </div>
            </div>
          </div>

          {netInfo ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 12px',
                border: '1px solid rgba(25,255,140,0.25)',
                background: 'rgba(25,255,140,0.06)',
                fontSize: '0.78rem',
                color: '#a8ffd0',
              }}
            >
              <Smartphone size={15} />
              <span>
                MOBILE LAN HTTPS: <strong className="font-display">{netInfo.httpsLanUrl}</strong>
              </span>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 12px',
                border: '1px solid rgba(0,240,255,0.28)',
                background: 'rgba(0,240,255,0.06)',
                fontSize: '0.78rem',
                color: '#9cf6ff',
              }}
            >
              <Smartphone size={15} />
              <span>
                CLOUD AR READY: <strong className="font-display">HTTPS + P2P SQUADS</strong>
              </span>
            </div>
          )}
        </header>

        {errorMsg && (
          <div
            style={{
              padding: '10px 16px',
              border: '1px solid rgba(255,46,99,0.55)',
              background: 'rgba(255,46,99,0.14)',
              color: '#ffd0dc',
              fontSize: '0.9rem',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Operator Profile Card */}
        <section className="glass-panel" style={{ padding: '18px 22px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
              gap: 18,
              alignItems: 'end',
            }}
          >
            <div>
              <label
                className="font-display"
                style={{ display: 'block', fontSize: '0.72rem', color: '#8ab4d8', marginBottom: 6, letterSpacing: '0.1em' }}
              >
                OPERATOR CALLSIGN
              </label>
              <input
                className="input-tactical"
                maxLength={18}
                placeholder="ENTER CALLSIGN"
                value={playerName}
                onChange={(e) => onNameChange(e.target.value)}
              />
            </div>

            <div>
              <label
                className="font-display"
                style={{ display: 'block', fontSize: '0.72rem', color: '#8ab4d8', marginBottom: 8, letterSpacing: '0.1em' }}
              >
                AURA & PLASMA SIGNATURE
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {colorKeys.map((key) => {
                  const p = PLAYER_PALETTE[key];
                  const selected = playerColor === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onColorChange(key)}
                      title={p.label}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 11px',
                        border: selected ? `1.5px solid ${p.hex}` : '1px solid rgba(255,255,255,0.14)',
                        background: selected ? 'rgba(255,255,255,0.09)' : 'rgba(6,10,20,0.75)',
                        color: '#e8f1ff',
                        cursor: 'pointer',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                      }}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: p.hex,
                          boxShadow: `0 0 10px ${p.hex}`,
                        }}
                      />
                      {key.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Gacha Supply Drops & Weapon Armory Strip */}
        {(() => {
          const eqW = WEAPON_CATALOG[gachaProfile.equippedWeapon];
          const eqSkin = SKIN_CATALOG[gachaProfile.equippedSkins[gachaProfile.equippedWeapon] || 'obsidian'];
          const eqMeta = RARITY_META[eqW.baseRarity];
          const eqLv = gachaProfile.weaponLevels[gachaProfile.equippedWeapon] || 1;
          return (
            <section
              className="glass-panel chamfer-card"
              style={{
                padding: '15px 20px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
                borderColor: 'rgba(255, 184, 0, 0.35)',
                background:
                  'linear-gradient(120deg, rgba(14, 18, 28, 0.9), rgba(24, 17, 10, 0.86))',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ padding: '6px 10px', background: 'rgba(4,8,16,0.78)', border: `1px solid ${eqMeta.hex}` }}>
                  <WeaponSilhouetteSvg
                    weaponId={eqW.id}
                    color={eqSkin.id === 'obsidian' ? eqW.tracerColor : eqSkin.accentHex}
                    width={108}
                    height={32}
                  />
                </div>
                <div>
                  <div className="font-display" style={{ fontSize: '0.64rem', color: eqMeta.hex, letterSpacing: '0.1em' }}>
                    EQUIPPED // {eqMeta.label} • LV.{eqLv}
                  </div>
                  <div className="font-display" style={{ fontSize: '1rem', fontWeight: 800 }}>
                    {eqW.name}
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 3, fontSize: '0.78rem', color: '#c4d6eb' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#ffb800', fontWeight: 700 }}>
                      <Coins size={13} /> {gachaProfile.credits} CR
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#19ff8c', fontWeight: 700 }}>
                      <Gem size={13} /> {gachaProfile.shards} SHARDS
                    </span>
                    <span>
                      WEAPONS: <strong>{gachaProfile.unlockedWeapons.length}/{WEAPON_ORDER.length}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-tactical btn-amber"
                  onClick={() => onOpenGacha('drops')}
                >
                  <PackageOpen size={15} /> SUPPLY DROPS
                </button>
                <button
                  type="button"
                  className="btn-tactical btn-ghost"
                  onClick={() => onOpenGacha('arsenal')}
                >
                  ARMORY & SKINS
                </button>
              </div>
            </section>
          );
        })()}

        {/* Two Core Combat Modes */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
            gap: 18,
          }}
        >
          {/* SOLO ALIEN INVASION AR */}
          <article
            className="glass-panel chamfer-card"
            style={{
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 18,
              borderColor: 'rgba(0,240,255,0.32)',
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span
                  className="font-display"
                  style={{
                    fontSize: '0.7rem',
                    padding: '4px 9px',
                    border: '1px solid rgba(0,240,255,0.45)',
                    color: '#00f0ff',
                    letterSpacing: '0.1em',
                  }}
                >
                  SOLO AR DEPLOYMENT
                </span>
                <Zap size={20} color="#00f0ff" />
              </div>

              <h2 className="font-display" style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: 8 }}>
                ALIEN INVASION AR
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.96rem', lineHeight: 1.45 }}>
                Engage ordered waves of 3D biomech aliens in silky-smooth 360° AR tracking.
                Switch between 5 Gacha weapons with full gun kinematics, monitor every hostile on
                the live Sector Radar, and earn Aether Credits for mythic drops.
              </p>

              <ul
                style={{
                  listStyle: 'none',
                  marginTop: 14,
                  display: 'grid',
                  gap: 6,
                  fontSize: '0.88rem',
                  color: '#c8d8ee',
                }}
              >
                <li>• 5 Articulated 3D Weapons + Gacha Skins & LV.5 Upgrades</li>
                <li>• Smooth 360° Quaternion Tracking + Live Alien Motion Radar [M]</li>
                <li>• Ordered Perimeter HUD — Unobstructed Center Enemy View</li>
              </ul>
            </div>

            <button type="button" className="btn-tactical" onClick={onStartSolo} style={{ width: '100%', padding: '14px' }}>
              LAUNCH SOLO AR MISSION <ChevronRight size={17} />
            </button>
          </article>

          {/* GROUP FRIENDS PVP POWER BATTLE */}
          <article
            className="glass-panel chamfer-card"
            style={{
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 18,
              borderColor: 'rgba(255,46,99,0.34)',
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span
                  className="font-display"
                  style={{
                    fontSize: '0.7rem',
                    padding: '4px 9px',
                    border: '1px solid rgba(255,46,99,0.45)',
                    color: '#ff2e63',
                    letterSpacing: '0.1em',
                  }}
                >
                  MULTIPLAYER ROOM PVP
                </span>
                <Users size={20} color="#ff2e63" />
              </div>

              <h2 className="font-display" style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: 8 }}>
                SQUAD POWER BATTLE AR
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.96rem', lineHeight: 1.45 }}>
                Create a battle room with friends on your phones. Live AI vision detects real
                people in your camera feed, locks floating health bars over them, and syncs live
                damage, Energy Ball attacks & Defensive Shields across every screen.
              </p>

              <ul
                style={{
                  listStyle: 'none',
                  marginTop: 14,
                  display: 'grid',
                  gap: 6,
                  fontSize: '0.88rem',
                  color: '#c8d8ee',
                }}
              >
                <li>• Real-time Person Detection & Floating Synced Health Bars</li>
                <li>• Throw Homing Energy Balls — Target sees Incoming Attack!</li>
                <li>• Optional Holo-Bot Opponents for Solo PvP Testing</li>
              </ul>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="btn-tactical btn-crimson"
                onClick={onCreateRoom}
                disabled={busy}
                style={{ width: '100%', padding: '13px' }}
              >
                CREATE BATTLE ROOM <ChevronRight size={17} />
              </button>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input-tactical"
                  maxLength={6}
                  placeholder="ROOM CODE (E.G. A7K2)"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  style={{ flex: 1, textTransform: 'uppercase' }}
                />
                <button
                  type="button"
                  className="btn-tactical"
                  disabled={busy || joinCode.trim().length < 4}
                  onClick={() => onJoinRoom(joinCode.trim())}
                >
                  JOIN
                </button>
              </div>
            </div>
          </article>
        </div>

        {/* Combat Arsenals Strip */}
        <section
          className="glass-panel"
          style={{
            padding: '16px 20px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
            <Crosshair size={18} color="#ff2e63" style={{ marginTop: 2, flexShrink: 0 }} />
            <div>
              <div className="font-display" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                RAIL-CARBINE [CLICK / FIRE]
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Precision rapid plasma fire. Upper-zone hits trigger critical damage.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
            <Sparkles size={18} color="#00f0ff" style={{ marginTop: 2, flexShrink: 0 }} />
            <div>
              <div className="font-display" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                PLASMA ORB [HOLD E / R-CLICK]
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Charge & hurl a swirling Energy Ball with heavy splash & homing warning.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
            <Shield size={18} color="#7df9ff" style={{ marginTop: 2, flexShrink: 0 }} />
            <div>
              <div className="font-display" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                AEGIS SHIELD [HOLD Q / SHIFT]
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Deploys a hexagonal barrier over your body to block incoming shots & orbs.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 11, alignItems: 'flex-start' }}>
            <Video size={18} color="#ffb800" style={{ marginTop: 2, flexShrink: 0 }} />
            <div>
              <div className="font-display" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                AR BATTLE REC [REC BUTTON]
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Capture live camera + 3D effects + health bar drains to downloadable video.
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
