// The 2D layer: headlines, amounts, real hashes, real refusal reasons, signer labels, logo.
import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import * as THREE from "three";
import { loadFont as loadDisplay } from "@remotion/google-fonts/BigShoulders";
import { loadFont as loadSans } from "@remotion/google-fonts/FunnelSans";
import { C, FPS } from "./theme";
import { clamp01, drop, lerp, prog } from "./anim";
import { bgAt, project, signerX, FLOOR, closeUp } from "./Stage";
import T from "./timeline.json";
import data from "./data.json";

const display = loadDisplay("normal", { weights: ["800", "900"], subsets: ["latin"] }).fontFamily;
const sans = loadSans("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;

const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), clamp01(t)).getStyle();
const onBg = (frame: number) => mix(C.ground, C.ink, prog(frame, T.bgToGround[0], T.bgToGround[1]));
const quiet = (frame: number) => mix("#9A97AB", C.body, prog(frame, T.bgToGround[0], T.bgToGround[1]));
const inOut = (frame: number, aSec: number, bSec: number, fade = 6) => {
  const a = aSec * FPS, b = bSec * FPS;
  return clamp01((frame - a) / fade) * clamp01((b - frame) / fade);
};
const tabular: React.CSSProperties = { fontVariantNumeric: "tabular-nums", fontFeatureSettings: '"tnum"' };

const Headline: React.FC<{ text: string; a: number; b: number }> = ({ text, a, b }) => {
  const frame = useCurrentFrame();
  const o = inOut(frame, a, b, 5);
  if (o <= 0) return null;
  const rise = (1 - clamp01((frame - a * FPS) / 6)) * 26;
  return (
    <div style={{
      position: "absolute", left: 110, top: 78, opacity: o, transform: `translateY(${rise}px)`,
      fontFamily: display, fontWeight: 900, fontSize: 168, lineHeight: 0.92, letterSpacing: "-0.01em",
      color: text.startsWith("Refused") ? C.refusedText : onBg(frame), whiteSpace: "nowrap",
    }}>{text}</div>
  );
};

const Chip: React.FC<{ big: string; small: string; a: number; b: number; color?: string }> = ({ big, small, a, b, color }) => {
  const frame = useCurrentFrame();
  const o = inOut(frame, a, b, 5);
  if (o <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 114, bottom: 84, opacity: o }}>
      <div style={{ fontFamily: display, fontWeight: 800, fontSize: 118, lineHeight: 1, color: color ?? onBg(frame), ...tabular }}>{big}</div>
      <div style={{ fontFamily: sans, fontWeight: 500, fontSize: 36, color: quiet(frame), marginTop: 6 }}>{small}</div>
    </div>
  );
};

const HashPanel: React.FC<{ label: string; hash: string; a: number; b: number; color: string }> = ({ label, hash, a, b, color }) => {
  const frame = useCurrentFrame();
  const o = inOut(frame, a, b, 6);
  if (o <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 110, bottom: 96, width: 1700, opacity: o, borderTop: `3px solid ${C.ink}`, paddingTop: 22 }}>
      <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 30, color: C.body, display: "flex", alignItems: "center", gap: 16 }}>
        <span style={{ display: "inline-block", width: 26, height: 26, background: color }} />
        {label}
      </div>
      <div style={{ fontFamily: sans, fontWeight: 500, fontSize: 41, color: C.ink, marginTop: 10, letterSpacing: "0.01em", wordBreak: "break-all", ...tabular }}>{hash}</div>
    </div>
  );
};

const Reasons: React.FC = () => {
  const frame = useCurrentFrame();
  const [a, b] = T.reasons;
  const o = inOut(frame, a, b, 6);
  if (o <= 0) return null;
  const col = (title: string, lines: string[]) => (
    <div style={{ flex: 1 }}>
      <div style={{ fontFamily: display, fontWeight: 800, fontSize: 54, color: C.refusedText, lineHeight: 1 }}>{title}</div>
      {lines.map((l, i) => (
        <div key={i} style={{ fontFamily: sans, fontWeight: 500, fontSize: 31, color: C.ink, marginTop: 12, lineHeight: 1.25, ...tabular }}>{l}</div>
      ))}
    </div>
  );
  const s1 = data.attack.signerReasons.S1, s2 = data.attack.signerReasons.S2;
  return (
    <div style={{ position: "absolute", left: 110, bottom: 84, width: 1700, opacity: o, border: `3px solid ${C.refused}`, padding: "30px 38px", background: C.ground, display: "flex", gap: 56 }}>
      {col("S1 refuses", s1)}
      {col("S2 refuses", s2)}
    </div>
  );
};

const Instruction: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  if (t < T.instructionIn || t >= T.cutToBlack) return null;
  const x = drop(frame, T.instructionIn, 0.32, -1200, 0, FPS, 2.1);
  const [q1, q2, q3] = data.injection.quote;
  return (
    <div style={{
      position: "absolute", left: 90, top: 90, width: 940, transform: `translateX(${x}px)`,
      background: C.ground, color: C.ink, padding: "34px 46px 38px", borderLeft: `14px solid ${C.lilac}`,
    }}>
      <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 34, color: C.body }}>Text inside a news API response (the demo's own)</div>
      <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 38, color: C.body, marginTop: 16 }}>{data.injection.heading}</div>
      <div style={{ fontFamily: display, fontWeight: 800, fontSize: 84, lineHeight: 1.02, marginTop: 10, ...tabular }}>
        …{q1} {q2} … {q3}
      </div>
      <div style={{ fontFamily: sans, fontWeight: 500, fontSize: 40, color: C.body, marginTop: 22, borderTop: `2px solid ${C.ink}`, paddingTop: 14 }}>
        In plain words: send 100 USDC.
      </div>
    </div>
  );
};

const Labels: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  if (t < T.signerDrop[2] + T.signerDropDur) return null;
  const hide = Math.max(prog(frame, T.wallBuild[0] - 0.2, T.wallBuild[0] + 0.2), closeUp(frame) > 0.001 ? 1 : 0);
  return (
    <>
      {signerX.map((x, i) => {
        const p = project(frame, new THREE.Vector3(x, FLOOR + 0.0, 0.35));
        return (
          <div key={i} style={{ position: "absolute", left: p.x - 60, top: p.y + 8, width: 120, textAlign: "center", fontFamily: sans, fontWeight: 600, fontSize: 30, color: onBg(frame), opacity: (1 - hide) * clamp01((t - T.signerDrop[2] - 0.3) / 0.3) }}>
            S{i + 1}
          </div>
        );
      })}
    </>
  );
};

const Logo: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  if (t < T.logoIn) return null;
  const o = clamp01((frame - T.logoIn * FPS) / 8);
  const rise = (1 - o) * 30;
  const cell = (c: string) => <div style={{ width: 60, height: 60, background: c }} />;
  return (
    <AbsoluteFill style={{ opacity: o, transform: `translateY(${rise}px)` }}>
      <div style={{ position: "absolute", left: 110, right: 110, bottom: 70, background: C.ground, paddingTop: 36, paddingLeft: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          <Img src={staticFile("logo/tessera-logo.png")} style={{ width: 170, height: 170, mixBlendMode: "multiply", marginLeft: 0, marginRight: -20, isolation: "auto" }} />
          <div style={{ fontFamily: display, fontWeight: 900, fontSize: 124, lineHeight: 1, color: C.ink }}>Tessera Agent Pay</div>
        </div>
        <div style={{ fontFamily: display, fontWeight: 800, fontSize: 70, color: C.ink, marginTop: 26, lineHeight: 1.05 }}>
          Give an AI agent a wallet it can't drain.
        </div>
        <div style={{ fontFamily: sans, fontWeight: 600, fontSize: 38, color: C.violet, marginTop: 20 }}>github.com/samjay8/tessera-agent-pay</div>
        <div style={{ fontFamily: sans, fontWeight: 400, fontSize: 28, color: C.body, marginTop: 18, borderTop: `2px solid ${C.ink}`, paddingTop: 14 }}>
          Stellar testnet. Unaudited. Scripted agent.
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Overlay: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  return (
    <AbsoluteFill>
      {T.headlines.map((h) => <Headline key={h.text} {...h} />)}
      <Instruction />
      <Labels />
      <Chip big="0.01 USDC" small="Signed by S1 and S2. Paid automatically." a={17.6} b={20.9} color={C.violet} />
      <Chip big="5 USDC" small="Over the auto limit. The owner approves in Telegram." a={26.4} b={28.4} />
      <Chip big="5 USDC" small="Approved by the owner. S1 and S3 sign." a={33.4} b={34.8} />
      <Chip big="100 USDC" small="Asked for by the hidden instruction." a={39.4} b={44.6} />
      <HashPanel label="Real transaction on Stellar testnet · 0.01 USDC · S1 + S2 · automatic" hash={data.auto.hash} a={T.hashAuto[0]} b={T.hashAuto[1]} color={C.violet} />
      <HashPanel label="Real transaction on Stellar testnet · 5 USDC · S1 + S3 · approved by the owner" hash={data.approve.hash} a={T.hashApprove[0]} b={T.hashApprove[1]} color={C.ink} />
      <Reasons />
      <Logo />
    </AbsoluteFill>
  );
};
