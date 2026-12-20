import { Sun, Moon, MonitorSmartphone } from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { useTheme, ThemeMode } from '../utils/theme';

const OPTIONS: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: 'light', label: 'Light', Icon: Sun },
  { mode: 'dark', label: 'Dark', Icon: Moon },
  { mode: 'auto', label: 'Auto', Icon: MonitorSmartphone },
];

/**
 * Segmented Light / Dark / Auto pill for settings/menu rows, where
 * there is room for all three options. Icons always show; text labels
 * show from sm: up unless `labels` forces them. `fullWidth` stretches
 * the segments evenly (settings dropdown row).
 */
export function ThemeToggle({
  labels = false,
  fullWidth = false,
}: {
  labels?: boolean;
  fullWidth?: boolean;
}) {
  const { t } = useTranslation();
  const { mode, setMode } = useTheme();
  return (
    <div
      role="group"
      aria-label={t('Appearance')}
      className={`flex items-center rounded-full border border-gray-200 dark:border-[#2f4069] bg-gray-50 dark:bg-[#121d38] p-0.5 min-w-0 ${
        fullWidth ? 'w-full' : 'flex-shrink-0'
      }`}
    >
      {OPTIONS.map(({ mode: optionMode, label, Icon }) => (
        <button
          key={optionMode}
          type="button"
          onClick={() => setMode(optionMode)}
          aria-pressed={mode === optionMode}
          title={t(label)}
          className={`flex items-center justify-center gap-1 px-1.5 sm:px-2 py-1 text-xs font-semibold rounded-full transition-colors min-w-0 ${
            fullWidth ? 'flex-1' : ''
          } ${
            mode === optionMode
              ? 'bg-purple-500 text-white'
              : 'text-gray-600 dark:text-[#a9b6d6] hover:text-gray-900 dark:hover:text-white'
          }`}
        >
          <Icon className="w-3.5 h-3.5 flex-shrink-0" />
          <span className={`${labels ? 'inline' : 'hidden sm:inline'} truncate`}>{t(label)}</span>
        </button>
      ))}
    </div>
  );
}

const CYCLE: ThemeMode[] = ['auto', 'light', 'dark'];

/**
 * Compact single-icon button for surfaces with no settings dropdown
 * (landing header, login). Shows the current mode's icon; tapping
 * cycles Auto → Light → Dark → Auto.
 */
export function ThemeIconButton() {
  const { t } = useTranslation();
  const { mode, setMode } = useTheme();
  const current = OPTIONS.find((option) => option.mode === mode) ?? OPTIONS[2];
  const { Icon } = current;
  const label = `${t('Appearance')}: ${t(current.label)}`;
  return (
    <button
      type="button"
      onClick={() => setMode(CYCLE[(CYCLE.indexOf(mode) + 1) % CYCLE.length])}
      aria-label={label}
      title={label}
      className="flex items-center justify-center w-9 h-9 rounded-full border border-gray-200 dark:border-[#2f4069] bg-gray-50 dark:bg-[#121d38] text-gray-600 dark:text-[#a9b6d6] hover:text-gray-900 dark:hover:text-white transition-colors flex-shrink-0"
    >
      <Icon className="w-4 h-4" />
    </button>
  );
}
