import { AuroraField } from '../../brand/aurora/AuroraField.tsx'
import type { Language, Phrases } from '../copy.ts'
import { formatAmount } from '../format.ts'
import { avatarSource } from './Avatar.tsx'

export type FlowNode = Readonly<{ id: string; seat: number; amount: string; source: string }>
export type FlowHeroProps = {
  phrases: Phrases
  language: Language
  unit: string
  total: string
  nodes: readonly FlowNode[]
  settled: boolean
}

const rows = [64, 148, 232]
const backupRows = [64, 232]
// Wires start past the amounts so a line never crosses the text.
const curves = [
  'M 254 64 C 320 64, 306 148, 372 148',
  'M 254 148 L 372 148',
  'M 254 232 C 320 232, 306 148, 372 148',
]

function Wire({ path, index, settled }: { path: string; index: number; settled: boolean }) {
  return (
    <g>
      <path className="wire" d={path} />
      <path
        className={settled ? 'wire pulse settled' : 'wire pulse'}
        d={path}
        style={{ animationDelay: `${index * 0.45}s` }}
      />
    </g>
  )
}

function Node({
  node,
  top,
  language,
  unit,
}: {
  node: FlowNode
  top: number
  language: Language
  unit: string
}) {
  return (
    <g className="flowNode" style={{ animationDelay: `${top * 0.002}s` }}>
      <circle className="flowDot" cx="64" cy={top} r="26" />
      <image
        className="flowFace"
        href={avatarSource(node.seat)}
        x="40"
        y={top - 24}
        width="48"
        height="48"
      />
      <text className="flowAmount" x="104" y={top - 4}>
        {`${formatAmount(node.amount, language)} ${unit}`}
      </text>
      <text className="flowSource" x="104" y={top + 16}>
        {node.source}
      </text>
    </g>
  )
}

export function FlowHero({ phrases, language, unit, total, nodes, settled }: FlowHeroProps) {
  const backup = nodes.length === 2
  const label = backup ? phrases.backupFlowLabel : phrases.heroFlowLabel
  const positions = backup ? backupRows : rows
  return (
    <section className="hero" aria-labelledby="hero-title">
      <AuroraField />
      <div className="heroInner">
        <div className="heroCopy">
          <h1 id="hero-title">
            <span>{phrases.heroOne}</span>
            <span>{phrases.heroTwo}</span>
            <span className="accent">{phrases.heroThree}</span>
          </h1>
          <p className="heroLead">{phrases.heroLead}</p>
        </div>
        <svg className="flow" viewBox="0 0 640 296" role="img" aria-label={label}>
          <title>{label}</title>
          {curves
            .filter((_, index) => !backup || index !== 1)
            .map((path, index) => (
              <Wire key={path} path={path} index={index} settled={settled} />
            ))}
          {nodes.slice(0, 3).map((node, index) => (
            <Node
              key={node.id}
              node={node}
              top={positions[index] ?? 148}
              language={language}
              unit={unit}
            />
          ))}
          <circle className="junction" cx="372" cy="148" r="9" />
          <g className="merchant">
            <rect x="390" y="42" width="240" height="212" rx="20" />
            <image
              className="merchantArt"
              href="/art/stay.svg"
              x="398"
              y="50"
              width="224"
              height="94"
            />
            <text className="merchantLabel" x="410" y="182">
              {phrases.merchantReceives}
            </text>
            <text className="merchantTotal" x="410" y="222">
              {`${formatAmount(total, language)} ${unit}`}
            </text>
          </g>
        </svg>
      </div>
    </section>
  )
}
