import { CalendarDays, CheckCircle2, Clock, Target } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HeatmapDayCell } from '../utils/analytics';
import { formatJakartaDate } from '../utils/cpnsRules';

interface ActivityHeatmapProps {
  cells: HeatmapDayCell[];
}

const DAY_NAMES_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function getWeekdayMonIndex(dateKey: string): number {
  const dt = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return 0;
  const sun0 = dt.getUTCDay(); // 0=Sun..6=Sat
  return sun0 === 0 ? 6 : sun0 - 1;
}

function getLevelClass(level: HeatmapDayCell['level']): string {
  switch (level) {
    case 4:
      return 'bg-[#16365C] dark:bg-blue-400 border-[#16365C] dark:border-blue-400';
    case 3:
      return 'bg-[#2563EB] dark:bg-blue-500 border-[#2563EB] dark:border-blue-500';
    case 2:
      return 'bg-blue-400 dark:bg-blue-700 border-blue-400 dark:border-blue-700';
    case 1:
      return 'bg-blue-200 dark:bg-blue-900/70 border-blue-300 dark:border-blue-800';
    default:
      return 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/70';
  }
}

export function ActivityHeatmap({ cells }: ActivityHeatmapProps) {
  const defaultSelected = useMemo(() => {
    const withActivity = [...cells].reverse().find((c) => c.count > 0 || c.tryOutCount > 0);
    return withActivity?.dateKey ?? cells[cells.length - 1]?.dateKey ?? '';
  }, [cells]);

  const [selectedKey, setSelectedKey] = useState<string>(defaultSelected);

  const effectiveSelectedKey = useMemo(() => {
    if (selectedKey && cells.some((c) => c.dateKey === selectedKey)) return selectedKey;
    return defaultSelected;
  }, [cells, defaultSelected, selectedKey]);

  const selectedCell = useMemo(
    () => cells.find((c) => c.dateKey === effectiveSelectedKey) ?? null,
    [cells, effectiveSelectedKey]
  );

  const weeks = useMemo(() => {
    if (cells.length === 0) return [];
    const firstOffset = getWeekdayMonIndex(cells[0].dateKey);
    const padded: (HeatmapDayCell | null)[] = [
      ...Array.from({ length: firstOffset }, () => null),
      ...cells,
    ];
    const cols: (HeatmapDayCell | null)[][] = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7);
      while (col.length < 7) col.push(null);
      cols.push(col);
    }
    return cols;
  }, [cells]);

  const totalActiveDays = useMemo(
    () => cells.filter((c) => c.count > 0 || c.tryOutCount > 0).length,
    [cells]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
            {totalActiveDays} hari aktif
          </span>{' '}
          dalam {cells.length} hari terakhir (WIB) · Klik kotak tanggal untuk melihat rincian
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Sedikit</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`w-3 h-3 rounded-[3px] border inline-block ${getLevelClass(lvl)}`}
              title={`Level ${lvl}`}
            />
          ))}
          <span>Banyak</span>
          <span className="ml-2 inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-[3px] border border-[#F59E0B] ring-1 ring-[#F59E0B] bg-blue-200 dark:bg-blue-900 inline-block" />
            <span>Try Out</span>
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-start gap-2 min-w-max">
          <div className="grid grid-rows-7 gap-1 pt-0.5 text-[10px] text-slate-400 select-none">
            {DAY_NAMES_SHORT.map((d, idx) => (
              <div key={d} className="h-3.5 leading-[14px]">
                {idx % 2 === 0 ? d : ''}
              </div>
            ))}
          </div>

          <div className="flex gap-1">
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-1">
                {week.map((cell, rIdx) => {
                  if (!cell) {
                    return <div key={`empty-${wIdx}-${rIdx}`} className="w-3.5 h-3.5" />;
                  }
                  const isSelected = cell.dateKey === effectiveSelectedKey;
                  const hasTO = cell.tryOutCount > 0;
                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedKey(cell.dateKey)}
                      aria-label={`${cell.dateKey}: ${cell.count} soal, ${cell.tryOutCount} Try Out`}
                      title={`${cell.dateKey} · ${cell.count} pengerjaan · ${cell.tryOutCount} Try Out`}
                      className={`w-3.5 h-3.5 rounded-[3px] border transition-transform hover:scale-110 ${getLevelClass(
                        cell.level
                      )} ${
                        hasTO ? 'ring-1 ring-[#F59E0B]' : ''
                      } ${
                        isSelected ? 'outline-2 outline-offset-1 outline-slate-900 dark:outline-white' : ''
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedCell && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CalendarDays className="w-4 h-4 text-[#2563EB] shrink-0" />
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                {formatJakartaDate(selectedCell.dateKey)} ({selectedCell.dateKey} WIB)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {selectedCell.count === 0 && selectedCell.tryOutCount === 0
                  ? 'Tidak ada aktivitas belajar tercatat pada tanggal ini.'
                  : `${selectedCell.count} total pengerjaan soal · ${selectedCell.uniqueQuestions} soal unik latihan`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular">
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {selectedCell.correctCount} benar / {selectedCell.wrongCount} salah
            </span>
            <span className="inline-flex items-center gap-1 text-[#16365C] dark:text-blue-300">
              <Target className="w-3.5 h-3.5" />
              {selectedCell.tryOutCount} Try Out
            </span>
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <Clock className="w-3.5 h-3.5" />
              {Math.round(selectedCell.durationSec / 60)} menit
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
