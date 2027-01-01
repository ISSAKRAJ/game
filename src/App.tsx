import { useCallback, useEffect, useState } from 'react';
import type {
  HitEventPayload,
  IncomingProjectilePayload,
  KillFeedItem,
  PlayerColorKey,
  RgbColor,
  RoomSettings,
  RoomState,
  WeaponKind,
} from '../shared/protocol';
import { multiplayerClient } from './net/multiplayerClient';
import { soundEngine } from './audio/soundEngine';
import { loadGachaProfile, saveGachaProfile, type GachaProfile } from './game/arsenal';
import { HomeScreen } from './components/HomeScreen';
import { LobbyModal } from './components/LobbyModal';
import { ArGameView, type SoloMatchResult } from './components/ArGameView';
import { MatchSummary } from './components/MatchSummary';
import { GachaModal } from './components/GachaModal';

type ScreenMode = 'home' | 'solo_ar' | 'solo_summary' | 'pvp_lobby' | 'pvp_ar' | 'pvp_summary';

export default function App() {
  const [screen, setScreen] = useState<ScreenMode>('home');
  const [playerName, setPlayerName] = useState<string>(() => {
    return localStorage.getItem('aether_callsign') || `STRIKER-${Math.floor(10 + Math.random() * 89)}`;
  });
  const [playerColor, setPlayerColor] = useState<PlayerColorKey>('cyan');
  const [initialRoomCode, setInitialRoomCode] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Persistent Gacha Armory & Weapon profile
  const [gachaProfile, setGachaProfile] = useState<GachaProfile>(() => loadGachaProfile());
  const [gachaModalOpen, setGachaModalOpen] = useState(false);
  const [gachaInitialTab, setGachaInitialTab] = useState<'drops' | 'arsenal'>('drops');

  const handleUpdateGacha = useCallback((next: GachaProfile) => {
    setGachaProfile(next);
    saveGachaProfile(next);
  }, []);

  // Multiplayer room state
  const [room, setRoom] = useState<RoomState | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [latestHit, setLatestHit] = useState<HitEventPayload | null>(null);
  const [latestIncoming, setLatestIncoming] = useState<IncomingProjectilePayload | null>(null);
  const [latestShockwave, setLatestShockwave] = useState<{
    attackerId: string;
    attackerName: string;
    color: PlayerColorKey;
    seq: number;
  } | null>(null);
  const [killFeed, setKillFeed] = useState<KillFeedItem[]>([]);

  // Summary / recording
  const [soloResult, setSoloResult] = useState<SoloMatchResult | null>(null);
  const [recordedClipUrl, setRecordedClipUrl] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem('aether_callsign', playerName);
  }, [playerName]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    if (code) setInitialRoomCode(code.toUpperCase());
  }, []);

  useEffect(() => {
    multiplayerClient.setListeners({
      onWelcome: (pid, nextRoom) => {
        setMyPlayerId(pid);
        setRoom(nextRoom);
        setBusy(false);
        setErrorMsg(null);
        setScreen(
          nextRoom.phase === 'playing'
            ? 'pvp_ar'
            : nextRoom.phase === 'ended'
              ? 'pvp_summary'
              : 'pvp_lobby'
        );
      },
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        if (nextRoom.phase === 'lobby') setScreen('pvp_lobby');
        else if (nextRoom.phase === 'playing') setScreen('pvp_ar');
        else if (nextRoom.phase === 'ended') setScreen('pvp_summary');
      },
      onHitEvent: (evt) => setLatestHit(evt),
      onIncomingProjectile: (proj) => setLatestIncoming(proj),
      onKillFeed: (item) => setKillFeed((prev) => [item, ...prev].slice(0, 6)),
      onShockwave: (payload) => setLatestShockwave({ ...payload, seq: Date.now() }),
      onError: (msg) => {
        setBusy(false);
        setErrorMsg(msg);
      },
    });
  }, []);

  const handleStartSolo = () => {
    soundEngine.unlock();
    setErrorMsg(null);
    setSoloResult(null);
    setRecordedClipUrl(null);
    setGachaModalOpen(false);
    setScreen('solo_ar');
  };

  const handleCreateRoom = async () => {
    soundEngine.unlock();
    setBusy(true);
    setErrorMsg(null);
    setKillFeed([]);
    setRecordedClipUrl(null);
    try {
      await multiplayerClient.send({
        type: 'create_room',
        name: playerName,
        color: playerColor,
      });
    } catch (err) {
      setBusy(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach room server');
    }
  };

  const handleJoinRoom = async (code: string) => {
    soundEngine.unlock();
    setBusy(true);
    setErrorMsg(null);
    setKillFeed([]);
    setRecordedClipUrl(null);
    try {
      await multiplayerClient.send({
        type: 'join_room',
        code,
        name: playerName,
        color: playerColor,
      });
    } catch (err) {
      setBusy(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to join room');
    }
  };

  const handleLeaveRoom = () => {
    multiplayerClient.disconnect();
    setRoom(null);
    setMyPlayerId(null);
    setScreen('home');
  };

  const handleSendShield = useCallback((active: boolean) => {
    void multiplayerClient.send({ type: 'shield_state', active });
  }, []);

  const handleSendAttack = useCallback(
    (weapon: WeaponKind, targetId?: string, isCrit?: boolean, charge?: number) => {
      void multiplayerClient.send({ type: 'attack', weapon, targetId, isCrit, charge });
    },
    []
  );

  const handleSendIntercepted = useCallback((projectileId: string) => {
    void multiplayerClient.send({ type: 'incoming_intercepted', projectileId });
  }, []);

  if (screen === 'pvp_lobby' && room && myPlayerId) {
    return (
      <LobbyModal
        room={room}
        myPlayerId={myPlayerId}
        errorMsg={errorMsg}
        onUpdateSettings={(settings: Partial<RoomSettings>) =>
          void multiplayerClient.send({ type: 'update_settings', settings })
        }
        onUpdatePlayer={(patch: {
          color?: PlayerColorKey;
          signatureRgb?: RgbColor;
          team?: 'alpha' | 'bravo';
        }) => void multiplayerClient.send({ type: 'update_player', ...patch })}
        onToggleReady={() => void multiplayerClient.send({ type: 'toggle_ready' })}
        onAddBot={() => void multiplayerClient.send({ type: 'add_bot' })}
        onRemoveBot={(botId) => void multiplayerClient.send({ type: 'remove_bot', botId })}
        onStartMatch={() => void multiplayerClient.send({ type: 'start_match' })}
        onLeave={handleLeaveRoom}
      />
    );
  }

  if (screen === 'solo_ar' || (screen === 'pvp_ar' && room)) {
    return (
      <ArGameView
        mode={screen === 'solo_ar' ? 'solo' : 'pvp'}
        playerName={playerName}
        playerColor={playerColor}
        gachaProfile={gachaProfile}
        onUpdateGachaProfile={handleUpdateGacha}
        room={screen === 'pvp_ar' ? room : null}
        myPlayerId={myPlayerId}
        latestHitEvent={latestHit}
        latestIncoming={latestIncoming}
        latestShockwave={latestShockwave}
        killFeed={killFeed}
        onSendShield={handleSendShield}
        onSendAttack={handleSendAttack}
        onSendIntercepted={handleSendIntercepted}
        onRecordedClip={(url) => setRecordedClipUrl(url)}
        onSoloFinished={(res) => {
          setSoloResult(res);
          setScreen('solo_summary');
        }}
        onExit={() => {
          if (screen === 'pvp_ar') {
            handleLeaveRoom();
          } else {
            setScreen('home');
          }
        }}
      />
    );
  }

  if (screen === 'solo_summary' || (screen === 'pvp_summary' && room)) {
    return (
      <>
        <MatchSummary
          mode={screen === 'solo_summary' ? 'solo' : 'pvp'}
          soloResult={soloResult}
          room={screen === 'pvp_summary' ? room : null}
          myPlayerId={myPlayerId}
          recordedClipUrl={recordedClipUrl}
          onOpenGacha={() => {
            setGachaInitialTab('drops');
            setGachaModalOpen(true);
          }}
          onRematch={() => {
            if (screen === 'solo_summary') {
              handleStartSolo();
            } else {
              void multiplayerClient.send({ type: 'rematch' });
            }
          }}
          onReturnHome={() => {
            if (screen === 'pvp_summary') {
              handleLeaveRoom();
            } else {
              setScreen('home');
            }
          }}
        />
        {gachaModalOpen && (
          <GachaModal
            profile={gachaProfile}
            initialTab={gachaInitialTab}
            onUpdateProfile={handleUpdateGacha}
            onClose={() => setGachaModalOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <HomeScreen
        playerName={playerName}
        playerColor={playerColor}
        initialRoomCode={initialRoomCode}
        gachaProfile={gachaProfile}
        onOpenGacha={(tab) => {
          soundEngine.unlock();
          setGachaInitialTab(tab);
          setGachaModalOpen(true);
        }}
        onNameChange={setPlayerName}
        onColorChange={setPlayerColor}
        onStartSolo={handleStartSolo}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        errorMsg={errorMsg}
        busy={busy}
      />
      {gachaModalOpen && (
        <GachaModal
          profile={gachaProfile}
          initialTab={gachaInitialTab}
          onUpdateProfile={handleUpdateGacha}
          onClose={() => setGachaModalOpen(false)}
        />
      )}
    </>
  );
}
