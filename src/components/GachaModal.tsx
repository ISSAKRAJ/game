import { useState } from 'react';
import {
  Check,
  Coins,
  Gem,
  Lock,
  PackageOpen,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  GACHA_COST_10X,
  GACHA_COST_1X,
  GACHA_COST_5X,
  PITY_EPIC,
  PITY_LEGENDARY,
  RARITY_META,
  SKIN_CATALOG,
  SKIN_ORDER,
  WEAPON_CATALOG,
  WEAPON_ORDER,
  computeEffectiveDamage,
  getUpgradeCost,
  performGachaPulls,
  upgradeWeaponLevel,
  type GachaProfile,
  type GachaReward,
  type SkinId,
  type WeaponId,
} from '../game/arsenal';
import { soundEngine } from '../audio/soundEngine';

interface GachaModalProps {
  profile: GachaProfile;
  initialTab?: 'drops' | 'arsenal';
  onUpdateProfile: (next: GachaProfile) => void;
  onEquipWeapon?: (weaponId: WeaponId) => void;
  onEquipSkin?: (weaponId: WeaponId, skinId: SkinId) => void;
  onClose: () => void;
}

export function WeaponSilhouetteSvg({
  weaponId,
  color = '#00f0ff',
  width = 110,
  height = 38,
}: {
  weaponId: WeaponId;
  color?: string;
  width?: number;
  height?: number;
}) {
  return (
    <svg width={width} height={height} viewBox="0 0 120 40" fill="none">
      {weaponId === 'rail_carbine' && (
        <g>
          <path d="M12 16H78L92 14H112V19H94L84 21H52L46 28H34L38 21H24L20 34H10L16 21H12V16Z" fill="#233042" stroke={color} strokeWidth="1.4" />
          <rect x="64" y="15.5" width="46" height="2.2" fill={color} />
          <rect x="38" y="10" width="22" height="5" fill="#131c29" stroke={color} strokeWidth="1" />
        </g>
      )}
      {weaponId === 'pulse_shotgun' && (
        <g>
          <path d="M10 14H66L76 12H106V23H74L64 25H34L28 35H16L22 24H10V14Z" fill="#2a2420" stroke={color} strokeWidth="1.5" />
          <rect x="74" y="14.5" width="30" height="2.4" fill={color} />
          <rect x="74" y="18.8" width="30" height="2.4" fill={color} opacity="0.7" />
          <rect x="44" y="23" width="24" height="5.5" rx="1" fill="#11151d" stroke={color} strokeWidth="1" />
        </g>
      )}
      {weaponId === 'vortex_smg' && (
        <g>
          <path d="M22 14H72L86 15H100V21H82L70 24H46L42 35H30L34 24H22V14Z" fill="#1b2b27" stroke={color} strokeWidth="1.4" />
          <circle cx="56" cy="24" r="7.5" fill="#101a18" stroke={color} strokeWidth="1.5" />
          <circle cx="56" cy="24" r="3" fill={color} />
          <rect x="42" y="9" width="14" height="4" fill="#101a18" stroke={color} strokeWidth="1" />
        </g>
      )}
      {weaponId === 'omega_lance' && (
        <g>
          <path d="M6 17H48L56 15H118V18.5H62L54 21H26L22 34H12L17 21H6V17Z" fill="#282319" stroke={color} strokeWidth="1.4" />
          <rect x="58" y="16" width="58" height="1.8" fill={color} />
          <rect x="26" y="8" width="30" height="6" rx="1.5" fill="#14130f" stroke={color} strokeWidth="1.3" />
          <circle cx="55" cy="11" r="2.2" fill={color} />
        </g>
      )}
      {weaponId === 'solar_nova' && (
        <g>
          <path d="M12 12H58L68 9H96L108 13V26L96 29H66L54 26H32L28 36H16L22 25H12V12Z" fill="#2c171f" stroke={color} strokeWidth="1.6" />
          <circle cx="81" cy="19" r="7" fill={color} fillOpacity="0.35" stroke={color} strokeWidth="1.6" />
          <circle cx="81" cy="19" r="3.4" fill="#fff" />
        </g>
      )}
    </svg>
  );
}

export function GachaModal({
  profile,
  initialTab = 'drops',
  onUpdateProfile,
  onEquipWeapon,
  onEquipSkin,
  onClose,
}: GachaModalProps) {
  const [tab, setTab] = useState<'drops' | 'arsenal'>(initialTab);
  const [selectedWeapon, setSelectedWeapon] = useState<WeaponId>(profile.equippedWeapon);
  const [spinning, setSpinning] = useState(false);
  const [revealed, setRevealed] = useState<GachaReward[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handlePull = (count: 1 | 5 | 10) => {
    const res = performGachaPulls(profile, count);
    if (!res) {
      setNotice('Not enough Aether Credits. Defeat aliens in Solo AR to earn more!');
      return;
    }
    setNotice(null);
    setRevealed(null);
    setSpinning(true);
    soundEngine.playGachaSpin();

    window.setTimeout(() => {
      onUpdateProfile(res.nextProfile);
      setRevealed(res.rewards);
      setSpinning(false);
      // Play highest rarity chord
      let top = res.rewards[0]?.rarity || 'common';
      for (const r of res.rewards) {
        if (RARITY_META[r.rarity].order > RARITY_META[top].order) top = r.rarity;
      }
      soundEngine.playGachaReveal(top);
    }, 520);
  };

  const handleUpgrade = (weaponId: WeaponId) => {
    const next = upgradeWeaponLevel(profile, weaponId);
    if (!next) {
      setNotice('Need more Aether Shards to upgrade this weapon.');
      return;
    }
    setNotice(`Upgraded ${WEAPON_CATALOG[weaponId].shortName} to LV.${next.weaponLevels[weaponId]}!`);
    soundEngine.playGachaReveal('epic');
    onUpdateProfile(next);
  };

  const handleEquip = (weaponId: WeaponId) => {
    if (!profile.unlockedWeapons.includes(weaponId)) return;
    const next: GachaProfile = { ...profile, equippedWeapon: weaponId };
    onUpdateProfile(next);
    onEquipWeapon?.(weaponId);
    soundEngine.playWeaponSwitch();
  };

  const handleSkinEquip = (weaponId: WeaponId, skinId: SkinId) => {
    if (!profile.unlockedSkins.includes(skinId)) return;
    const next: GachaProfile = {
      ...profile,
      equippedSkins: { ...profile.equippedSkins, [weaponId]: skinId },
    };
    onUpdateProfile(next);
    onEquipSkin?.(weaponId, skinId);
    soundEngine.playWeaponSwitch();
  };

  const selSpec = WEAPON_CATALOG[selectedWeapon];
  const selUnlocked = profile.unlockedWeapons.includes(selectedWeapon);
  const selLevel = profile.weaponLevels[selectedWeapon] || 1;
  const selSkin = profile.equippedSkins[selectedWeapon] || 'obsidian';
  const effDmg = computeEffectiveDamage(selectedWeapon, selLevel, selSkin);
  const upCost = getUpgradeCost(selLevel);

  return (
    <div className="modal-backdrop ar-ui-interactive" onClick={onClose}>
      <div
        className="glass-panel chamfer-card gacha-shell"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Ordered Strip */}
        <header className="gacha-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PackageOpen size={20} color="#ffb800" />
            <div>
              <div className="font-display" style={{ fontSize: '0.96rem', fontWeight: 900, letterSpacing: '0.1em' }}>
                AETHER ARMORY & SUPPLY DROPS
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                Pull Weapons & PBR Finishes • Duplicate Drops Convert to Upgrade Shards
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div className="resource-chip">
              <Coins size={13} color="#ffb800" />
              <span className="font-display">{profile.credits}</span>
              <span className="resource-label">CR</span>
            </div>
            <div className="resource-chip">
              <Gem size={13} color="#19ff8c" />
              <span className="font-display">{profile.shards}</span>
              <span className="resource-label">SHARDS</span>
            </div>
            <button
              type="button"
              className="btn-tactical btn-ghost"
              style={{ padding: '7px 10px' }}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Exact Tab Row */}
        <div className="gacha-tabs">
          <button
            type="button"
            className={`gacha-tab ${tab === 'drops' ? 'active' : ''}`}
            onClick={() => setTab('drops')}
          >
            <Sparkles size={14} /> SUPPLY DROPS (GACHA)
          </button>
          <button
            type="button"
            className={`gacha-tab ${tab === 'arsenal' ? 'active' : ''}`}
            onClick={() => setTab('arsenal')}
          >
            <TrendingUp size={14} /> ARSENAL & SKINS ({profile.unlockedWeapons.length}/{WEAPON_ORDER.length})
          </button>
        </div>

        {notice && (
          <div style={{ padding: '7px 14px', background: 'rgba(255,184,0,0.12)', border: '1px solid rgba(255,184,0,0.4)', fontSize: '0.78rem', color: '#ffe399' }}>
            {notice}
          </div>
        )}

        {tab === 'drops' ? (
          <div className="scroll-y" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, paddingRight: 4 }}>
            {/* Banner Showcase */}
            <div className="gacha-banner">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="font-display" style={{ fontSize: '0.68rem', color: '#ff2e63', letterSpacing: '0.14em' }}>
                  FEATURED MYTHIC // QUANTUM VAULT
                </div>
                <div className="font-display" style={{ fontSize: '1.25rem', fontWeight: 900 }}>
                  SOLAR NOVA CANNON & OMEGA LANCE
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 2, fontSize: '0.72rem' }}>
                  {(['mythic', 'legendary', 'epic', 'rare', 'common'] as const).map((r) => (
                    <span key={r} style={{ color: RARITY_META[r].hex, fontWeight: 700 }}>
                      {RARITY_META[r].label}{' '}
                      {r === 'mythic' ? '3.5%' : r === 'legendary' ? '10.5%' : r === 'epic' ? '22%' : r === 'rare' ? '36%' : '28%'}
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 14, marginTop: 4, fontSize: '0.74rem', color: '#b7cde4' }}>
                  <span>
                    EPIC PITY: <strong className="font-display" style={{ color: '#19ff8c' }}>{profile.pullsSinceEpic}/{PITY_EPIC}</strong>
                  </span>
                  <span>
                    LEGENDARY+ PITY: <strong className="font-display" style={{ color: '#ffb800' }}>{profile.pullsSinceLegendary}/{PITY_LEGENDARY}</strong>
                  </span>
                </div>
              </div>

              <div className={`gacha-core ${spinning ? 'spinning' : ''}`}>
                <WeaponSilhouetteSvg weaponId="solar_nova" color="#ff2e63" width={126} height={44} />
              </div>
            </div>

            {/* Pull Action Buttons (exact fixed order) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <button
                type="button"
                className="btn-tactical"
                disabled={spinning || profile.credits < GACHA_COST_1X}
                onClick={() => handlePull(1)}
                style={{ flexDirection: 'column', gap: 2, padding: '12px 10px' }}
              >
                <span>1x DROP</span>
                <span style={{ fontSize: '0.7rem', color: '#ffb800' }}>{GACHA_COST_1X} CR</span>
              </button>
              <button
                type="button"
                className="btn-tactical"
                disabled={spinning || profile.credits < GACHA_COST_5X}
                onClick={() => handlePull(5)}
                style={{ flexDirection: 'column', gap: 2, padding: '12px 10px', borderColor: 'rgba(25,255,140,0.55)' }}
              >
                <span>5x DROP</span>
                <span style={{ fontSize: '0.7rem', color: '#19ff8c' }}>{GACHA_COST_5X} CR (-10%)</span>
              </button>
              <button
                type="button"
                className="btn-tactical btn-crimson"
                disabled={spinning || profile.credits < GACHA_COST_10X}
                onClick={() => handlePull(10)}
                style={{ flexDirection: 'column', gap: 2, padding: '12px 10px' }}
              >
                <span>10x VAULT</span>
                <span style={{ fontSize: '0.7rem', color: '#ffe399' }}>{GACHA_COST_10X} CR (-15%)</span>
              </button>
            </div>

            {/* Reveal Stage */}
            {spinning && (
              <div className="gacha-reveal-box">
                <div className="gacha-spinner-ring" />
                <div className="font-display" style={{ fontSize: '0.84rem', letterSpacing: '0.16em', color: '#00f0ff' }}>
                  DECRYPTING SUPPLY DROP...
                </div>
              </div>
            )}

            {revealed && !spinning && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="font-display" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', letterSpacing: '0.1em' }}>
                  DROP RESULTS ({revealed.length})
                </div>
                <div className="gacha-results-grid">
                  {revealed.map((item, idx) => {
                    const meta = RARITY_META[item.rarity];
                    return (
                      <div
                        key={item.uid}
                        className="gacha-reward-card"
                        style={{
                          borderColor: meta.hex,
                          background: `linear-gradient(160deg, ${meta.bg}, rgba(7,12,22,0.92))`,
                          boxShadow: `0 0 18px ${meta.glow}`,
                          animationDelay: `${idx * 45}ms`,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="font-display" style={{ fontSize: '0.58rem', fontWeight: 800, color: meta.hex }}>
                            {meta.label}
                          </span>
                          {item.isNew ? (
                            <span style={{ fontSize: '0.56rem', fontWeight: 800, padding: '1px 5px', background: '#19ff8c', color: '#04140d' }}>
                              NEW
                            </span>
                          ) : item.shardsGained > 0 ? (
                            <span style={{ fontSize: '0.58rem', color: '#9cf6ff' }}>
                              +{item.shardsGained} SHD
                            </span>
                          ) : null}
                        </div>

                        <div style={{ display: 'grid', placeItems: 'center', minHeight: 38 }}>
                          {item.kind === 'weapon' ? (
                            <WeaponSilhouetteSvg weaponId={item.itemId as WeaponId} color={meta.hex} width={96} height={32} />
                          ) : item.kind === 'skin' ? (
                            <div
                              style={{
                                width: 42,
                                height: 22,
                                borderRadius: 4,
                                background: `linear-gradient(135deg, ${SKIN_CATALOG[item.itemId as SkinId]?.bodyHex || '#222'}, ${SKIN_CATALOG[item.itemId as SkinId]?.accentHex || meta.hex})`,
                                border: `1.5px solid ${meta.hex}`,
                              }}
                            />
                          ) : (
                            <Coins size={24} color="#ffb800" />
                          )}
                        </div>

                        <div className="font-display" style={{ fontSize: '0.62rem', fontWeight: 700, textAlign: 'center', lineHeight: 1.2 }}>
                          {item.name}
                        </div>

                        {item.kind === 'weapon' && (
                          <button
                            type="button"
                            className="btn-tactical"
                            style={{ padding: '4px 6px', fontSize: '0.58rem', width: '100%' }}
                            onClick={() => handleEquip(item.itemId as WeaponId)}
                          >
                            {profile.equippedWeapon === item.itemId ? 'EQUIPPED' : 'EQUIP'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="arsenal-grid scroll-y" style={{ flex: 1, paddingRight: 4 }}>
            {/* Left ordered weapon list (Slot 1..5) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {WEAPON_ORDER.map((wid) => {
                const spec = WEAPON_CATALOG[wid];
                const meta = RARITY_META[spec.baseRarity];
                const unlocked = profile.unlockedWeapons.includes(wid);
                const equipped = profile.equippedWeapon === wid;
                const active = selectedWeapon === wid;
                const lv = profile.weaponLevels[wid] || 1;
                return (
                  <button
                    key={wid}
                    type="button"
                    onClick={() => setSelectedWeapon(wid)}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '24px 1fr auto',
                      gap: 10,
                      alignItems: 'center',
                      padding: '10px 12px',
                      textAlign: 'left',
                      background: active ? 'rgba(0, 240, 255, 0.12)' : 'rgba(7, 13, 24, 0.85)',
                      border: `1px solid ${active ? meta.hex : 'rgba(255,255,255,0.12)'}`,
                      color: '#eef6ff',
                      cursor: 'pointer',
                      opacity: unlocked ? 1 : 0.65,
                    }}
                  >
                    <span className="font-display" style={{ fontSize: '0.72rem', color: meta.hex }}>
                      [{spec.slot}]
                    </span>
                    <div>
                      <div className="font-display" style={{ fontSize: '0.74rem', fontWeight: 700 }}>
                        {spec.name}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: meta.hex }}>
                        {meta.label} {unlocked ? `• LV.${lv}` : '• LOCKED (GACHA)'}
                      </div>
                    </div>
                    {equipped ? (
                      <Check size={16} color="#19ff8c" />
                    ) : !unlocked ? (
                      <Lock size={14} color="#8b9bb4" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Right Inspector: Stats, Upgrade, Skin Finishes */}
            <div className="arsenal-inspector">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <div className="font-display" style={{ fontSize: '0.66rem', color: RARITY_META[selSpec.baseRarity].hex }}>
                    {RARITY_META[selSpec.baseRarity].label} // SLOT {selSpec.slot}
                  </div>
                  <div className="font-display" style={{ fontSize: '1.1rem', fontWeight: 900 }}>
                    {selSpec.name}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{selSpec.role}</div>
                </div>
                <span className="font-display" style={{ fontSize: '0.78rem', color: '#19ff8c', fontWeight: 800 }}>
                  DMG {effDmg}{selSpec.pellets > 1 ? `×${selSpec.pellets}` : ''}
                </span>
              </div>

              <div style={{ display: 'grid', placeItems: 'center', padding: '14px 8px', background: 'rgba(4,8,16,0.75)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <WeaponSilhouetteSvg
                  weaponId={selectedWeapon}
                  color={SKIN_CATALOG[selSkin]?.accentHex || selSpec.tracerColor}
                  width={180}
                  height={60}
                />
              </div>

              {/* Crisp Stat Bars */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {([
                  ['DAMAGE', selSpec.statBars.dmg, '#ff4d6d'],
                  ['FIRE RATE', selSpec.statBars.rof, '#19ff8c'],
                  ['PRECISION', selSpec.statBars.range, '#00f0ff'],
                  ['IMPACT / AOE', selSpec.statBars.blast, '#ffb800'],
                ] as const).map(([label, val, col]) => (
                  <div key={label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: '#b4c9e0', marginBottom: 3 }}>
                      <span>{label}</span>
                      <span>{val}</span>
                    </div>
                    <div style={{ height: 5, background: 'rgba(255,255,255,0.1)' }}>
                      <div style={{ width: `${val}%`, height: '100%', background: col }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Skin Finish Selector */}
              <div>
                <div className="font-display" style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                  WEAPON FINISH / SKIN (BONUS DMG)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  {SKIN_ORDER.map((sid) => {
                    const skin = SKIN_CATALOG[sid];
                    const skinUnlocked = profile.unlockedSkins.includes(sid);
                    const skinActive = selSkin === sid;
                    return (
                      <button
                        key={sid}
                        type="button"
                        disabled={!skinUnlocked || !selUnlocked}
                        onClick={() => handleSkinEquip(selectedWeapon, sid)}
                        style={{
                          padding: '6px 7px',
                          textAlign: 'left',
                          background: skinActive ? 'rgba(255,255,255,0.1)' : 'rgba(6,10,18,0.8)',
                          border: `1px solid ${skinActive ? skin.accentHex : 'rgba(255,255,255,0.12)'}`,
                          color: '#edf4ff',
                          cursor: skinUnlocked && selUnlocked ? 'pointer' : 'not-allowed',
                          opacity: skinUnlocked ? 1 : 0.45,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
                          <span style={{ width: 9, height: 9, borderRadius: '50%', background: skin.accentHex, display: 'inline-block' }} />
                          <span className="font-display" style={{ fontSize: '0.54rem', fontWeight: 700 }}>
                            +{skin.bonusDmgPct}%
                          </span>
                        </div>
                        <div style={{ fontSize: '0.62rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {skin.name.split(' ')[0]}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Equip & Upgrade Buttons */}
              <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                <button
                  type="button"
                  className="btn-tactical"
                  style={{ flex: 1 }}
                  disabled={!selUnlocked || profile.equippedWeapon === selectedWeapon}
                  onClick={() => handleEquip(selectedWeapon)}
                >
                  {!selUnlocked
                    ? 'PULL FROM DROPS'
                    : profile.equippedWeapon === selectedWeapon
                      ? 'EQUIPPED'
                      : 'EQUIP WEAPON'}
                </button>
                <button
                  type="button"
                  className="btn-tactical btn-crimson"
                  style={{ flex: 1 }}
                  disabled={!selUnlocked || selLevel >= 5 || profile.shards < upCost}
                  onClick={() => handleUpgrade(selectedWeapon)}
                >
                  {selLevel >= 5 ? 'MAX LV.5' : `UPGRADE LV.${selLevel + 1} (${upCost} SHD)`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
