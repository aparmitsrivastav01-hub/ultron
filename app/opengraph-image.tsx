import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt =
  "ULTRON — a personal AI operating system: voice, memory and approved actions across your devices.";

const DOTS = Array.from({ length: 19 }, (_, i) => i);

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#ffffff",
          color: "#0b0b0c",
          padding: "72px 80px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 999,
              border: "2px solid #0b0b0c",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: 9,
                height: 9,
                borderRadius: 999,
                background: "#0b0b0c",
              }}
            />
          </div>
          <div style={{ fontSize: 26, letterSpacing: 5, fontWeight: 600 }}>
            ULTRON
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 56 }}>
          <div
            style={{
              flex: 1,
              fontSize: 84,
              lineHeight: 1.02,
              letterSpacing: -3,
              fontWeight: 600,
            }}
          >
            Your world. One intelligent assistant.
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              width: 190,
              gap: 12,
            }}
          >
            {DOTS.map((i) => (
              <div
                key={i}
                style={{
                  width: i % 4 === 0 ? 16 : 8,
                  height: i % 4 === 0 ? 16 : 8,
                  borderRadius: 999,
                  background: i % 4 === 0 ? "#0b0b0c" : "#c9c9c4",
                }}
              />
            ))}
          </div>
        </div>

        <div style={{ fontSize: 24, color: "#6c6c72", letterSpacing: -0.4 }}>
          A personal AI operating system — in development.
        </div>
      </div>
    ),
    size,
  );
}
