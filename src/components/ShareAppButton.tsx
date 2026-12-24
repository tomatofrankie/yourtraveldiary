import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Instagram, Mail, MessageCircle, Send, Share2, X } from 'lucide-react';
import { useTranslation } from '../utils/i18n';

// Always share the production app, even when this button is used from
// pre-prod or a local preview, so recipients never land in a test build.
export const APP_SHARE_URL = 'https://your-simple-travel-diary.netlify.app/';

type ShareAppButtonVariant = 'menu' | 'sidebar' | 'icon' | 'cta' | 'header' | 'headerIcon';

interface ShareAppButtonProps {
  variant?: ShareAppButtonVariant;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context and permission; fall back to the
    // legacy selection copy so desktop browsers still get the link.
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(textarea);
    return copied;
  }
}

interface ShareTarget {
  label: string;
  /** Brand-coloured circle classes. */
  circleClass: string;
  icon: ReactNode;
  /** External share URL; omitted for copy-only / native targets. */
  href?: string;
  action?: 'copy' | 'native';
}

/**
 * Shares the app itself (not a trip). Opens a popup showing the production
 * link with a copy button, plus one-tap share targets (WhatsApp, Telegram,
 * Facebook, X, Threads, Instagram via copy, email, and the native share
 * sheet where the device offers one).
 */
export function ShareAppButton({ variant = 'menu' }: ShareAppButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  // Close on Escape while the popup is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const title = t('Your Travel Diary');
  const text = t('Plan any trip in one app: itinerary, map and expenses — free to start.');
  const encodedUrl = encodeURIComponent(APP_SHARE_URL);
  const encodedText = encodeURIComponent(text);
  const encodedTextWithUrl = encodeURIComponent(`${text} ${APP_SHARE_URL}`);

  const handleCopy = async () => {
    if (await copyText(APP_SHARE_URL)) {
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleNativeShare = async () => {
    try {
      await navigator.share({ title, text, url: APP_SHARE_URL });
      setOpen(false);
    } catch {
      // Dismissed or unavailable: keep the popup open with the other options.
    }
  };

  const targets: ShareTarget[] = [
    {
      label: 'WhatsApp',
      circleClass: 'bg-[#25d366] text-white',
      icon: <MessageCircle className="w-5 h-5" />,
      href: `https://wa.me/?text=${encodedTextWithUrl}`,
    },
    {
      label: 'Telegram',
      circleClass: 'bg-[#229ed9] text-white',
      icon: <Send className="w-5 h-5" />,
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    },
    {
      label: 'Facebook',
      circleClass: 'bg-[#1877f2] text-white',
      icon: <span className="text-lg font-bold leading-none">f</span>,
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    },
    {
      label: 'X',
      circleClass: 'bg-black text-white dark:bg-white dark:text-black',
      icon: <span className="text-base font-bold leading-none">𝕏</span>,
      href: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
    },
    {
      label: 'Threads',
      circleClass: 'bg-black text-white dark:bg-white dark:text-black',
      icon: <span className="text-lg font-bold leading-none">@</span>,
      href: `https://www.threads.net/intent/post?text=${encodedTextWithUrl}`,
    },
    {
      // Instagram has no web share URL, so this copies the link to paste.
      label: 'Instagram',
      circleClass: 'bg-gradient-to-tr from-[#feda75] via-[#d62976] to-[#4f5bd5] text-white',
      icon: <Instagram className="w-5 h-5" />,
      action: 'copy',
    },
    {
      label: t('Email'),
      circleClass: 'bg-gray-500 text-white',
      icon: <Mail className="w-5 h-5" />,
      href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodedTextWithUrl}`,
    },
  ];

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    targets.push({
      label: t('More'),
      circleClass: 'bg-purple-500 text-white',
      icon: <Share2 className="w-5 h-5" />,
      action: 'native',
    });
  }

  // Paper plane ('send to a friend'), not the share-nodes icon, so it never
  // looks like the Import / Export entry.
  const triggerIcon = <Send className="w-4 h-4" />;
  const triggerLabel = t('Share app');

  const trigger = (() => {
    if (variant === 'header') {
      return (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={triggerLabel}
          aria-haspopup="dialog"
          className="flex items-center gap-1.5 px-3 py-2 bg-purple-100 dark:bg-[#2e2560] text-purple-700 dark:text-purple-300 rounded-lg hover:bg-purple-200 dark:hover:bg-[#3a2f78] transition-colors"
        >
          {triggerIcon}
          <span className="text-sm font-medium whitespace-nowrap">{triggerLabel}</span>
        </button>
      );
    }
    if (variant === 'headerIcon') {
      return (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={triggerLabel}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          className="flex items-center justify-center w-10 h-10 bg-purple-100 dark:bg-[#2e2560] text-purple-700 dark:text-purple-300 rounded-lg hover:bg-purple-200 dark:hover:bg-[#3a2f78] transition-colors"
        >
          <Send className="w-5 h-5" />
        </button>
      );
    }
    if (variant === 'icon') {
      return (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={triggerLabel}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          className="p-2 rounded-full text-gray-600 dark:text-[#b4c0de] hover:text-purple-600 dark:hover:text-purple-300 hover:bg-purple-50 dark:hover:bg-[#241d4d] transition-colors"
        >
          {triggerIcon}
        </button>
      );
    }
    if (variant === 'sidebar') {
      return (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-[#d3dbf0] hover:bg-purple-50 dark:hover:bg-[#241d4d] hover:text-purple-700 dark:hover:text-purple-300 transition-colors"
        >
          <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-[#2e2560] flex items-center justify-center flex-shrink-0 text-purple-600 dark:text-purple-300">
            {triggerIcon}
          </div>
          {triggerLabel}
        </button>
      );
    }
    if (variant === 'cta') {
      return (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="px-5 py-2.5 sm:px-8 sm:py-3 border border-[#1e1b4b]/40 dark:border-white/40 text-[#1e1b4b] dark:text-white text-sm sm:text-base font-semibold rounded-full hover:bg-white/30 dark:hover:bg-white/10 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
        >
          {triggerIcon} {triggerLabel}
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-[#0e1730]"
      >
        <span className="text-gray-600 dark:text-[#b4c0de]">{triggerIcon}</span>
        <span className="text-sm text-gray-700 dark:text-[#d3dbf0] flex-1">{triggerLabel}</span>
      </button>
    );
  })();

  return (
    <>
      {trigger}
      {/* Portal to body: ancestors with backdrop-blur/transform (the sticky
          landing header) would otherwise become the containing block for
          this fixed overlay and pin it to the top of the screen. */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={triggerLabel}
            className="bg-white dark:bg-[#1a2748] w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-1">
              <h3 className="text-base font-bold text-gray-900 dark:text-[#eef2ff]">{triggerLabel}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('Close')}
                title={t('Close')}
                className="p-1.5 -m-1 rounded-full text-gray-400 dark:text-[#7e8fb8] hover:text-gray-700 dark:hover:text-[#e6ebfb] hover:bg-gray-100 dark:hover:bg-[#22315a] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-gray-500 dark:text-[#97a6c9] mb-4">
              {t('Send this link to friends so they can plan trips with you.')}
            </p>

            {/* Link + copy */}
            <div className="flex items-center gap-2 bg-gray-50 dark:bg-[#0e1730] border border-gray-200 dark:border-[#2f4069] rounded-xl p-1.5 pl-3 mb-5">
              <input
                type="text"
                readOnly
                value={APP_SHARE_URL}
                aria-label={t('App link')}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 bg-transparent text-sm text-gray-700 dark:text-[#d3dbf0] outline-none truncate"
              />
              <button
                type="button"
                onClick={handleCopy}
                aria-live="polite"
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold text-white transition-colors flex-shrink-0 ${
                  copied ? 'bg-green-500' : 'bg-purple-500 hover:bg-purple-600'
                }`}
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? t('Link copied') : t('Copy link')}
              </button>
            </div>

            {/* Share targets */}
            <div className="grid grid-cols-4 gap-y-4">
              {targets.map((target) => {
                const content = (
                  <>
                    <span className={`w-12 h-12 rounded-full flex items-center justify-center ${target.circleClass}`}>
                      {target.icon}
                    </span>
                    <span className="text-xs text-gray-600 dark:text-[#b4c0de]">{target.label}</span>
                  </>
                );
                const className = 'flex flex-col items-center gap-1.5 py-1 rounded-xl hover:bg-gray-50 dark:hover:bg-[#0e1730] transition-colors';
                return target.href ? (
                  <a
                    key={target.label}
                    href={target.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={className}
                    onClick={() => setOpen(false)}
                  >
                    {content}
                  </a>
                ) : (
                  <button
                    key={target.label}
                    type="button"
                    className={className}
                    onClick={target.action === 'native' ? handleNativeShare : handleCopy}
                  >
                    {content}
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
