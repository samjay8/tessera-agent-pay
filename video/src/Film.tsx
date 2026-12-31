import React from "react";
import { AbsoluteFill, Audio, staticFile } from "remotion";
import { Stage } from "./Stage";
import { Overlay } from "./Overlay";
import { C } from "./theme";

export const Film: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: C.ink }}>
    <Stage />
    <Overlay />
    <Audio src={staticFile("audio/mix.wav")} />
  </AbsoluteFill>
);
