type Node = {
  label: string;
  caption: string;
  x: number;
  y: number;
};

const CENTRE = { x: 480, y: 280 };

const NODES: Node[] = [
  { label: "Desktop", caption: "Approved local actions", x: 480, y: 90 },
  { label: "Applications", caption: "Files, folders, workspaces", x: 150, y: 280 },
  { label: "Gmail", caption: "Search, summarise, draft", x: 810, y: 280 },
  { label: "Mobile", caption: "Remote requests, alerts", x: 247, y: 414 },
  { label: "Wearables", caption: "Subject to device support", x: 713, y: 414 },
];

const CENTRE_RADIUS = 54;

export default function EcosystemDiagram() {
  return (
    <div>
      {/* Wide screens: a single ring of nodes around the assistant core. */}
      <div className="hidden md:block">
        <svg
          viewBox="0 0 960 560"
          role="img"
          aria-label="Diagram: ULTRON at the centre, connected to Desktop, Applications, Gmail, Mobile and Wearables."
          className="h-auto w-full"
        >
          <ellipse
            cx={CENTRE.x}
            cy={CENTRE.y}
            rx={330}
            ry={190}
            fill="none"
            stroke="#e5e5e2"
          />

          {NODES.map((node) => {
            const dx = node.x - CENTRE.x;
            const dy = node.y - CENTRE.y;
            const length = Math.hypot(dx, dy);
            const ux = dx / length;
            const uy = dy / length;
            return (
              <line
                key={`line-${node.label}`}
                x1={CENTRE.x + ux * CENTRE_RADIUS}
                y1={CENTRE.y + uy * CENTRE_RADIUS}
                x2={node.x - ux * 8}
                y2={node.y - uy * 8}
                stroke="#d5d5d1"
                strokeWidth={1}
              />
            );
          })}

          <circle cx={CENTRE.x} cy={CENTRE.y} r={CENTRE_RADIUS} fill="#0b0b0c" />
          <text
            x={CENTRE.x}
            y={CENTRE.y + 5}
            textAnchor="middle"
            fill="#ffffff"
            fontSize="15"
            fontWeight="600"
            letterSpacing="2.4"
          >
            ULTRON
          </text>

          {NODES.map((node) => (
            <g key={node.label}>
              <circle cx={node.x} cy={node.y} r={7} fill="#0b0b0c" />
              <circle cx={node.x} cy={node.y} r={13} fill="none" stroke="#e5e5e2" />
              <text
                x={node.x}
                y={node.y + 34}
                textAnchor="middle"
                fill="#0b0b0c"
                fontSize="17"
                fontWeight="500"
              >
                {node.label}
              </text>
              <text
                x={node.x}
                y={node.y + 56}
                textAnchor="middle"
                fill="#6c6c72"
                fontSize="13"
              >
                {node.caption}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* Narrow screens: the same relationships as a readable list. */}
      <div className="md:hidden">
        <ol className="divide-y divide-hair overflow-hidden rounded-[4px] border border-hair">
          <li className="flex items-center gap-3 bg-ink px-5 py-4 text-white">
            <span className="text-[14px] font-semibold tracking-[0.16em]">
              ULTRON
            </span>
            <span className="text-[13px] text-white/60">assistant core</span>
          </li>
          {NODES.map((node) => (
            <li key={node.label} className="flex items-start gap-3 px-5 py-4">
              <span
                aria-hidden="true"
                className="mt-2 size-1.5 shrink-0 rounded-full bg-ink"
              />
              <span>
                <span className="block text-[15px] font-medium">
                  {node.label}
                </span>
                <span className="block text-[14px] text-graphite">
                  {node.caption}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
