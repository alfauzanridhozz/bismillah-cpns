import { Info, RotateCcw } from 'lucide-react';

interface DemoNoticeBarProps {
  title?: string;
  description: string;
  canSwitchToLive?: boolean;
  isDemoActive: boolean;
  onToggleDemo?: (useDemo: boolean) => void;
  onResetDemo?: () => void;
}

export function DemoNoticeBar({
  title = 'Mode Demo',
  description,
  canSwitchToLive = false,
  isDemoActive,
  onToggleDemo,
  onResetDemo,
}: DemoNoticeBarProps) {
  return (
    <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <Info className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 min-w-0">
          <span className="font-bold text-[#16365C] dark:text-amber-300">{title}</span>
          <span className="mx-1.5 text-slate-400" aria-hidden="true">
            ·
          </span>
          <span>{description}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {isDemoActive && onResetDemo && (
          <button
            type="button"
            onClick={onResetDemo}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo</span>
          </button>
        )}

        {canSwitchToLive && onToggleDemo && (
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900 text-xs">
            <button
              type="button"
              onClick={() => onToggleDemo(false)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                !isDemoActive
                  ? 'bg-[#16365C] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Data Firebase
            </button>
            <button
              type="button"
              onClick={() => onToggleDemo(true)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                isDemoActive
                  ? 'bg-[#F59E0B] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Data Demo
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
