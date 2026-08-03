import { useState } from 'react';

function getPageItems(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>(
    [1, total, current - 2, current - 1, current, current + 1, current + 2].filter(
      (p) => p >= 1 && p <= total
    )
  );
  const sorted = [...pages].sort((a, b) => a - b);
  const result: (number | '…')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) result.push('…');
    result.push(p);
    prev = p;
  }
  return result;
}

interface Props {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export default function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange }: Props) {
  const [jumpPage, setJumpPage] = useState('');
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageItems = getPageItems(page, totalPages);

  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-white px-4 py-3 text-sm text-gray-500 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
      <span>共 {total} 条</span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40 hover:bg-gray-50"
        >
          上一页
        </button>
        {pageItems.map((item, idx) =>
          item === '…' ? (
            <span key={`dots-${idx}`} className="px-1">…</span>
          ) : (
            <button
              key={item}
              onClick={() => onPageChange(item)}
              className={`min-w-[32px] rounded-lg border px-2 py-1.5 text-center transition-colors ${
                item === page
                  ? 'border-primary bg-primary text-white'
                  : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              {item}
            </button>
          )
        )}
        <button
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40 hover:bg-gray-50"
        >
          下一页
        </button>
      </div>
      <div className="flex items-center gap-2">
        <select
          value={pageSize}
          onChange={(e) => { onPageSizeChange(parseInt(e.target.value, 10)); }}
          className="rounded-lg border border-gray-200 px-2 py-1.5"
        >
          {[10, 20, 50, 100].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
        <span>条/页</span>
        <span>到第</span>
        <input
          type="number"
          min={1}
          max={totalPages}
          value={jumpPage}
          onChange={(e) => setJumpPage(e.target.value)}
          className="w-16 rounded-lg border border-gray-200 px-2 py-1.5 text-center"
        />
        <span>页</span>
        <button
          onClick={() => {
            const p = parseInt(jumpPage, 10);
            if (p >= 1 && p <= totalPages) onPageChange(p);
            setJumpPage('');
          }}
          className="rounded-lg border border-gray-200 px-3 py-1.5 hover:bg-gray-50"
        >
          确定
        </button>
      </div>
    </div>
  );
}
