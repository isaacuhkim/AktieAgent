import type { ChartPoint, SparklinePoint } from '@core/types/index';
import { formatNum } from '../lib/api';

interface LineChartProps {
  points: ChartPoint[];
  height?: number;
}

export function PriceLineChart({ points, height = 190 }: LineChartProps) {
  if (points.length < 2) {
    return (
      <div className="muted" style={{ padding: '24px 8px', textAlign: 'center' }}>
        Not enough price points to plot chart.
      </div>
    );
  }

  const width = 520;
  const padX = 44;
  const padY = 16;
  const closes = points.map((p) => p.close);
  const minVal = Math.min(...closes);
  const maxVal = Math.max(...closes);
  const span = maxVal - minVal || 1;
  const isUp = closes[closes.length - 1] >= closes[0];
  const stroke = isUp ? '#22c55e' : '#ef4444';
  const fill = isUp ? 'rgba(34, 197, 94, 0.14)' : 'rgba(239, 68, 68, 0.14)';

  const coords = points.map((p, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX - 8);
    const y = padY + (1 - (p.close - minVal) / span) * (height - padY * 2);
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(height - padY).toFixed(1)} L${coords[0].x.toFixed(1)},${(height - padY).toFixed(1)} Z`;

  const midVal = (maxVal + minVal) / 2;
  const firstDate = points[0].date;
  const lastDate = points[points.length - 1].date;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height: `${height}px`, display: 'block' }}
      role="img"
      aria-label="Price chart"
    >
      {[0, 0.5, 1].map((frac) => {
        const y = padY + frac * (height - padY * 2);
        const val = maxVal - frac * (maxVal - minVal);
        return (
          <g key={frac}>
            <line x1={padX} y1={y} x2={width - 8} y2={y} stroke="#1f2937" strokeDasharray="2 3" />
            <text x={padX - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#65748a">
              {formatNum(val, val >= 100 ? 0 : 2)}
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill={fill} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth="1.6" />
      <text x={padX} y={height - 3} fontSize="9" fill="#65748a">
        {firstDate}
      </text>
      <text x={width - 8} y={height - 3} textAnchor="end" fontSize="9" fill="#65748a">
        {lastDate} (mid {formatNum(midVal)})
      </text>
    </svg>
  );
}

interface SparklineProps {
  points: SparklinePoint[];
  width?: number;
  height?: number;
}

export function Sparkline({ points, width = 120, height = 28 }: SparklineProps) {
  if (points.length < 2) {
    return <span className="muted">—</span>;
  }
  const vals = points.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = maxVal - minVal || 1;
  const isUp = vals[vals.length - 1] >= vals[0];
  const color = isUp ? '#f59e0b' : '#38bdf8';

  const d = points
    .map((p, idx) => {
      const x = 2 + (idx / (points.length - 1)) * (width - 4);
      const y = 3 + (1 - (p.value - minVal) / span) * (height - 6);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block' }}>
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

const ALLOCATION_COLORS = [
  '#f59e0b',
  '#38bdf8',
  '#22c55e',
  '#a78bfa',
  '#fb7185',
  '#facc15',
  '#2dd4bf',
  '#94a3b8',
];

interface AllocationBarProps {
  items: Array<{ symbol: string; weight: number; marketValue: number }>;
}

export function AllocationChart({ items }: AllocationBarProps) {
  if (items.length === 0) {
    return <div className="muted">No holdings to visualize.</div>;
  }

  return (
    <div className="stack-v">
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: 14,
          background: '#07090d',
          border: '1px solid #222b3a',
          overflow: 'hidden',
        }}
      >
        {items.map((item, idx) => (
          <div
            key={item.symbol}
            style={{
              width: `${Math.max(item.weight, 0.5)}%`,
              background: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length],
            }}
            title={`${item.symbol}: ${item.weight.toFixed(1)}%`}
          />
        ))}
      </div>

      <div className="stack-v" style={{ gap: 4 }}>
        {items.map((item, idx) => {
          const color = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length];
          return (
            <div
              key={item.symbol}
              style={{
                display: 'grid',
                gridTemplateColumns: '64px 1fr 48px',
                alignItems: 'center',
                gap: 6,
                fontSize: 11,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    background: color,
                    display: 'inline-block',
                    flexShrink: 0,
                  }}
                />
                <strong>{item.symbol}</strong>
              </span>
              <div style={{ background: '#07090d', height: 8, border: '1px solid #1e2736' }}>
                <div
                  style={{
                    width: `${Math.min(100, item.weight)}%`,
                    height: '100%',
                    background: color,
                  }}
                />
              </div>
              <span className="num muted">{item.weight.toFixed(1)}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
