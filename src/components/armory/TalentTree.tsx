import type { Selection, TalentEntry, TalentNode } from "@/lib/armory";
import { cx } from "@/components/ui";

/** Blizzard places tree nodes on a grid of this many raw units. */
const STEP = 600;
/** Node size as a share of one grid step. */
const NODE = 0.66;
const OCTAGON = "polygon(29% 0, 71% 0, 100% 29%, 100% 71%, 71% 100%, 29% 100%, 0 71%, 0 29%)";

type State = "full" | "partial" | "off";

/**
 * One talent tree, drawn from Blizzard's node coordinates: picked nodes in colour with a gold
 * frame (green while not at max rank), the rest greyed out, lines lit between picked nodes.
 * Everything scales with the panel width (percentages), so the tree never overflows.
 * Server-rendered; tooltips are CSS-only (hover or keyboard focus / tap).
 */
export function TalentTree({ nodes, selected, label }: { nodes: TalentNode[]; selected: Selection; label: string }) {
  if (!nodes.length) return null;
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(...xs) - minX + STEP;
  const height = Math.max(...ys) - minY + STEP;
  const px = (x: number) => x - minX + STEP / 2;
  const py = (y: number) => y - minY + STEP / 2;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const isOn = (id: number) => (selected[String(id)]?.rank ?? 0) > 0;
  const size = ((STEP * NODE) / width) * 100;

  return (
    <div className="relative w-full" style={{ aspectRatio: `${width} / ${height}` }} role="group" aria-label={label}>
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 h-full w-full" aria-hidden>
        {nodes.flatMap((node) =>
          node.unlocks
            .map((id) => byId.get(id))
            .filter((target): target is TalentNode => target != null)
            .map((target) => (
              <line
                key={`${node.id}-${target.id}`}
                x1={px(node.x)}
                y1={py(node.y)}
                x2={px(target.x)}
                y2={py(target.y)}
                stroke={isOn(node.id) && isOn(target.id) ? "var(--color-gold)" : "var(--color-line-strong)"}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
            )),
        )}
      </svg>
      {nodes.map((node) => {
        const pick = selected[String(node.id)];
        const rank = pick?.rank ?? 0;
        const state: State = rank <= 0 ? "off" : rank < node.maxRank ? "partial" : "full";
        const chosen = node.type === "CHOICE" && pick?.talentId != null ? node.entries.find((e) => e.talentId === pick.talentId) : undefined;
        return (
          <div
            key={node.id}
            className="group absolute"
            style={{
              left: `${(px(node.x) / width) * 100}%`,
              top: `${(py(node.y) / height) * 100}%`,
              width: `${size}%`,
              transform: "translate(-50%, -50%)",
            }}
          >
            <button
              type="button"
              aria-label={`${(chosen ?? node.entries[0])?.name ?? "Talent"}${state === "off" ? "" : `, rank ${rank} of ${node.maxRank}`}`}
              className="relative block aspect-square w-full cursor-default focus-visible:outline-offset-4"
            >
              <NodeFace node={node} state={state} chosen={chosen} />
            </button>
            {node.maxRank > 1 && state !== "off" && (
              <span className="tabular pointer-events-none absolute -right-1.5 -bottom-1 rounded bg-bg px-[3px] text-[9px] font-semibold leading-3 text-fg">
                {rank}/{node.maxRank}
              </span>
            )}
            <Tooltip node={node} rank={rank} chosen={chosen} side={px(node.x) / width < 0.34 ? "left" : px(node.x) / width > 0.66 ? "right" : "center"} />
          </div>
        );
      })}
    </div>
  );
}

function NodeFace({ node, state, chosen }: { node: TalentNode; state: State; chosen: TalentEntry | undefined }) {
  const frame = state === "full" ? "var(--color-gold)" : state === "partial" ? "var(--color-up)" : "var(--color-line-strong)";
  const shape = node.type === "PASSIVE" ? "rounded-full" : node.type === "ACTIVE" ? "rounded-[22%]" : "";
  const clip = node.type === "CHOICE" ? { clipPath: OCTAGON } : undefined;
  const dim = state === "off" ? "opacity-45 grayscale" : "";
  // A picked choice shows the option taken; otherwise both options, half each.
  const faces = chosen ? [chosen] : node.type === "CHOICE" ? node.entries.slice(0, 2) : node.entries.slice(0, 1);
  return (
    <span className={cx("absolute inset-0 block", shape)} style={{ background: frame, ...clip }}>
      <span className={cx("absolute inset-[9%] flex overflow-hidden bg-raised", shape, dim)} style={clip}>
        {faces.map((entry, i) =>
          entry.icon ? (
            <span key={entry.talentId} className="relative h-full flex-1 overflow-hidden">
              <img
                src={entry.icon}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute top-0 h-full max-w-none"
                style={{ width: `${faces.length * 100}%`, left: `${-i * 100}%` }}
              />
            </span>
          ) : (
            <span key={entry.talentId} className="h-full flex-1" />
          ),
        )}
      </span>
    </span>
  );
}

/** Tooltips open towards the middle of the tree so they stay on screen on phones. */
const SIDE = { left: "left-0", center: "left-1/2 -translate-x-1/2", right: "right-0" } as const;

function Tooltip({ node, rank, chosen, side }: { node: TalentNode; rank: number; chosen: TalentEntry | undefined; side: keyof typeof SIDE }) {
  return (
    <div
      role="tooltip"
      className={cx(
        "pointer-events-none absolute bottom-full z-30 mb-2 hidden w-64 max-w-[80vw] rounded-lg border border-line-strong bg-bg p-3 text-left shadow-xl shadow-black/50 group-focus-within:block group-hover:block",
        SIDE[side],
      )}
    >
      {node.type === "CHOICE" ? (
        <ul className="space-y-2.5">
          {node.entries.map((entry) => (
            <li key={entry.talentId} className={chosen && chosen.talentId !== entry.talentId ? "opacity-50" : undefined}>
              <p className="text-sm font-semibold text-fg">
                {entry.name}
                {chosen?.talentId === entry.talentId && <span className="ml-1.5 text-xs font-medium text-gold">picked</span>}
              </p>
              {entry.description && <p className="mt-0.5 line-clamp-5 text-xs leading-5 text-fg-3">{entry.description}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="text-sm font-semibold text-fg">{node.entries[0]?.name}</p>
          <p className="mt-0.5 text-[11px] text-fg-4">
            {node.type === "PASSIVE" ? "Passive" : "Ability"} · rank {rank}/{node.maxRank}
          </p>
          {node.entries[0]?.description && <p className="mt-1 line-clamp-6 text-xs leading-5 text-fg-3">{node.entries[0].description}</p>}
        </>
      )}
    </div>
  );
}

/** Points spent in a tree (sum of picked ranks among its nodes). */
export function pointsIn(nodes: TalentNode[], selected: Selection): number {
  return nodes.reduce((sum, node) => sum + (selected[String(node.id)]?.rank ?? 0), 0);
}
