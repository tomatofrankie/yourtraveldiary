import { useState, useEffect, useRef } from 'react';
import { X, Send, Bot, ChevronDown, Key, Plus, Check } from 'lucide-react';
import { Trip, ScheduleItem, Expense, ShoppingItem, TravelInfo } from '../types';
import { auth } from '../utils/firebase';
import { scheduleStorage, generateId, expenseStorage, shoppingStorage, travelInfoStorage } from '../utils/storage';
import { callAi, loadOwnKey, saveOwnKey, clearOwnKey, AiError } from '../utils/aiClient';
import { useTranslation } from '../utils/i18n';
import { useOnlineStatus } from '../utils/useOnlineStatus';

interface Message {
  role: 'user' | 'assistant';
  text: string;
  choices?: { label: string; tag: 'ADD' | 'ASK' | 'BOOK' }[];
}

interface ScheduleProposal {
  kind: 'activity';
  location: string;
  date: string;
  timeFrom: string;
  timeTo: string;
  category: ScheduleItem['category'];
  notes: string;
}
interface ExpenseProposal { kind:'expense'; item:string; price:string; currency:string; date:string; category:Expense['category']; whoPaid:string }
interface ShoppingProposal { kind:'shopping'; name:string; category:string; link:string }
interface InfoProposal { kind:'travel-info'; infoType:TravelInfo['type']; name:string; date:string; notes:string }
type Proposal = ScheduleProposal | ExpenseProposal | ShoppingProposal | InfoProposal;

const QUICK_ACTIONS = [
  'Suggest activities for my trip',
  'Fill gaps in my schedule',
  'Rainy-day ideas',
  'Check my spending',
  'What should I book in advance?',
];

function travellerNamesFor(trip: Trip): string[] {
  const names = new Set<string>();
  try {
    (JSON.parse(localStorage.getItem(`travellers_${trip.id}`) || '[]') as string[]).forEach(n => n && names.add(n));
    (JSON.parse(localStorage.getItem('tripplanner_expenses') || '[]') as Expense[])
      .filter(e => e.tripId === trip.id && e.whoPaid).forEach(e => names.add(e.whoPaid as string));
  } catch { /* ignore */ }
  return [...names];
}

interface AiAgentProps {
  currentTrip: Trip | null;
  onScheduleAdded?: () => void;
}

const CATEGORIES = ['food', 'shopping', 'hotel', 'transportation', 'attraction', 'other'] as const;


function buildSystemContext(trip: Trip): string {
  const schedules: ScheduleItem[] = JSON.parse(localStorage.getItem('tripplanner_schedules') || '[]')
    .filter((s: ScheduleItem) => s.tripId === trip.id);
  const expenses: Expense[] = JSON.parse(localStorage.getItem('tripplanner_expenses') || '[]')
    .filter((e: Expense) => e.tripId === trip.id);
  const shoppingData: ShoppingItem[] = JSON.parse(localStorage.getItem('tripplanner_shopping') || '[]')
    .filter((s: ShoppingItem) => s.tripId === trip.id);
  const infos: TravelInfo[] = JSON.parse(localStorage.getItem('tripplanner_travel_info') || '[]')
    .filter((i: TravelInfo) => i.tripId === trip.id);

  const destinations = trip.destinations?.length
    ? trip.destinations.map(d => `${d.name} (${d.startDate} to ${d.endDate})`).join(', ')
    : trip.destination;

  const scheduleText = schedules.length
    ? schedules.map(s => `  - ${s.date} ${s.timeFrom}${s.timeTo ? '–' + s.timeTo : ''}: ${s.location} [${s.category}]`).join('\n')
    : '  (none)';

  const expenseTotals = Object.entries(
    expenses.reduce((acc, e) => { acc[e.currency] = (acc[e.currency] || 0) + e.price; return acc; }, {} as Record<string, number>)
  ).map(([c, t]) => `${c} ${(t as number).toFixed(2)}`).join(', ');
  const expenseText = expenses.length
    ? expenses.map(e => `  - ${e.date}: ${e.item} — ${e.currency} ${e.price.toFixed(2)} [${e.category}]${e.whoPaid ? ` (paid by ${e.whoPaid})` : ''}`).join('\n')
      + `\n  Totals by currency: ${expenseTotals}`
    : '  (none)';

  const shoppingText = shoppingData.length
    ? shoppingData.map(s => `  - ${s.name}${s.link ? ' (' + s.link + ')' : ''}`).join('\n')
    : '(none)';

  const infoText = infos.length
    ? infos.map(i => `  - [${i.type}] ${i.name}${i.date ? ' on ' + i.date : ''}`).join('\n')
    : '  (none)';

  return `You are a helpful AI travel assistant for the trip planning app "Our Travel Diary".
Trip: ${trip.name} | Destinations: ${destinations} | Dates: ${trip.startDate} to ${trip.endDate}
Schedule:\n${scheduleText}
Expenses already saved in the app (these are the ONLY expenses that count):\n${expenseText}
Travel info:\n${infoText}

Shopping items:\n${shoppingText}

When giving suggestions, end your response with a CHOICES section. Each choice must be prefixed with one of:
- [ADD] — adds an activity, expense, shopping item, or travel info to the trip
- [BOOK] — opens a booking/reservation website for the user
- [ASK] — a follow-up question or analytical request

Format EXACTLY:
CHOICES:
1. [ADD] Visit the Eiffel Tower
2. [BOOK] Book a guided tour of the Louvre
3. [ASK] What is my total budget?

When the user selects an [ADD] choice, respond with ONLY a single JSON object, no other text:
Activity: {"type":"activity","location":"Name","date":"YYYY-MM-DD","timeFrom":"HH:MM","timeTo":"HH:MM","category":"food|shopping|hotel|transportation|attraction|other","notes":""}
Expense: {"type":"expense","item":"description","price":10.50,"currency":"USD","date":"YYYY-MM-DD","category":"food|shopping|hotel|transportation|attraction|other"}
For expenses always pick the most sensible category (meals/drinks/snacks = "food", tickets/entry = "attraction", fares/fuel/rental = "transportation", lodging = "hotel", purchases/souvenirs = "shopping"); only use "other" when nothing else fits — never default to "other".
Shopping: {"type":"shopping","name":"item name","category":"category","link":""}
Travel info: {"type":"travel-info","infoType":"hotel|flight|car-rental|restaurant","name":"name","date":"YYYY-MM-DD","notes":""}

When the user selects a [BOOK] choice, respond with ONLY a JSON object with a booking URL:
{"type":"booking","url":"https://...","name":"Place name"}

When the user selects an [ASK] choice, respond with a normal helpful text answer, NO JSON.
IMPORTANT formatting and accuracy rules:
- Do NOT use markdown tables. Use short plain lines or simple "- " bullet lists instead.
- Do NOT include any URLs or booking links in your reply text. Booking is handled by [BOOK] choice buttons, which open a maps search for the place; just name the place/website without a link.
- Anything you propose (activity, expense, shopping item, travel info) is NOT added until the user reviews and confirms it. If the user cancels a proposal, it was never added — never count it, mention it as saved, or include it in totals.
- For spending/budget questions, use ONLY the "Expenses already saved" data above (itemised list and totals). Never invent expenses and never include unconfirmed or cancelled proposals from the chat history.
ONLY ONE JSON object per response. Use dates within the trip range (${trip.startDate} to ${trip.endDate}). Answer in the same language the user writes in.`;
}

// Parse a CHOICES block out of an AI response. Tolerant of how the model
// actually formats it: numbered ("1. [ADD] foo"), bulleted ("- [ADD] foo",
// "* [BOOK] bar", "• [ASK] baz"), bare tagged lines ("[ADD] foo"), a bold
// heading ("**CHOICES:**"), a fullwidth colon ("CHOICES："), or untagged
// list lines inside the block. Raw CHOICES / [TAG] lines must never leak
// into the visible text.
export function parseChoices(text: string): { text: string; choices: { label: string; tag: 'ADD' | 'ASK' | 'BOOK' }[] } {
  const choices: { label: string; tag: 'ADD' | 'ASK' | 'BOOK' }[] = [];
  const kept: string[] = [];
  let inChoices = false;
  let blankAfterChoices = false;

  const headingRe = /^\s*(?:\*\*|__)?\s*CHOICES\s*(?:\*\*|__)?\s*[:：]?\s*(?:\*\*|__)?\s*$/i;
  const headingInlineRe = /^\s*(?:\*\*|__)?\s*CHOICES\s*(?:\*\*|__)?\s*[:：]\s*(.+)$/i;
  // Optional list marker, then a [TAG], then the label.
  const taggedLineRe = /^\s*(?:[-*•·]|\d+\s*[.)、])?\s*(?:\*\*|__)?\[(ADD|ASK|BOOK)\](?:\*\*|__)?\s*[:：]?\s*(.+?)\s*$/i;
  const plainListLineRe = /^\s*(?:[-*•·]|\d+\s*[.)、])\s+(.+?)\s*$/;

  const cleanLabel = (s: string) => s.replace(/^\*\*(.+)\*\*$/, '$1').replace(/^__(.+)__$/, '$1').trim();
  const addTagged = (raw: string): boolean => {
    const m = raw.match(taggedLineRe);
    if (!m) return false;
    const label = cleanLabel(m[2]);
    if (label) choices.push({ label, tag: m[1].toUpperCase() as 'ADD' | 'ASK' | 'BOOK' });
    return true;
  };

  for (const line of text.split('\n')) {
    const inline = line.match(headingInlineRe);
    if (headingRe.test(line) || inline) {
      inChoices = true;
      blankAfterChoices = false;
      // "CHOICES: - [ADD] foo" — first choice on the heading line itself.
      if (inline && !addTagged(inline[1])) {
        const plain = inline[1].match(plainListLineRe);
        if (plain) choices.push({ label: cleanLabel(plain[1]), tag: 'ASK' });
      }
      continue;
    }
    // A tagged choice line becomes a button wherever it appears (inside a
    // CHOICES block or stray), so [ADD]/[ASK]/[BOOK] never shows as text.
    if (addTagged(line)) {
      inChoices = true;
      continue;
    }
    if (inChoices) {
      if (!line.trim()) {
        if (choices.length) blankAfterChoices = true;
        continue;
      }
      // Untagged list lines inside the block are still choices (ASK).
      const plain = !blankAfterChoices && line.match(plainListLineRe);
      if (plain) {
        choices.push({ label: cleanLabel(plain[1]), tag: 'ASK' });
        continue;
      }
      inChoices = false; // ordinary prose after the block
    }
    kept.push(line);
  }

  const cleanText = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: cleanText, choices };
}

function renderSegment(segment: string, key: number) {
  const bold = segment.match(/^(?:\*\*|__)(.+)(?:\*\*|__)$/);
  if (bold) return <strong key={key}>{bold[1]}</strong>;
  const italic = segment.match(/^(?:\*|_)(.+)(?:\*|_)$/);
  if (italic) return <em key={key}>{italic[1]}</em>;
  const code = segment.match(/^`(.+)`$/);
  if (code) return <code key={key} className="bg-gray-200 dark:bg-[#2a3a66] rounded px-0.5">{code[1]}</code>;
  const link = segment.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
  if (link)
    return <a key={key} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-purple-600 dark:text-purple-300 underline break-all">{link[1]}</a>;
  const url = segment.match(/^(https?:\/\/[^\s]+?)([.,;:!?]*)$/);
  if (url)
    return (
      <span key={key}>
        <a href={url[1]} target="_blank" rel="noopener noreferrer" className="text-purple-600 dark:text-purple-300 underline break-all">{url[1]}</a>
        {url[2]}
      </span>
    );
  return segment;
}

export function renderText(text: string) {
  return text.split('\n').map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return null;
    // Markdown table separator row (|---|---|) — drop it.
    if (trimmed.includes('|') && trimmed.includes('-') && /^\|?[\s:|-]+\|?$/.test(trimmed)) return null;

    let content = trimmed;
    let isBullet = false;
    let isHeading = false;
    if (trimmed.startsWith('|')) {
      // Markdown table row -> readable "cell · cell" line.
      const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim()).filter(Boolean);
      if (!cells.length) return null;
      content = cells.join(' · ');
    } else {
      const heading = content.match(/^#{1,6}\s+(.*)$/);
      if (heading) { isHeading = true; content = heading[1]; }
      const bullet = content.match(/^(?:[-*•·]|\d+\s*[.)、])\s+(.*)$/);
      if (bullet) { isBullet = true; content = bullet[1]; }
    }

    const segments = content
      .split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w])|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`|https?:\/\/[^\s]+)/g)
      .filter(Boolean);
    return (
      <p key={i} className={`${isBullet ? 'pl-3' : ''} ${isHeading ? 'font-semibold' : ''} ${i > 0 ? 'mt-1' : ''}`}>
        {isBullet ? '• ' : ''}{segments.map((s, j) => renderSegment(s, j))}
      </p>
    );
  }).filter(Boolean);
}

export function AiAgent({ currentTrip, onScheduleAdded }: AiAgentProps) {
  const { t } = useTranslation();
  const online = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showKeySetup, setShowKeySetup] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const hasDragged = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragging.current = true;
    hasDragged.current = false;
    const btn = buttonRef.current!;
    const rect = btn.getBoundingClientRect();
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    btn.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragging.current) return;
    hasDragged.current = true;
    const x = Math.min(Math.max(e.clientX - dragOffset.current.x, 0), window.innerWidth - 56);
    const y = Math.min(Math.max(e.clientY - dragOffset.current.y, 0), window.innerHeight - 56);
    setPos({ x, y });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragging.current = false;
    if (!hasDragged.current) setOpen(o => !o);
  };

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        buttonRef.current && !buttonRef.current.contains(e.target as Node)
      ) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [open]);

  useEffect(() => {
    // Load the user's own key if they saved one (advanced). The chat works
    // without it via the server-side key.
    let cancelled = false;
    const load = async () => {
      const key = await loadOwnKey();
      if (!cancelled && key) setApiKey(key);
    };
    if (auth.currentUser) { void load(); return () => { cancelled = true; }; }
    const unsub = auth.onAuthStateChanged(user => { if (user) { unsub(); void load(); } });
    const timer = setTimeout(() => { unsub(); }, 5000);
    return () => { cancelled = true; clearTimeout(timer); unsub(); };
  }, []);

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, messages, proposal]);

  const saveKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    setApiKey(trimmed);
    setKeyInput('');
    setShowKeySetup(false);
    await saveOwnKey(trimmed);
  };

  const removeKey = async () => {
    setApiKey('');
    setKeyInput('');
    await clearOwnKey();
  };

  const send = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || loading || !currentTrip || !online) return;

    const userMsg: Message = { role: 'user', text: text.replace(/^\[(ADD|BOOK)\]\s*/i, '') };
    // Sending a new message discards any open proposal — record that it was
    // cancelled (in the visible chat and the history sent to the model) so
    // later answers never treat it as added.
    const history: Message[] = proposal
      ? [...messages, { role: 'assistant', text: t('Cancelled — nothing was added.') }]
      : messages;
    setMessages([...history, userMsg]);
    setInput('');
    setLoading(true);
    setError('');
    setProposal(null);

    try {
      const reply = await callAi(
        [{ role: 'system', content: buildSystemContext(currentTrip) },
         ...history.map(m => ({ role: m.role, content: m.text })),
         { role: 'user', content: text }],
        { ownKey: apiKey || null },
      );

      // Extract the first valid JSON object from the reply
      try {
        const jsonMatch = reply.match(/\{[^{}]*\}/);
        if (jsonMatch) {
          const obj = JSON.parse(jsonMatch[0]);

          if (obj.type === 'booking' && (obj.name || obj.url)) {
            // Never open a model-invented URL: search Maps for the place instead.
            const query = encodeURIComponent([obj.name, currentTrip.destination].filter(Boolean).join(' '));
            window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, '_blank', 'noopener,noreferrer');
            setMessages(prev => [...prev, { role: 'assistant', text: `Opening Google Maps search for ${obj.name || 'that place'} — book via the official listing there.` }]);
            return;
          }

          if (obj.type === 'activity' && obj.location && obj.date && obj.timeFrom) {
            setMessages(prev => [...prev, { role: 'assistant', text: 'Review and confirm to add to your schedule — nothing is added yet:' }]);
            setProposal({
              kind: 'activity',
              location: obj.location,
              date: obj.date,
              timeFrom: obj.timeFrom,
              timeTo: obj.timeTo || '',
              category: CATEGORIES.includes(obj.category) ? obj.category : 'attraction',
              notes: obj.notes || '',
            });
            return;
          }

          if (obj.type === 'expense' && obj.item && obj.price && obj.currency && currentTrip) {
            const travellers = travellerNamesFor(currentTrip);
            setMessages(prev => [...prev, { role: 'assistant', text: "Review and confirm to add this expense — check who paid. Nothing is added yet:" }]);
            setProposal({
              kind: 'expense', item: obj.item, price: String(obj.price), currency: obj.currency,
              date: obj.date || new Date().toISOString().slice(0, 10),
              category: CATEGORIES.includes(obj.category) ? obj.category : 'other',
              whoPaid: obj.whoPaid && travellers.includes(obj.whoPaid) ? obj.whoPaid : (travellers[0] || ''),
            });
            return;
          }

          if (obj.type === 'shopping' && obj.name && currentTrip) {
            setMessages(prev => [...prev, { role: 'assistant', text: "Review and confirm to add this shopping item — nothing is added yet:" }]);
            setProposal({ kind: 'shopping', name: obj.name, category: obj.category || '', link: obj.link || '' });
            return;
          }

          if (obj.type === 'travel-info' && obj.infoType && obj.name && currentTrip) {
            setMessages(prev => [...prev, { role: 'assistant', text: "Review and confirm to add this travel info — nothing is added yet:" }]);
            setProposal({ kind: 'travel-info', infoType: obj.infoType, name: obj.name, date: obj.date || '', notes: obj.notes || '' });
            return;
          }
        }
      } catch (e) {
        // fall back to regular handling below
      }

      const { text: cleanText, choices } = parseChoices(reply);
      setMessages(prev => [...prev, { role: 'assistant', text: cleanText, choices }]);
    } catch (e: any) {
      const msg = e.message || '';
      if (e instanceof AiError) {
        // Sign-in (401), daily quota (429), server-not-configured (503),
        // local-dev hint — all already user-friendly.
        setError(msg);
      } else if (msg.includes('Rate limit') || msg.includes('rate_limit') || msg.includes('TPM') || msg.includes('429')) {
        const seconds = msg.match(/try again in ([\d.]+)s/i)?.[1];
        setError(`Too many requests. Please wait${seconds ? ` ${Math.ceil(Number(seconds))} seconds` : ' a moment'} and try again.`);
      } else {
        setError(msg || 'Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const selectChoice = (label: string, tag: 'ADD' | 'ASK' | 'BOOK') => {
    if (tag === 'ADD') send(`[ADD] ${label}`);
    else if (tag === 'BOOK') send(`[BOOK] ${label}`);
    else send(label);
  };

  const confirmProposal = () => {
    if (!proposal || !currentTrip) return;
    let saved = '';
    if (proposal.kind === 'activity') {
      scheduleStorage.save({
        id: generateId(), tripId: currentTrip.id, date: proposal.date,
        timeFrom: proposal.timeFrom, timeTo: proposal.timeTo,
        location: proposal.location, category: proposal.category, notes: proposal.notes,
      });
      saved = `✓ "${proposal.location}" added to schedule!`;
    } else if (proposal.kind === 'expense') {
      const price = Number(proposal.price);
      if (!proposal.whoPaid.trim() || !Number.isFinite(price) || price < 0) return;
      expenseStorage.save({
        id: generateId(), tripId: currentTrip.id, date: proposal.date, item: proposal.item,
        currency: proposal.currency, price, category: proposal.category,
        whoPaid: proposal.whoPaid.trim(), settled: false, splitWith: 'all',
      });
      saved = `✓ Added expense: ${proposal.item} ${proposal.currency} ${price.toFixed(2)}`;
    } else if (proposal.kind === 'shopping') {
      shoppingStorage.save({
        id: generateId(), tripId: currentTrip.id, name: proposal.name,
        category: proposal.category, link: proposal.link, purchased: false,
      });
      saved = `✓ Added to shopping list: ${proposal.name}`;
    } else {
      travelInfoStorage.save({
        id: generateId(), tripId: currentTrip.id, type: proposal.infoType,
        name: proposal.name, date: proposal.date, notes: proposal.notes,
      });
      saved = `✓ Added travel info: [${proposal.infoType}] ${proposal.name}`;
    }
    setProposal(null);
    setSavedMsg(saved);
    setTimeout(() => setSavedMsg(''), 3000);
    // Persistent note in the chat history so the model knows this one WAS
    // added (unlike cancelled proposals).
    setMessages(prev => [...prev, { role: 'assistant', text: saved }]);
    if (onScheduleAdded) onScheduleAdded();
  };

  const cancelProposal = () => {
    setProposal(null);
    // Visible + in history, so later model turns know nothing was added.
    setMessages(prev => [...prev, { role: 'assistant', text: t('Cancelled — nothing was added.') }]);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  return (
    <>
      <button
        ref={buttonRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="fixed z-40 w-14 h-14 bg-purple-500 hover:bg-purple-600 text-white rounded-full shadow-lg flex items-center justify-center transition-colors touch-none select-none"
        style={pos ? { left: pos.x, top: pos.y, bottom: 'auto', right: 'auto' } : { bottom: '5rem', right: '1.5rem' }}
        title="AI Travel Assistant"
      >
        {open ? <ChevronDown className="w-6 h-6" /> : <Bot className="w-6 h-6" />}
      </button>

      {open && (
        <div
          ref={panelRef}
          className="fixed z-40 w-80 sm:w-96 bg-white dark:bg-[#1a2748] rounded-2xl shadow-2xl border border-gray-200 dark:border-[#2f4069] flex flex-col overflow-hidden"
          style={{
            maxHeight: '70vh',
            ...(pos
              ? { left: Math.min(pos.x, window.innerWidth - 384), top: Math.max(pos.y - 420, 8), bottom: 'auto', right: 'auto' }
              : { bottom: '9rem', right: '1.5rem' })
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-purple-500 text-white">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5" />
              <span className="font-semibold text-sm">AI Travel Assistant</span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setShowKeySetup(s => !s)} title="API Key" className="hover:bg-purple-400 rounded p-1 transition-colors">
                <Key className="w-4 h-4" />
              </button>
              <button onClick={() => setOpen(false)} className="hover:bg-purple-400 rounded p-1 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* API key setup */}
          {showKeySetup && (
            <div className="px-4 py-3 bg-purple-50 dark:bg-[#241d4d] border-b border-purple-100 dark:border-purple-400/25">
              <p className="text-xs text-gray-600 dark:text-[#b4c0de] mb-2">
                {t('The AI assistant works out of the box. Optionally, use your own')} <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-purple-600 dark:text-purple-300 underline">Groq API key</a> {t('(advanced, unlimited use, synced to your account)')}:
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={keyInput}
                  onChange={e => setKeyInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && saveKey()}
                  placeholder="gsk_..."
                  className="flex-1 px-2 py-1 text-xs border border-gray-300 dark:border-[#3a4f7d] rounded focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                />
                <button onClick={saveKey} className="px-3 py-1 bg-purple-500 text-white text-xs rounded hover:bg-purple-600 transition-colors">Save</button>
              </div>
              {apiKey ? (
                <p className="text-xs text-green-600 dark:text-green-300 mt-1">✓ {t('Using your own key')}{' '}
                  <button onClick={removeKey} className="text-purple-600 dark:text-purple-300 underline">{t('Remove and use the default')}</button>
                </p>
              ) : (
                <p className="text-xs text-gray-500 dark:text-[#97a6c9] mt-1">{t('Currently using the built-in AI (daily limit applies).')}</p>
              )}
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm">
            {messages.length === 0 && (
              <div className="text-center text-gray-400 dark:text-[#7e8fb8] py-6">
                <Bot className="w-10 h-10 mx-auto mb-2 text-purple-200" />
                <p className="text-xs">
                  {currentTrip ? `Ask me for activity suggestions for your trip!` : 'Select a trip to get started.'}
                </p>
                {currentTrip && (
                  <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                    {QUICK_ACTIONS.map(action => (
                      <button
                        key={action}
                        onClick={() => send(t(action))}
                        disabled={loading || !online}
                        className="px-3 py-1.5 bg-purple-50 dark:bg-[#241d4d] hover:bg-purple-100 dark:hover:bg-[#2e2560] border border-purple-200 dark:border-purple-400/35 rounded-full text-xs text-purple-700 dark:text-purple-300 font-medium transition-colors disabled:opacity-50"
                      >
                        {t(action)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {messages.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-purple-500 text-white rounded-br-sm'
                    : 'bg-gray-100 dark:bg-[#22315a] text-gray-800 dark:text-[#e6ebfb] rounded-bl-sm'
                }`}>
                  {m.role === 'assistant' ? renderText(m.text) : m.text}
                </div>
                {/* Choice buttons */}
                {m.choices && m.choices.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1.5 w-full max-w-[85%]">
                    {m.choices.map((choice, ci) => (
                      <button
                        key={ci}
                        onClick={() => selectChoice(choice.label, choice.tag)}
                        disabled={loading || !online}
                        className="flex items-center gap-2 px-3 py-2 bg-purple-50 dark:bg-[#241d4d] hover:bg-purple-100 dark:hover:bg-[#2e2560] border border-purple-200 dark:border-purple-400/35 rounded-xl text-xs text-purple-700 dark:text-purple-300 font-medium text-left transition-colors disabled:opacity-50"
                      >
                        {choice.tag === 'ADD' && <Plus className="w-3.5 h-3.5 flex-shrink-0" />}
                        <span className="text-[10px] font-bold bg-purple-200 dark:bg-[#3a2f78] text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded flex-shrink-0">{choice.tag}</span>
                        {choice.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {/* Proposal card — confirm before anything is saved */}
            {proposal && (
              <div className="bg-purple-50 dark:bg-[#241d4d] border border-purple-200 dark:border-purple-400/35 rounded-xl p-3 space-y-2">
                <p className="text-xs font-semibold text-purple-700 dark:text-purple-300">
                  {proposal.kind === 'activity' ? t('Add to Schedule')
                    : proposal.kind === 'expense' ? t('Add Expense')
                    : proposal.kind === 'shopping' ? t('Add to Shopping List')
                    : t('Add Travel Info')}
                </p>
                <div className="space-y-1.5">
                  {proposal.kind === 'activity' && (<>
                    <input type="text" value={proposal.location} onChange={e => setProposal({ ...proposal, location: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Location" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input type="date" value={proposal.date} onChange={e => setProposal({ ...proposal, date: e.target.value })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" />
                      <select value={proposal.category} onChange={e => setProposal({ ...proposal, category: e.target.value as ScheduleItem['category'] })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400">
                        {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input type="time" value={proposal.timeFrom} onChange={e => setProposal({ ...proposal, timeFrom: e.target.value })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" />
                      <input type="time" value={proposal.timeTo} onChange={e => setProposal({ ...proposal, timeTo: e.target.value })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" />
                    </div>
                    <input type="text" value={proposal.notes} onChange={e => setProposal({ ...proposal, notes: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Notes (optional)" />
                  </>)}
                  {proposal.kind === 'expense' && (<>
                    <input type="text" value={proposal.item} onChange={e => setProposal({ ...proposal, item: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Item" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input type="number" min="0" step="any" value={proposal.price} onChange={e => setProposal({ ...proposal, price: e.target.value })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Price" />
                      <input type="text" value={proposal.currency} onChange={e => setProposal({ ...proposal, currency: e.target.value.toUpperCase() })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Currency" />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input type="date" value={proposal.date} onChange={e => setProposal({ ...proposal, date: e.target.value })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" />
                      <select value={proposal.category} onChange={e => setProposal({ ...proposal, category: e.target.value as Expense['category'] })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400">
                        {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <label className="block text-[11px] text-purple-700 dark:text-purple-300">{t('Who Paid')}
                      <input type="text" list="ai-travellers" value={proposal.whoPaid} onChange={e => setProposal({ ...proposal, whoPaid: e.target.value })} className="mt-0.5 w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder={t('Who paid?')} />
                      <datalist id="ai-travellers">
                        {currentTrip && travellerNamesFor(currentTrip).map(n => <option key={n} value={n} />)}
                      </datalist>
                    </label>
                    {!proposal.whoPaid.trim() && <p className="text-[11px] text-red-500 dark:text-red-400">{t('Please enter who paid before adding.')}</p>}
                  </>)}
                  {proposal.kind === 'shopping' && (<>
                    <input type="text" value={proposal.name} onChange={e => setProposal({ ...proposal, name: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Item name" />
                    <input type="text" value={proposal.category} onChange={e => setProposal({ ...proposal, category: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Category (optional)" />
                    <input type="text" value={proposal.link} onChange={e => setProposal({ ...proposal, link: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Link (optional)" />
                  </>)}
                  {proposal.kind === 'travel-info' && (<>
                    <input type="text" value={proposal.name} onChange={e => setProposal({ ...proposal, name: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Name" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select value={proposal.infoType} onChange={e => setProposal({ ...proposal, infoType: e.target.value as TravelInfo['type'] })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400">
                        {(['hotel','flight','car-rental','restaurant'] as const).map(x => <option key={x} value={x}>{x}</option>)}
                      </select>
                      <input type="date" value={proposal.date} onChange={e => setProposal({ ...proposal, date: e.target.value })} className="px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" />
                    </div>
                    <input type="text" value={proposal.notes} onChange={e => setProposal({ ...proposal, notes: e.target.value })} className="w-full px-2 py-1 text-xs border border-purple-200 dark:border-purple-400/35 rounded-lg focus:ring-1 focus:ring-purple-400" placeholder="Notes (optional)" />
                  </>)}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={confirmProposal}
                    disabled={proposal.kind === 'expense' && (!proposal.whoPaid.trim() || !(Number(proposal.price) >= 0))}
                    className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 bg-purple-500 text-white text-xs rounded-lg hover:bg-purple-600 transition-colors disabled:opacity-40"
                  >
                    <Check className="w-3.5 h-3.5" /> {t('Confirm')}
                  </button>
                  <button onClick={cancelProposal} className="px-3 py-1.5 bg-gray-200 dark:bg-[#2a3a66] text-gray-600 dark:text-[#b4c0de] text-xs rounded-lg hover:bg-gray-300 dark:hover:bg-[#35497c] transition-colors">
                    {t('Cancel')}
                  </button>
                </div>
              </div>
            )}

            {savedMsg && (
              <p className="text-xs text-green-600 dark:text-green-300 text-center font-medium">{savedMsg}</p>
            )}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-gray-100 dark:bg-[#22315a] rounded-2xl rounded-bl-sm px-3 py-2 text-xs text-gray-500 dark:text-[#97a6c9]">
                  <span className="animate-pulse">Thinking…</span>
                </div>
              </div>
            )}
            {error && <p className="text-xs text-red-500 dark:text-red-400 text-center">{error}</p>}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="px-3 py-3 border-t border-gray-100 dark:border-[#26355c] flex gap-2 items-end">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={!online ? t('You are offline') : currentTrip ? 'Ask for suggestions...' : 'Select a trip first'}
              disabled={!currentTrip || loading || !online}
              className="flex-1 resize-none px-3 py-2 text-xs border border-gray-300 dark:border-[#3a4f7d] rounded-xl focus:ring-2 focus:ring-purple-400 focus:border-transparent disabled:bg-gray-50 dark:disabled:bg-[#0e1730] disabled:text-gray-400 dark:disabled:text-[#7e8fb8]"
              style={{ maxHeight: '80px' }}
            />
            <button
              onClick={() => send()}
              disabled={!input.trim() || loading || !currentTrip || !online}
              title={!online ? t('You are offline') : undefined}
              className="p-2 bg-purple-500 text-white rounded-xl hover:bg-purple-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex-shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
