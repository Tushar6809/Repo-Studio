"use client";

import { useEffect, useRef, useState } from "react";

export type BuddyMood = "idle" | "thinking" | "happy" | "error";

interface StudioBuddyProps {
  mood?: BuddyMood;
  size?: "sm" | "lg";
  trackCursor?: boolean;
  label?: string;
}

export function StudioBuddy({
  mood = "idle",
  size = "sm",
  trackCursor = true,
  label,
}: StudioBuddyProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [pupilOffset, setPupilOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!trackCursor || mood === "error" || mood === "thinking") {
      return;
    }

    const handleMove = (e: MouseEvent) => {
      const el = svgRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const maxShift = 2.2;
      const scale = Math.min(1, dist / 160);
      setPupilOffset({
        x: (dx / dist) * maxShift * scale,
        y: (dy / dist) * maxShift * scale,
      });
    };

    window.addEventListener("mousemove", handleMove, { passive: true });
    return () => window.removeEventListener("mousemove", handleMove);
  }, [mood, trackCursor]);

  const activeOffset =
    trackCursor && mood !== "error" && mood !== "thinking" ? pupilOffset : { x: 0, y: 0 };

  const dim = size === "lg" ? 64 : 26;
  const bodyFill =
    mood === "error"
      ? "#fee2e2"
      : mood === "happy"
        ? "#dcfce7"
        : mood === "thinking"
          ? "#dbeafe"
          : "#f1f5f9";
  const strokeColor =
    mood === "error"
      ? "#dc2626"
      : mood === "happy"
        ? "#16a34a"
        : mood === "thinking"
          ? "#2563eb"
          : "#0f172a";

  return (
    <span
      className={`buddy-wrap buddy-${size} buddy-mood-${mood}`}
      title={label ?? `Studio Buddy (${mood})`}
      aria-hidden="true"
    >
      <svg
        ref={svgRef}
        width={dim}
        height={dim}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="buddy-svg"
      >
        {/* Antenna / ear nub */}
        <line
          x1="24"
          y1="5"
          x2="24"
          y2="10"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="24" cy="4.5" r="2.5" fill={strokeColor} />

        {/* Rounded friendly body */}
        <rect
          x="6"
          y="10"
          width="36"
          height="32"
          rx="14"
          fill={bodyFill}
          stroke={strokeColor}
          strokeWidth="2.5"
        />

        {/* Rosy cheeks on happy/idle */}
        {(mood === "happy" || mood === "idle") && (
          <>
            <circle cx="13.5" cy="29" r="2.2" fill="#fda4af" opacity="0.65" />
            <circle cx="34.5" cy="29" r="2.2" fill="#fda4af" opacity="0.65" />
          </>
        )}

        {/* Eyes */}
        {mood === "error" ? (
          <>
            <path
              d="M15 21L19 25M19 21L15 25"
              stroke={strokeColor}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M29 21L33 25M33 21L29 25"
              stroke={strokeColor}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </>
        ) : mood === "happy" ? (
          <>
            <path
              d="M14.5 24C15.5 21.5 18.5 21.5 19.5 24"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M28.5 24C29.5 21.5 32.5 21.5 33.5 24"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </>
        ) : (
          <g className="buddy-eyes-blink">
            <circle cx="17" cy="23" r="4" fill="#ffffff" stroke={strokeColor} strokeWidth="1.8" />
            <circle cx="31" cy="23" r="4" fill="#ffffff" stroke={strokeColor} strokeWidth="1.8" />
            <circle
              cx={17 + (mood === "thinking" ? 1.2 : activeOffset.x)}
              cy={23 + (mood === "thinking" ? -1.2 : activeOffset.y)}
              r="2"
              fill={strokeColor}
            />
            <circle
              cx={31 + (mood === "thinking" ? 1.2 : activeOffset.x)}
              cy={23 + (mood === "thinking" ? -1.2 : activeOffset.y)}
              r="2"
              fill={strokeColor}
            />
          </g>
        )}

        {/* Mouth */}
        {mood === "error" ? (
          <path
            d="M19 33C21 30.5 27 30.5 29 33"
            stroke={strokeColor}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        ) : mood === "thinking" ? (
          <circle cx="24" cy="32" r="2.2" fill={strokeColor} />
        ) : (
          <path
            d="M19 31C21 34 27 34 29 31"
            stroke={strokeColor}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        )}
      </svg>
    </span>
  );
}
