import { useEffect, useRef, useState } from 'react';
import { Plane, MapPin, CalendarDays, Wallet, Sparkles, Share2, ArrowRight, Check, ChevronDown } from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { ThemeIconButton } from './ThemeToggle';
import { ShareAppButton } from './ShareAppButton';

interface PublicLandingPageProps {
  onStartFree: () => void;
  onSignIn: () => void;
  /** Current app language code (device-detected or explicit pick). */
  language: string;
  /** Same handler as the signed-in switcher: persists the explicit pick. */
  onSelectLanguage: (code: string) => void;
}

// Same options as the signed-in language switcher in App.tsx.
const LANGUAGES = [
  { code: 'en', label: 'English', shortLabel: 'EN' },
  { code: 'zh-TW', label: '繁體中文', shortLabel: '繁' },
];

/**
 * Public landing page shown to signed-out visitors before login.
 * Bilingual via the existing t() mechanism: 繁體中文 for zh devices,
 * English otherwise (device-language detection in utils/i18n).
 * Screenshots are real app captures (Kyushu 2027 map, All days / Day 3).
 */
export function PublicLandingPage({ onStartFree, onSignIn, language, onSelectLanguage }: PublicLandingPageProps) {
  const { t } = useTranslation();
  const [demoDay, setDemoDay] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [finalCtaVisible, setFinalCtaVisible] = useState(false);
  const finalCtaRef = useRef<HTMLElement | null>(null);

  // Hide the sticky mobile CTA once the final CTA is on screen.
  useEffect(() => {
    const el = finalCtaRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setFinalCtaVisible(entry.isIntersecting),
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Static demo data only — invented places/times, no account or real data.
  const demoDays = [
    {
      label: t('Day 1'),
      items: [
        { time: '09:30', name: 'Old Town Walking Tour', category: t('attraction'), color: 'bg-purple-100 dark:bg-[#2e2560] text-purple-700 dark:text-purple-300' },
        { time: '12:30', name: 'Noodle House Lunch', category: t('food'), color: 'bg-green-100 dark:bg-green-500/20 text-green-700 dark:text-green-300' },
        { time: '15:00', name: 'Riverside Market', category: t('shopping'), color: 'bg-pink-100 dark:bg-pink-500/20 text-pink-700 dark:text-pink-300' },
        { time: '19:00', name: 'Harbour View Hotel', category: t('hotel'), color: 'bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300' },
      ],
    },
    {
      label: t('Day 2'),
      items: [
        { time: '08:45', name: 'Mountain Cable Car', category: t('transportation'), color: 'bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300' },
        { time: '11:00', name: 'Summit Lookout', category: t('attraction'), color: 'bg-purple-100 dark:bg-[#2e2560] text-purple-700 dark:text-purple-300' },
        { time: '18:30', name: 'Night Market Dinner', category: t('food'), color: 'bg-green-100 dark:bg-green-500/20 text-green-700 dark:text-green-300' },
      ],
    },
    {
      label: t('Day 3'),
      items: [
        { time: '10:00', name: 'Botanical Gardens', category: t('attraction'), color: 'bg-purple-100 dark:bg-[#2e2560] text-purple-700 dark:text-purple-300' },
        { time: '13:00', name: 'Souvenir Street', category: t('shopping'), color: 'bg-pink-100 dark:bg-pink-500/20 text-pink-700 dark:text-pink-300' },
        { time: '16:20', name: 'Airport Express', category: t('transportation'), color: 'bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300' },
      ],
    },
  ];

  const demoExpenses = [
    { item: t('Hotel (2 nights)'), paidBy: 'Alex', amount: 'HK$1,800', split: t('Split by 4') },
    { item: t('Group dinner'), paidBy: 'Jamie', amount: 'HK$960', split: t('Split by 4') },
    { item: t('Cable car tickets'), paidBy: 'Sam', amount: 'HK$320', split: t('Split by 4') },
  ];

  const faqs = [
    {
      q: t('Is it free?'),
      a: t('Yes — you can create an account and plan your trips for free, with no credit card needed.'),
    },
    {
      q: t('Do my friends need an account to see a shared trip?'),
      a: t('Yes. Friends create a free account, then enter your sharing code to view and edit the same trip with you.'),
    },
    {
      q: t('Which languages does it support?'),
      a: t('The app follows your device language, with Traditional Chinese and English built in.'),
    },
    {
      q: t('Can I use it for any destination, or import my spreadsheet?'),
      a: t('Yes — plan trips anywhere in the world, and import or export your itinerary as Excel or JSON.'),
    },
  ];

  const features = [
    {
      icon: CalendarDays,
      image: '/landing/feature-route.jpg',
      imageAlt: t('Route planning illustration'),
      title: t('Plan your itinerary'),
      body: t('Build each day with times, places and notes — flights, hotels, restaurants and sights in one schedule.'),
    },
    {
      icon: MapPin,
      image: '/landing/feature-map.jpg',
      imageAlt: t('Trip map illustration'),
      title: t('See your trip on a map'),
      body: t('Every place becomes a numbered pin with a route line. Filter by day, or see only the days remaining.'),
    },
    {
      icon: Wallet,
      image: '/landing/feature-expenses.jpg',
      imageAlt: t('Expense splitting illustration'),
      title: t('Track and split expenses'),
      body: t('Log spending in any currency, see who paid, and split costs with your travel companions.'),
    },
    {
      icon: Sparkles,
      image: '/landing/feature-share.jpg',
      imageAlt: t('Sharing a trip with friends illustration'),
      title: t('Share and plan together'),
      body: t('Share your trip with companions by code, and let the AI assistant draft schedule items, expenses and bookings — you confirm before anything is saved.'),
    },
  ];

  const steps = [
    { title: t('Create your trip'), body: t('Name it, pick your dates and destinations.') },
    { title: t('Add places and bookings'), body: t('Add schedule items, hotel and flight info, or import from Excel or JSON.') },
    { title: t('Share with friends'), body: t('Send a sharing code so companions can view and edit the same trip.') },
  ];

  return (
    <div className="bg-gray-50 dark:bg-[#0e1730] text-gray-900 dark:text-[#eef2ff] pb-20 sm:pb-0">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-[#141f3a]/90 backdrop-blur border-b border-gray-200 dark:border-[#2f4069]">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 bg-gradient-to-br from-purple-300 to-purple-500 rounded-lg flex items-center justify-center flex-shrink-0">
              <Plane className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold truncate">{t('Your Travel Diary')}</span>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <ShareAppButton variant="icon" />
            <ThemeIconButton />
            {/* Language picker — same options/persistence as signed-in switcher */}
            <div
              role="group"
              aria-label={t('Language')}
              className="flex items-center rounded-full border border-gray-200 dark:border-[#2f4069] bg-gray-50 dark:bg-[#0e1730] p-0.5"
            >
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => onSelectLanguage(lang.code)}
                  aria-pressed={language === lang.code}
                  title={lang.label}
                  className={`px-2 py-1 text-xs font-semibold rounded-full transition-colors ${
                    language === lang.code
                      ? 'bg-purple-500 text-white'
                      : 'text-gray-600 dark:text-[#b4c0de] hover:text-gray-900 dark:hover:text-[#eef2ff]'
                  }`}
                >
                  <span className="sm:hidden">{lang.shortLabel}</span>
                  <span className="hidden sm:inline">{lang.label}</span>
                </button>
              ))}
            </div>
            <button onClick={onSignIn} className="px-2 sm:px-3 py-1.5 text-sm font-medium text-gray-600 dark:text-[#b4c0de] hover:text-gray-900 dark:hover:text-[#eef2ff] whitespace-nowrap">
              {t('Sign in')}
            </button>
            <button
              onClick={onStartFree}
              className="px-3 sm:px-4 py-1.5 bg-purple-500 hover:bg-purple-600 text-white text-xs sm:text-sm font-semibold rounded-full transition-colors whitespace-nowrap"
            >
              {t('Start free')}
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="bg-gradient-to-br from-[#8bc2fa] via-[#b8bdfc] to-[#e0aefb] text-[#1e1b4b] dark:from-[#1d3a6e] dark:via-[#2c2a63] dark:to-[#4b2a6e] dark:text-[#eef2ff]">
        <div className="max-w-6xl mx-auto px-4 py-14 sm:py-20 text-center">
          <h1 className="text-3xl sm:text-5xl font-bold leading-tight mb-4">
            {t('Plan any trip in one app: itinerary, map and expenses')}
          </h1>
          <p className="text-[#1e1b4b]/75 dark:text-[#d3dbf0]/85 text-base sm:text-lg max-w-2xl mx-auto mb-8">
            {t('Plan your days, see every place on a map, track spending and share the trip with friends — free to start.')}
          </p>
          <div className="flex flex-row items-center justify-center gap-2 sm:gap-3">
            <button
              onClick={onStartFree}
              className="px-5 py-2.5 sm:px-8 sm:py-3 bg-[#6d5df6] text-white text-sm sm:text-base font-bold rounded-full hover:bg-[#5a4ae0] transition-colors inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shadow-sm"
            >
              {t('Start free')} <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={onSignIn}
              className="px-5 py-2.5 sm:px-8 sm:py-3 border border-[#1e1b4b]/40 dark:border-white/40 text-[#1e1b4b] dark:text-white text-sm sm:text-base font-semibold rounded-full hover:bg-white/30 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              {t('Sign in')}
            </button>
          </div>
          <p className="mt-5 text-sm text-[#1e1b4b]/70 dark:text-[#d3dbf0]/80 inline-flex items-center gap-1.5">
            <Check className="w-4 h-4" /> {t('Free to use — no credit card needed')}
          </p>
        </div>
      </section>

      {/* Map showcase — real screenshots */}
      <section className="max-w-6xl mx-auto px-4 py-12 sm:py-16">
        <h2 className="text-2xl sm:text-3xl font-bold text-center mb-3">{t('Your whole trip on one map')}</h2>
        <p className="text-gray-500 dark:text-[#97a6c9] text-center max-w-2xl mx-auto mb-8">
          {t('Numbered pins in itinerary order, a route line through your days, and a filter for each day of the trip.')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 max-w-[280px] sm:max-w-3xl mx-auto">
          <figure className="bg-white dark:bg-[#1a2748] rounded-2xl border border-gray-200 dark:border-[#2f4069] shadow-sm overflow-hidden">
            <img
              src="/landing/map-all-days.jpg"
              alt={t('Map view showing all days of a Kyushu trip with numbered pins')}
              className="w-full aspect-[4/5] object-contain"
              loading="lazy"
              width={720}
              height={900}
            />
            <figcaption className="px-4 py-3 text-sm font-medium text-gray-700 dark:text-[#d3dbf0] text-center">
              {t('All days at a glance')}
            </figcaption>
          </figure>
          <figure className="bg-white dark:bg-[#1a2748] rounded-2xl border border-gray-200 dark:border-[#2f4069] shadow-sm overflow-hidden">
            <img
              src="/landing/map-day3.jpg"
              alt={t('Map view filtered to day 3 of a Kyushu trip')}
              className="w-full aspect-[4/5] object-contain"
              loading="lazy"
              width={720}
              height={900}
            />
            <figcaption className="px-4 py-3 text-sm font-medium text-gray-700 dark:text-[#d3dbf0] text-center">
              {t('Or one day at a time')}
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Features */}
      <section className="bg-white dark:bg-[#1a2748] border-y border-gray-200 dark:border-[#2f4069]">
        <div className="max-w-6xl mx-auto px-4 py-12 sm:py-16">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-10">{t('Everything for your trip, in one place')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {features.map(({ icon: Icon, image, imageAlt, title, body }) => (
              <div key={title} className="rounded-2xl border border-gray-200 dark:border-[#2f4069] overflow-hidden bg-gray-50 dark:bg-[#0e1730] max-w-[320px] w-full mx-auto sm:max-w-none">
                <img
                  src={image}
                  alt={imageAlt}
                  className="w-full aspect-[4/5] object-contain"
                  loading="lazy"
                  width={720}
                  height={900}
                />
                <div className="p-5 sm:p-6">
                  <div className="w-11 h-11 rounded-xl bg-purple-100 dark:bg-[#2e2560] flex items-center justify-center mb-4">
                    <Icon className="w-6 h-6 text-purple-600 dark:text-purple-300" />
                  </div>
                  <h3 className="font-bold mb-2">{title}</h3>
                  <p className="text-sm text-gray-500 dark:text-[#97a6c9] leading-relaxed">{body}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="text-center text-sm text-gray-400 dark:text-[#7e8fb8] mt-8">
            {t('Plus shopping lists, booking info, weather, and Excel / JSON import and export.')}
          </p>
        </div>
      </section>

      {/* Demo trip preview — static fake data, no account needed */}
      <section className="max-w-6xl mx-auto px-4 py-12 sm:py-16">
        <h2 className="text-2xl sm:text-3xl font-bold text-center mb-3">{t('Try a demo trip')}</h2>
        <p className="text-gray-500 dark:text-[#97a6c9] text-center max-w-2xl mx-auto mb-8">
          {t('Tap through a sample itinerary — no account needed. This is a demo with made-up places.')}
        </p>
        <div className="max-w-xl mx-auto bg-white dark:bg-[#1a2748] rounded-2xl border border-gray-200 dark:border-[#2f4069] shadow-sm overflow-hidden">
          <div className="px-5 py-4 bg-gradient-to-br from-[#8bc2fa] via-[#b8bdfc] to-[#e0aefb] text-[#1e1b4b] dark:from-[#1d3a6e] dark:via-[#2c2a63] dark:to-[#4b2a6e] dark:text-[#eef2ff]">
            <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{t('Demo trip')}</p>
            <p className="font-bold text-lg">{t('Weekend Getaway')}</p>
          </div>
          <div className="flex gap-2 px-5 pt-4" role="tablist" aria-label={t('Demo trip')}>
            {demoDays.map((day, i) => (
              <button
                key={day.label}
                role="tab"
                aria-selected={demoDay === i}
                onClick={() => setDemoDay(i)}
                className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-colors ${
                  demoDay === i ? 'bg-[#6d5df6] text-white' : 'bg-gray-100 dark:bg-[#22315a] text-gray-600 dark:text-[#b4c0de] hover:bg-gray-200 dark:hover:bg-[#2a3a66]'
                }`}
              >
                {day.label}
              </button>
            ))}
          </div>
          <ol className="px-5 py-4 space-y-3">
            {demoDays[demoDay].items.map((item, i) => (
              <li key={item.name} className="flex items-center gap-3">
                <span className="w-7 h-7 rounded-full bg-purple-500 text-white text-sm font-bold flex items-center justify-center flex-shrink-0">
                  {i + 1}
                </span>
                <span className="text-sm text-gray-400 dark:text-[#7e8fb8] w-12 flex-shrink-0">{item.time}</span>
                <span className="font-medium flex-1 min-w-0 truncate">{item.name}</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${item.color}`}>
                  {item.category}
                </span>
              </li>
            ))}
          </ol>
          <div className="border-t border-gray-100 dark:border-[#26355c] px-5 py-4">
            <p className="text-sm font-bold mb-2.5">{t('Expenses, split fairly')}</p>
            <ul className="space-y-2">
              {demoExpenses.map((expense) => (
                <li key={expense.item} className="flex items-baseline gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">{expense.item}</span>
                  <span className="text-gray-400 dark:text-[#7e8fb8] text-xs flex-shrink-0">
                    {expense.paidBy} · {expense.split}
                  </span>
                  <span className="font-semibold flex-shrink-0">{expense.amount}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="text-center mt-8">
          <button
            onClick={onStartFree}
            className="px-5 py-2.5 sm:px-8 sm:py-3 bg-[#6d5df6] text-white text-sm sm:text-base font-bold rounded-full hover:bg-[#5a4ae0] transition-colors inline-flex items-center gap-2 whitespace-nowrap shadow-sm"
          >
            {t('Create your trip free')} <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-6xl mx-auto px-4 py-12 sm:py-16">
        <h2 className="text-2xl sm:text-3xl font-bold text-center mb-10">{t('How it works')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-4xl mx-auto">
          {steps.map((step, i) => (
            <div key={step.title} className="text-center px-2">
              <div className="w-10 h-10 mx-auto rounded-full bg-purple-500 text-white font-bold flex items-center justify-center mb-3">
                {i + 1}
              </div>
              <h3 className="font-bold mb-1.5 inline-flex items-center gap-1.5">
                {i === 2 && <Share2 className="w-4 h-4 text-purple-500 dark:text-purple-300" />}
                {step.title}
              </h3>
              <p className="text-sm text-gray-500 dark:text-[#97a6c9] leading-relaxed">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-white dark:bg-[#1a2748] border-t border-gray-200 dark:border-[#2f4069]">
        <div className="max-w-3xl mx-auto px-4 py-12 sm:py-16">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-8">{t('Frequently asked questions')}</h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => (
              <div key={faq.q} className="rounded-2xl border border-gray-200 dark:border-[#2f4069] bg-gray-50 dark:bg-[#0e1730] overflow-hidden">
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                  aria-controls={`faq-panel-${i}`}
                  className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left font-semibold"
                >
                  {faq.q}
                  <ChevronDown
                    className={`w-5 h-5 flex-shrink-0 text-purple-500 dark:text-purple-300 transition-transform ${openFaq === i ? 'rotate-180' : ''}`}
                  />
                </button>
                {openFaq === i && (
                  <p id={`faq-panel-${i}`} className="px-5 pb-4 text-sm text-gray-500 dark:text-[#97a6c9] leading-relaxed">
                    {faq.a}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section ref={finalCtaRef} className="bg-gradient-to-br from-[#8bc2fa] via-[#b8bdfc] to-[#e0aefb] text-[#1e1b4b] dark:from-[#1d3a6e] dark:via-[#2c2a63] dark:to-[#4b2a6e] dark:text-[#eef2ff]">
        <div className="max-w-6xl mx-auto px-4 py-14 text-center">
          <h2 className="text-2xl sm:text-3xl font-bold mb-3">{t('Ready to plan your next trip?')}</h2>
          <p className="text-[#1e1b4b]/75 dark:text-[#d3dbf0]/85 mb-8">{t('Create a free account and start your first itinerary in minutes.')}</p>
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            <button
              onClick={onStartFree}
              className="px-5 py-2.5 sm:px-8 sm:py-3 bg-[#6d5df6] text-white text-sm sm:text-base font-bold rounded-full hover:bg-[#5a4ae0] transition-colors inline-flex items-center gap-2 whitespace-nowrap shadow-sm"
            >
              {t('Start free')} <ArrowRight className="w-4 h-4" />
            </button>
            <ShareAppButton variant="cta" />
          </div>
          <p className="mt-5 text-sm text-[#1e1b4b]/70 dark:text-[#d3dbf0]/80">
            {t('Already have an account?')}{' '}
            <button onClick={onSignIn} className="underline font-semibold text-[#1e1b4b] dark:text-white hover:text-[#5a4ae0] dark:hover:text-purple-200">
              {t('Sign in')}
            </button>
          </p>
        </div>
      </section>

      {/* Sticky mobile CTA — hidden on sm+, and when final CTA is visible */}
      {!finalCtaVisible && (
        <div
          className="fixed bottom-0 inset-x-0 z-40 sm:hidden bg-white/95 dark:bg-[#141f3a]/95 backdrop-blur border-t border-gray-200 dark:border-[#2f4069] px-4 pt-3"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          <button
            onClick={onStartFree}
            className="w-full py-3 bg-[#6d5df6] text-white text-base font-bold rounded-full hover:bg-[#5a4ae0] transition-colors inline-flex items-center justify-center gap-2 shadow-sm"
          >
            {t('Start free')} <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
