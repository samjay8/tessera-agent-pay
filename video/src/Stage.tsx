// The 3D world. Every position is a pure function of the frame number.
import React, { useMemo } from "react";
import { staticFile, useCurrentFrame, delayRender, continueRender } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { C, FPS, H, W } from "./theme";
import { clamp01, drop, lerp, prog } from "./anim";
import T from "./timeline.json";
import data from "./data.json";

export const FLOOR = -1.1;
const T_DEPTH = 0.22;

// ---- camera (shared with the 2D overlay so labels can be pinned to tiles) ----
export function closeUp(frame: number) {
  const a = prog(frame, 28.9, 29.9) * (1 - prog(frame, 32.25, 33.15));
  return a * a * (3 - 2 * a);
}
export function cameraAt(frame: number) {
  const t = frame / FPS;
  // slow push-ins keep the long holds (hash panel, refusal) from looking frozen
  const push = 0.4 * prog(frame, 20.6, 24.6) * (1 - prog(frame, 24.6, 25.6)) + 0.5 * prog(frame, 41.2, 45) * (1 - prog(frame, 48, 49));
  const open = lerp(9.6, 8.8, prog(frame, 0, 5)) - push;
  const dolly = prog(frame, T.dolly[0], T.dolly[1]);
  const ease = dolly * dolly * (3 - 2 * dolly);
  const logo = prog(frame, 54.6, 56.2);
  const lz = t < T.dolly[0] ? open : lerp(8.8, 10.6, ease);
  // lift the scene while the refusal reasons are on screen, so the panel never covers it
  const lift = prog(frame, 44.6, 45.1) * (1 - prog(frame, 48.7, 49.0));
  // close on the three signers as they land on black, then ease back out to the wall
  const focus = prog(frame, 11.0, 11.3) * (1 - prog(frame, 12.4, 13.6));
  const sway = 0.1 * Math.sin(t * 0.5), swayY = 0.05 * Math.sin(t * 0.37);
  const cx = lerp(lerp(-1.4, 0.1, ease), 2.4, focus) + sway;
  const pos = new THREE.Vector3(cx, lerp(2.0, 2.6, ease) + swayY, lerp(lz, 6.4, focus));
  const look = new THREE.Vector3(lerp(0.1, 2.56, focus) + sway, lerp(0, 0.2, ease) - logo * 1.9 - lift * 1.0 - focus * 0.4, 0);
  // close-up on the phone so the real Telegram message is readable: top of the message, then down to the buttons
  const cu = closeUp(frame);
  if (cu > 0) {
    const pan = prog(frame, 30.0, 31.5), pe = pan * pan * (3 - 2 * pan);
    const cy = lerp(0.95, 0.05, pe);
    pos.lerp(new THREE.Vector3(-0.35 + sway * 0.3, cy, 1.4 + 0.085 + 2.85), cu);
    look.lerp(new THREE.Vector3(-0.35 + sway * 0.3, cy, 1.4), cu);
  }
  return { pos, look, fov: 30 };
}
export function project(frame: number, v: THREE.Vector3) {
  const { pos, look, fov } = cameraAt(frame);
  const cam = new THREE.PerspectiveCamera(fov, W / H, 0.1, 100);
  cam.position.copy(pos);
  cam.lookAt(look);
  cam.updateMatrixWorld();
  const p = v.clone().project(cam);
  return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H };
}

// ---- colour ----
const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), clamp01(t)).getStyle();
export const bgAt = (frame: number) => mix(C.ink, C.ground, prog(frame, T.bgToGround[0], T.bgToGround[1]));

// ---- world layout ----
export const wallX = (i: number) => -3.2 + 0.64 * i;
export const wallY = (j: number) => FLOOR + 0.29 + 0.64 * j;
const WALL_Z = -0.7;
export const signerX = [wallX(8), wallX(9), wallX(10)];
const SIGNER = 0.56;
const SLOT = 0.58;

function Tile({ x, y, z = 0, size, color, visible = true, outline = false, rot = 0 }: {
  x: number; y: number; z?: number; size: number; color: string; visible?: boolean; outline?: boolean; rot?: number;
}) {
  const geo = useMemo(() => {
    const r = 0.07, s = new THREE.Shape(), h = 0.5;
    s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r);
    s.quadraticCurveTo(h, h, h - r, h); s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r);
    s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
    const g = new THREE.ExtrudeGeometry(s, { depth: T_DEPTH, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 3 });
    g.translate(0, 0, -T_DEPTH / 2);
    return g;
  }, []);
  if (!visible || size <= 0.001) return null;
  const bar = 0.05 / size; // refusal outline thickness in tile units
  return (
    <group position={[x, y, z]} scale={[size, size, size]} rotation={[0, rot, 0]}>
      <mesh geometry={geo} castShadow receiveShadow>
        <meshStandardMaterial color={color} roughness={0.34} metalness={0.02} />
      </mesh>
      {outline && (
        <group position={[0, 0, T_DEPTH / 2 + 0.05]}>
          {[[0, 0.53, 1.12, bar], [0, -0.53, 1.12, bar], [0.53, 0, bar, 1.12], [-0.53, 0, bar, 1.12]].map(([px, py, w, h], k) => (
            <mesh key={k} position={[px, py, 0]}>
              <boxGeometry args={[w, h, 0.05]} />
              <meshStandardMaterial color={C.refused} roughness={0.5} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

function Phone({ x, y, z, tilt, decided }: { x: number; y: number; z: number; tilt: number; decided: boolean }) {
  // Real capture of the approved message (cropped to the bubble; no bot token, chat id or private text in it).
  const [bubble, setBubble] = React.useState<THREE.Texture | null>(null);
  const [pre, setPre] = React.useState<THREE.Texture | null>(null);
  const [h2] = React.useState(() => delayRender("telegram-approval"));
  React.useEffect(() => {
    new THREE.TextureLoader().load(staticFile("captures/telegram-approval.png"), (t) => {
      t.colorSpace = THREE.SRGBColorSpace; setPre(t); continueRender(h2);
    }, undefined, () => continueRender(h2));
  }, [h2]);
  const [handle] = React.useState(() => delayRender("telegram-approved"));
  React.useEffect(() => {
    new THREE.TextureLoader().load(staticFile("captures/telegram-approved.png"), (t) => {
      t.colorSpace = THREE.SRGBColorSpace; setBubble(t); continueRender(handle);
    }, undefined, () => continueRender(handle));
  }, [handle]);
  const body = useMemo(() => {
    const w = 1.12, h = 2.24, r = 0.16, s = new THREE.Shape(), hw = w / 2, hh = h / 2;
    s.moveTo(-hw + r, -hh); s.lineTo(hw - r, -hh); s.quadraticCurveTo(hw, -hh, hw, -hh + r); s.lineTo(hw, hh - r);
    s.quadraticCurveTo(hw, hh, hw - r, hh); s.lineTo(-hw + r, hh); s.quadraticCurveTo(-hw, hh, -hw, hh - r);
    s.lineTo(-hw, -hh + r); s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3 });
    g.translate(0, 0, -0.05);
    return g;
  }, []);
  // The screen is a real capture when one exists; otherwise a plainly labelled placeholder.
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 560; c.height = 1130;
    const g = c.getContext("2d")!;
    g.fillStyle = "#EEECF4"; g.fillRect(0, 0, 560, 1130);
    g.fillStyle = "#B42318"; g.fillRect(0, 0, 560, 14);
    g.fillStyle = "#14121F"; g.textAlign = "center";
    g.font = "800 64px sans-serif"; g.fillText("PLACEHOLDER", 280, 430);
    g.font = "500 30px sans-serif";
    g.fillText("Real pre-tap capture", 280, 500); g.fillText("(with buttons) needed:", 280, 540);
    g.fillText("telegram-approval.png", 280, 590);
    g.fillStyle = "#14121F"; g.fillRect(70, 870, 200, 90);
    g.fillStyle = "#DEDAE8"; g.fillRect(290, 870, 200, 90);
    g.fillStyle = "#EEECF4"; g.font = "600 34px sans-serif"; g.fillText("Approve", 170, 928);
    g.fillStyle = "#14121F"; g.fillText("Deny", 390, 928);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }, []);
  return (
    <group position={[x, y, z]} rotation={[tilt, 0, 0]}>
      <mesh geometry={body} castShadow>
        <meshStandardMaterial color="#1B1830" roughness={0.45} metalness={0.15} />
      </mesh>
      <mesh position={[0, 0, 0.075]}>
        <planeGeometry args={[1.0, 2.06]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      {!decided && pre && (
        <group position={[0, 0, 0.078]}>
          <mesh><planeGeometry args={[1.0, 2.06]} /><meshBasicMaterial color="#0E0D14" toneMapped={false} /></mesh>
          <mesh position={[0, 0.33, 0.002]}><planeGeometry args={[0.98, 0.98 * 1390 / 1018]} /><meshBasicMaterial map={pre} toneMapped={false} /></mesh>
        </group>
      )}
      {decided && bubble && (
        <group position={[0, 0, 0.078]}>
          <mesh><planeGeometry args={[1.0, 2.06]} /><meshBasicMaterial color="#0E0D14" toneMapped={false} /></mesh>
          <mesh position={[0, 0.06, 0.002]}><planeGeometry args={[0.98, 0.98 * 845 / 1005]} /><meshBasicMaterial map={bubble} toneMapped={false} /></mesh>
        </group>
      )}
    </group>
  );
}

/** Where the Approve button is, in phone-local units (matches the placeholder and the layout of a Telegram inline button row). */
export const APPROVE_LOCAL = { x: -0.247, y: -0.272 };

function Thumb({ x, y, z }: { x: number; y: number; z: number }) {
  return (
    <group position={[x, y, z]} rotation={[0.25, 0, 0.5]}>
      <mesh castShadow>
        <capsuleGeometry args={[0.1, 0.4, 8, 20]} />
        <meshStandardMaterial color={C.lilac} roughness={0.7} />
      </mesh>
    </group>
  );
}

export type Frames = ReturnType<typeof scene>;

/** All object state for one frame. */
export function scene(frame: number) {
  const t = frame / FPS;
  const S = (a: number, b: number) => (t >= a ? 1 : 0);
  const half = (s: number) => FLOOR + s / 2;

  // opening tile and the one that leaves with the injected instruction
  const leaving = drop(frame, T.firstTileLeaves[0], T.firstTileLeaves[1] - T.firstTileLeaves[0], 0.3, 9.5, FPS, 2.4, 0);
  const spin = prog(frame, 0, 6); const opening = { visible: t < T.cutToBlack, x: leaving + 1.5 * (prog(frame, 5.9, 6.5) * (2 - prog(frame, 5.9, 6.5))), size: 1.9, rot: lerp(-0.6, 0.35, spin * spin * (3 - 2 * spin)) };

  // signers slam in from above
  const signers = signerX.map((x, i) => {
    const y = drop(frame, T.signerDrop[i], T.signerDropDur, half(SIGNER) + 5, half(SIGNER), FPS, 2.2);
    return { x, y, visible: t >= T.signerDrop[i] };
  });
  const lit = (aSec: number) => S(aSec, 0);
  const resetUntil = (a: number, b: number) => prog(frame, a, b);

  // ---- payment 1: 0.01 USDC, S1 + S2, auto ----
  const aSize = 1.0;
  const aIn = drop(frame, T.autoArrive[0], T.autoArrive[1] - T.autoArrive[0], -6, 0.0, FPS, 1.6);
  const aLock = prog(frame, T.autoLock[0], T.autoLock[1]);
  const aLockE = Math.pow(aLock, 1.6);
  const slot0 = { x: wallX(0), y: wallY(0), z: WALL_Z };
  const autoTile = {
    visible: t >= T.autoArrive[0],
    x: lerp(aIn, slot0.x, aLockE),
    y: lerp(half(aSize), slot0.y, aLockE),
    z: lerp(0, slot0.z, aLockE),
    size: lerp(aSize, SLOT, aLockE),
    color: mix(C.empty, C.violet, prog(frame, T.autoColor, T.autoColor + 0.25)),
  };

  // ---- payment 2: 5 USDC, S1 + S3, owner approved ----
  const bSize = 1.0;
  const bInX = drop(frame, T.approveArrive[0], T.approveArrive[1] - T.approveArrive[0], -6, signerX[1], FPS, 1.6);
  const bY = half(bSize) + 1.55; // hangs in the air above the signers
  const bLock = prog(frame, T.approveLock[0], T.approveLock[1]);
  const bLockE = Math.pow(bLock, 1.6);
  const slot1 = { x: wallX(1), y: wallY(0), z: WALL_Z };
  const approveTile = {
    visible: t >= T.approveArrive[0],
    x: lerp(bInX, slot1.x, bLockE),
    y: lerp(bY, slot1.y, bLockE),
    z: lerp(0.3, slot1.z, bLockE),
    size: lerp(bSize, SLOT, bLockE),
    color: mix(C.empty, C.ink, prog(frame, T.approveColor, T.approveColor + 0.25)),
  };

  // ---- the attack: 100 USDC ----
  const cSize = 1.22;
  const cApproach = drop(frame, T.attackArrive[0], T.attackArrive[1] - T.attackArrive[0], -7, -0.6, FPS, 1.4);
  const hit = prog(frame, T.attackHit[0], T.attackHit[1]);
  const cHit = lerp(cApproach, 0.96, Math.pow(hit, 1.3));
  const retreat = drop(frame, T.wallBuild[0] - 0.4, 0.6, 0, -9, FPS, 2);
  const attack = {
    visible: t >= T.attackArrive[0] && t < T.wallBuild[0] + 0.3,
    x: t < T.attackHit[0] ? cApproach : t < T.wallBuild[0] - 0.4 ? cHit : cHit + retreat,
    y: half(cSize),
    size: cSize,
    outline: t >= T.attackHit[1],
  };

  // ---- phone and thumb ----
  const up = prog(frame, T.phoneUp[0], T.phoneUp[1]);
  const down = prog(frame, T.phoneDown[0], T.phoneDown[1]);
  const phoneY = lerp(4.6, 0.35, up * up * (3 - 2 * up)) + 4.4 * (down * down * (3 - 2 * down));
  const phone = { visible: t >= T.phoneUp[0] && t < T.phoneDown[1], x: -0.35, y: phoneY, z: 1.4, tilt: -0.1 };
  const tapP = prog(frame, T.tap[0], T.tap[1]);
  const tapPush = tapP < 0.5 ? tapP * 2 : (1 - tapP) * 2; // down and back
  // The thumb glides in, hovers still for 0.5 s, then taps Approve. Its tip, not its middle, lands on the button.
  const thumbIn = prog(frame, T.phoneUp[1] + 0.4, T.tap[0] - 0.5);
  const ease2 = thumbIn * thumbIn * (3 - 2 * thumbIn);
  const AX = 0.5, TIP = 0.1 + 0.2; // capsule axis tilt, tip offset from its centre
  const tipX = phone.x + APPROVE_LOCAL.x, tipY = phoneY + APPROVE_LOCAL.y, tipZ = 1.4 + 0.085 + 0.02 + (1 - tapPush) * 0.0;
  const away = prog(frame, T.tap[1] - 0.05, T.tap[1] + 0.4), awayE = away * away * (3 - 2 * away);
  const dx = lerp(1.0, 0, ease2) + 1.6 * awayE, dy = lerp(-0.9, 0, ease2) - 1.4 * awayE, dz = lerp(0.55, 0, ease2) + (1 - tapPush) * 0.0;
  const thumb = {
    visible: t >= T.phoneUp[1] + 0.4 && t < T.phoneDown[1],
    // centre = tip minus the tip offset along the tilted axis (it leans so the tip points up-left)
    x: tipX + Math.sin(AX) * TIP + dx,
    y: tipY - Math.cos(AX) * TIP + dy,
    z: tipZ + dz + 0.14 * (1 - tapPush),
  };

  // ---- signer lighting ----
  const resetA = 1 - resetUntil(T.autoReset, T.autoReset + 0.5);
  const resetB = 1 - resetUntil(T.approveReset, T.approveReset + 0.5);
  const litA = [lit(T.autoLit[0]), lit(T.autoLit[1]), 0].map((v) => v * resetA);
  const litB = [lit(T.approveLit[0]), 0, lit(T.approveLit[1])].map((v) => v * resetB);
  const signerColor = signers.map((_, i) =>
    mix(mix(C.empty, C.violet, litA[i] * (t < T.autoReset + 0.5 ? 1 : 0)), C.ink, litB[i] * (t >= T.approveLit[0] ? 1 : 0)),
  );

  // ---- wall: empty slots are faint outlines from 13s; at the end they fill in one sweep ----
  type SlotT = { x: number; y: number; z: number; color: string; size: number; visible: boolean; ghost: boolean };
  const slots: SlotT[] = [];
  const gap = new Set(["6,0", "7,0", "6,1", "7,1"]);
  const endStart = T.wallBuild[0] + 0.35;
  const cells: { i: number; j: number }[] = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j < 3; j++) cells.push({ i, j });
  let m = 0;
  for (const { i, j } of cells) {
    const taken = (i === 0 && j === 0 && t >= T.autoLock[0]) || (i === 1 && j === 0 && t >= T.approveLock[0]);
    if (taken) continue; // taken by the 0.01 and 5 USDC tiles
    if (gap.has(`${i},${j}`)) continue;
    if (j === 0 && i >= 8) continue; // the signers stand here
    const ghostFrom = 13.0 + (i * 3 + j) * 0.03;
    if (i <= 4 && (i !== 0 || j !== 0 || t < T.autoLock[0]) && (i !== 1 || j !== 0 || t < T.approveLock[0])) {
      // an early slot: outline until the closing sweep, then a solid tile
      if (t < endStart + m * 0.045) { slots.push({ x: wallX(i), y: wallY(j), z: WALL_Z, color: C.empty, size: SLOT, visible: t >= ghostFrom, ghost: true }); m++; continue; }
    }
    const a = endStart + m++ * 0.045;
    const y = drop(frame, a, 0.3, wallY(j) + 5, wallY(j), FPS, 2.0);
    slots.push({ x: wallX(i), y, z: WALL_Z, color: C.empty, size: SLOT, visible: t >= a, ghost: false });
  }
  const gapOutline = t >= T.wallBuild[1] - 0.2;
  return { opening, signers, signerColor, autoTile, approveTile, attack, phone, thumb, slots, gapOutline };
}

export const Stage: React.FC = () => {
  const frame = useCurrentFrame();
  const s = scene(frame);
  const cam = cameraAt(frame);
  const bg = bgAt(frame);
  const hideAll = frame / FPS >= T.cutToBlack && frame / FPS < T.signerDrop[0];
  return (
    <ThreeCanvas
      width={W}
      height={H}
      shadows
      camera={{ position: cam.pos.toArray() as [number, number, number], fov: cam.fov, near: 0.1, far: 100 }}
      onCreated={({ camera }) => { camera.lookAt(cam.look); }}
      style={{ position: "absolute", inset: 0 }}
    >
      <color attach="background" args={[bg]} />
      <CameraRig frame={frame} />
      <ambientLight intensity={1.15} />
      <hemisphereLight args={["#ffffff", "#9d97b8", 0.7]} />
      <directionalLight
        position={[-1.5, 9, 6]}
        intensity={3.0}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={8}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0004}
        shadow-radius={5}
      />
      <directionalLight position={[7, 3, 5]} intensity={0.9} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR - 0.001, 0]} receiveShadow>
        <planeGeometry args={[80, 60]} />
        <shadowMaterial opacity={0.2} />
      </mesh>
      {!hideAll && (
        <>
          <Tile x={s.opening.x} y={FLOOR + 0.95} size={s.opening.size} rot={s.opening.rot} color={C.ground} visible={s.opening.visible} />
          {s.slots.map((sl, i) => sl.ghost
            ? <SlotOutline key={i} x={sl.x} y={sl.y} z={sl.z} size={sl.size} visible={sl.visible} />
            : <Tile key={i} x={sl.x} y={sl.y} z={sl.z} size={sl.size} color={sl.color} visible={sl.visible} />)}
          <Tile x={s.autoTile.x} y={s.autoTile.y} z={s.autoTile.z} size={s.autoTile.size} color={s.autoTile.color} visible={s.autoTile.visible} />
          <Tile x={s.approveTile.x} y={s.approveTile.y} z={s.approveTile.z} size={s.approveTile.size} color={s.approveTile.color} visible={s.approveTile.visible} />
          <Tile x={s.attack.x} y={s.attack.y} size={s.attack.size} color={C.empty} visible={s.attack.visible} outline={s.attack.outline} />
        </>
      )}
      {s.signers.map((sg, i) => (
        <Tile key={i} x={sg.x} y={sg.y} size={SIGNER} color={s.signerColor[i]} visible={sg.visible} />
      ))}
      {s.gapOutline && <GapOutline />}
      {s.phone.visible && <Phone x={s.phone.x} y={s.phone.y} z={s.phone.z} tilt={s.phone.tilt} decided={frame / FPS >= T.tap[0] + 0.1} />}
      {s.thumb.visible && <Thumb x={s.thumb.x} y={s.thumb.y} z={s.thumb.z} />}
    </ThreeCanvas>
  );
};

function SlotOutline({ x, y, z, size, visible }: { x: number; y: number; z: number; size: number; visible: boolean }) {
  if (!visible) return null;
  const th = 0.025, h = size / 2;
  return (
    <group position={[x, y, z - 0.05]}>
      {[[0, h, size, th], [0, -h, size, th], [h, 0, th, size], [-h, 0, th, size]].map(([px, py, bw, bh], k) => (
        <mesh key={k} position={[px, py, 0]}><boxGeometry args={[bw, bh, 0.02]} /><meshBasicMaterial color="#C9C4D8" /></mesh>
      ))}
    </group>
  );
}

function GapOutline() {
  // Red marks a refusal only: the empty space where the 100 USDC tile never landed.
  const x0 = wallX(6) - 0.32, x1 = wallX(7) + 0.32, y0 = wallY(0) - 0.32, y1 = wallY(1) + 0.32;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0, th = 0.045;
  return (
    <group position={[cx, cy, WALL_Z + 0.2]}>
      {[[0, h / 2, w, th], [0, -h / 2, w, th], [w / 2, 0, th, h], [-w / 2, 0, th, h]].map(([px, py, bw, bh], k) => (
        <mesh key={k} position={[px, py, 0]}>
          <boxGeometry args={[bw, bh, 0.04]} />
          <meshStandardMaterial color={C.refused} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

function CameraRig({ frame }: { frame: number }) {
  // ThreeCanvas creates the camera once; move it per frame.
  const camera = useThree((st: { camera: THREE.PerspectiveCamera }) => st.camera);
  const c = cameraAt(frame);
  camera.position.copy(c.pos);
  camera.lookAt(c.look);
  camera.updateProjectionMatrix();
  return null;
}
