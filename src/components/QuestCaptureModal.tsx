import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  CheckSquare,
  ClipboardPaste,
  Copy,
  Download,
  FileWarning,
  Flag,
  ImagePlus,
  Inbox,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  Radio,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  DayOfWeek,
  LessonSlot,
  MessageConvertDraft,
  SchoolMessage,
} from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate } from '../utils/packingEngine';
import {
  analyzeMessageLinks,
  buildOwnAiCapturePrompt,
  type CapturePromptKind,
} from '../utils/messageLinker';

export type QuestCaptureTab = 'chat-drop' | 'class-capture';
export type ClassCaptureMode = 'snippet' | 'live' | 'whiteboard';

interface QuestCaptureModalProps {
  open: boolean;
  initialTab?: QuestCaptureTab;
  initialChatSource?: 'messenger' | 'discord';
  initialClassMode?: ClassCaptureMode;
  timetable: LessonSlot[];
  todayYmd: string;
  lang: AppLanguage;
  onClose: () => void;
  onSaveToInbox: (msg: Omit<SchoolMessage, 'id' | 'source'>) => void;
  onConvertToQuest: (draft: MessageConvertDraft) => void;
  onOpenAiPastePopup: (targetMessageIds?: string[]) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function detectCurrentOrNextSubject(timetable: LessonSlot[]): string {
  if (timetable.length === 0) return '';
  const now = new Date();
  const jsDay = now.getDay(); // 0 Sun .. 6 Sat
  const dayOfWeek = (jsDay >= 1 && jsDay <= 5 ? jsDay : 1) as DayOfWeek;
  const nowHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const todayLessons = timetable
    .filter((l) => l.dayOfWeek === dayOfWeek && !l.isCancelled)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  if (todayLessons.length === 0) {
    return timetable[0]?.subject || '';
  }

  const active = todayLessons.find((l) => l.startTime <= nowHm && nowHm <= l.endTime);
  if (active) return active.subject;

  const upcoming = todayLessons.find((l) => l.startTime >= nowHm);
  if (upcoming) return upcoming.subject;

  return todayLessons[todayLessons.length - 1].subject;
}

function formatElapsedSeconds(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QuestCaptureModal({
  open,
  initialTab = 'chat-drop',
  initialChatSource = 'messenger',
  initialClassMode = 'snippet',
  timetable,
  todayYmd,
  lang,
  onClose,
  onSaveToInbox,
  onConvertToQuest,
  onOpenAiPastePopup,
}: QuestCaptureModalProps) {
  const [activeTab, setActiveTab] = useState<QuestCaptureTab>(initialTab);
  const [chatSource, setChatSource] = useState<'messenger' | 'discord'>(initialChatSource);
  const [chatChannelLabel, setChatChannelLabel] = useState('');
  const [chatText, setChatText] = useState('');
  const [chatImageFile, setChatImageFile] = useState<File | null>(null);
  const [chatImageUrl, setChatImageUrl] = useState<string | null>(null);

  const [classMode, setClassMode] = useState<ClassCaptureMode>(initialClassMode);
  const [selectedSubject, setSelectedSubject] = useState('');
  const [voiceText, setVoiceText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const [speechError, setSpeechError] = useState<string | null>(null);

  const [boardFile, setBoardFile] = useState<File | null>(null);
  const [boardPreviewUrl, setBoardPreviewUrl] = useState<string | null>(null);
  const [boardNote, setBoardNote] = useState('');

  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const shouldAutoRestartRef = useRef(false);
  const liveStartTimestampRef = useRef<number>(0);

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  const timetableSubjects = useMemo(
    () => Array.from(new Set(timetable.map((l) => l.subject.trim()).filter(Boolean))),
    [timetable],
  );

  // Sync initial props when modal opens
  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setChatSource(initialChatSource);
    setClassMode(initialClassMode);
    setSelectedSubject((prev) => prev || detectCurrentOrNextSubject(timetable));
    setCopyFeedback('idle');
    setSavedBanner(null);
    setSpeechError(null);
  }, [open, initialTab, initialChatSource, initialClassMode, timetable]);

  // Stop speech recognition cleanly when closing modal or switching tabs/modes
  const stopListening = () => {
    shouldAutoRestartRef.current = false;
    setIsListening(false);
    setLivePaused(false);
    setInterimText('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopListening();
    }
    return () => {
      stopListening();
    };
  }, [open]);

  // Revoke object URLs on unmount or image replacement
  useEffect(() => {
    return () => {
      if (chatImageUrl) URL.revokeObjectURL(chatImageUrl);
    };
  }, [chatImageUrl]);

  useEffect(() => {
    return () => {
      if (boardPreviewUrl) URL.revokeObjectURL(boardPreviewUrl);
    };
  }, [boardPreviewUrl]);

  // Live transcript elapsed timer
  useEffect(() => {
    if (!isListening || classMode !== 'live' || livePaused) return;
    const id = window.setInterval(() => {
      setLiveElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isListening, classMode, livePaused]);

  const startListening = (continuous: boolean) => {
    setSpeechError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError(
        tr(
          lang,
          'Ta przeglądarka nie obsługuje rozpoznawania mowy (użyj Chrome, Edge lub Safari, albo wpisz notatkę ręcznie).',
          'This browser does not support Web Speech recognition (use Chrome, Edge, or Safari, or type your note below).',
        ),
      );
      return;
    }

    stopListening();
    const rec = new Ctor();
    rec.lang = lang === 'pl' ? 'pl-PL' : 'en-US';
    rec.continuous = continuous;
    rec.interimResults = true;
    shouldAutoRestartRef.current = continuous;
    if (continuous && liveElapsedSec === 0) {
      liveStartTimestampRef.current = Date.now();
    }

    rec.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += `${piece.trim()} `;
        } else {
          interimChunk += piece;
        }
      }
      if (finalChunk.trim()) {
        setVoiceText((prev) => {
          const prefix = prev.trim() ? `${prev.trim()}${continuous ? '\n' : ' '}` : '';
          return `${prefix}${finalChunk.trim()}`;
        });
      }
      setInterimText(interimChunk);
    };

    rec.onerror = (event) => {
      if (event.error === 'no-speech' && shouldAutoRestartRef.current) {
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setSpeechError(
          tr(
            lang,
            'Brak dostępu do mikrofonu. Zezwól przeglądarce na mikrofon lub wpisz notatkę ręcznie.',
            'Microphone access was denied. Allow mic permission in your browser or type your note manually.',
          ),
        );
        stopListening();
        return;
      }
      if (event.error !== 'aborted') {
        setSpeechError(
          tr(
            lang,
            `Rozpoznawanie mowy zatrzymane (${event.error}). Możesz wznowić lub edytować tekst.`,
            `Speech recognition stopped (${event.error}). You can resume or edit the text.`,
          ),
        );
      }
    };

    rec.onend = () => {
      setInterimText('');
      if (shouldAutoRestartRef.current) {
        try {
          rec.start();
          return;
        } catch {
          // Fall through and mark stopped
        }
      }
      setIsListening(false);
    };

    try {
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
      setLivePaused(false);
    } catch {
      setSpeechError(
        tr(
          lang,
          'Nie udało się uruchomić mikrofonu. Spróbuj ponownie.',
          'Could not start the microphone. Please try again.',
        ),
      );
      stopListening();
    }
  };

  const handleToggleLivePause = () => {
    if (!isListening) {
      startListening(true);
      return;
    }
    if (livePaused) {
      startListening(true);
    } else {
      shouldAutoRestartRef.current = false;
      setLivePaused(true);
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      setIsListening(false);
    }
  };

  const handlePinMoment = () => {
    const stamp = formatElapsedSeconds(liveElapsedSec);
    const marker = lang === 'pl' ? `\n[WAŻNE ${stamp}] ` : `\n[PIN ${stamp}] `;
    setVoiceText((prev) => `${prev.trimEnd()}${marker}`);
  };

  const handleChatImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (chatImageUrl) URL.revokeObjectURL(chatImageUrl);
    setChatImageFile(file);
    setChatImageUrl(URL.createObjectURL(file));
    e.target.value = '';
  };

  const handleBoardImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (boardPreviewUrl) URL.revokeObjectURL(boardPreviewUrl);
    setBoardFile(file);
    setBoardPreviewUrl(URL.createObjectURL(file));
    e.target.value = '';
  };

  const handlePasteChatClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setChatText((prev) => (prev.trim() ? `${prev.trim()}\n\n${clip.trim()}` : clip.trim()));
      }
    } catch {
      // Browser blocked clipboard read — user can paste manually
    }
  };

  const handleShareOrDownloadPhoto = async (file: File | null, fallbackName: string) => {
    if (!file) return;
    const nav = navigator as Navigator & {
      canShare?: (data: { files: File[] }) => boolean;
      share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
    };
    try {
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({
          files: [file],
          title: tr(lang, 'Zdjęcie tablicy — DayBell', 'Whiteboard Photo — DayBell'),
        });
        return;
      }
    } catch {
      // Fall back to direct download
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name || fallbackName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Current active text & metadata for deterministic link preview & Own-AI prompt
  const currentRawText =
    activeTab === 'chat-drop'
      ? chatText
      : classMode === 'whiteboard'
        ? boardNote
        : `${voiceText}${interimText ? ` ${interimText}` : ''}`.trim();

  const currentHasImage =
    activeTab === 'chat-drop' ? Boolean(chatImageFile) : classMode === 'whiteboard' && Boolean(boardFile);

  const canCopyForAi = currentRawText.trim().length > 0 || currentHasImage;

  const detectedLinks = useMemo(() => {
    if (!currentRawText.trim()) return null;
    const synthetic: SchoolMessage = {
      id: 'preview',
      kind: 'message',
      title: selectedSubject || chatChannelLabel || '',
      author: '',
      date: todayYmd,
      body: currentRawText,
      source: 'manual',
    };
    return analyzeMessageLinks(synthetic, timetableSubjects, todayYmd);
  }, [currentRawText, selectedSubject, chatChannelLabel, todayYmd, timetableSubjects]);

  const handleCopyPromptForOwnAi = async () => {
    if (!canCopyForAi) return;
    let captureKind: CapturePromptKind = 'messenger';
    if (activeTab === 'chat-drop') {
      captureKind = chatSource;
    } else if (classMode === 'snippet') {
      captureKind = 'voice-snippet';
    } else if (classMode === 'live') {
      captureKind = 'live-transcript';
    } else {
      captureKind = 'whiteboard-photo';
    }

    const promptText = buildOwnAiCapturePrompt({
      captureKind,
      rawText: currentRawText,
      subjectHint: activeTab === 'class-capture' ? selectedSubject || undefined : undefined,
      channelLabel:
        activeTab === 'chat-drop'
          ? chatChannelLabel.trim() || (chatSource === 'discord' ? 'Discord' : 'Messenger')
          : selectedSubject || undefined,
      hasAttachedImage: currentHasImage,
      timetableSubjects,
      todayYmd,
      lang,
    });

    try {
      await navigator.clipboard.writeText(promptText);
      setCopyFeedback('copied');
      setTimeout(() => setCopyFeedback('idle'), 2800);
    } catch {
      setCopyFeedback('error');
      setTimeout(() => setCopyFeedback('idle'), 2800);
    }
  };

  const handleSaveCaptureToInbox = () => {
    const trimmed = currentRawText.trim();
    if (!trimmed && !currentHasImage) return;

    const nowHm = new Date().toLocaleTimeString(lang === 'pl' ? 'pl-PL' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });

    if (activeTab === 'chat-drop') {
      const firstLine = trimmed.split('\n').find((l) => l.trim()) || tr(lang, 'Zrzut z czatu klasy', 'Class chat capture');
      onSaveToInbox({
        kind: 'message',
        title: firstLine.trim().slice(0, 100),
        author:
          chatSource === 'discord'
            ? tr(lang, 'Czat Discord', 'Discord Chat')
            : tr(lang, 'Grupa Messenger', 'Messenger Group'),
        date: `${todayYmd} ${nowHm}`,
        body:
          trimmed ||
          tr(
            lang,
            'Zrzut ekranu z czatu klasy (użyj własnego AI, aby wyciągnąć zadania).',
            'Class chat screenshot captured (use your own AI to extract quests).',
          ),
        unread: true,
        channel: chatSource,
        channelDetail: chatChannelLabel.trim() || (chatSource === 'discord' ? 'Discord' : 'Messenger'),
      });
      setSavedBanner(
        tr(
          lang,
          'Zapisano w Skrzynce! Możesz teraz skopiować wszystkie nowe wiadomości dla AI.',
          'Saved to Inbox! It is now included in your unread Own-AI catch-up batch.',
        ),
      );
      return;
    }

    const isBoard = classMode === 'whiteboard';
    const subj = selectedSubject || tr(lang, 'Lekcja', 'Class');
    const titlePrefix = isBoard
      ? tr(lang, `Tablica — ${subj}`, `Whiteboard — ${subj}`)
      : classMode === 'live'
        ? tr(lang, `Transkrypcja — ${subj}`, `Transcript — ${subj}`)
        : tr(lang, `Notatka głosowa — ${subj}`, `Voice Note — ${subj}`);
    const firstSentence = trimmed.split('\n').find((l) => l.trim());
    const finalTitle =
      firstSentence && !isBoard
        ? `${subj}: ${firstSentence.trim().slice(0, 85)}`
        : titlePrefix;

    onSaveToInbox({
      kind: 'announcement',
      title: finalTitle.slice(0, 110),
      author: tr(lang, 'Przechwycone na lekcji', 'Captured in Class'),
      date: `${todayYmd} ${nowHm}`,
      body:
        trimmed ||
        tr(
          lang,
          `Zdjęcie tablicy (${boardFile?.name || 'zdjęcie'}). Skopiuj prompt i wklej ze zdjęciem do własnego AI.`,
          `Whiteboard photo (${boardFile?.name || 'photo'}). Copy prompt and attach the photo in your own AI.`,
        ),
      unread: true,
      channel: isBoard ? 'whiteboard' : 'voice',
      channelDetail: `${subj} · ${nowHm}`,
    });
    setSavedBanner(
      tr(
        lang,
        'Zapisano notatkę w Skrzynce!',
        'Saved capture to your Inbox!',
      ),
    );
  };

  const handleQuickConvert = (kind: 'homework' | 'exam' | 'task') => {
    const trimmed = currentRawText.trim();
    if (!trimmed) return;
    const firstLine = trimmed.split('\n').find((l) => l.trim()) || trimmed;
    onConvertToQuest({
      kind,
      title: firstLine.trim().slice(0, 110),
      subject:
        (activeTab === 'class-capture' && selectedSubject) ||
        detectedLinks?.primarySubject ||
        undefined,
      date: detectedLinks?.primaryDate || todayYmd,
      notes: trimmed.slice(0, 260),
    });
    stopListening();
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-950/65 dark:bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quest-capture-title"
    >
      <div
        className="fixed inset-0"
        onClick={() => {
          stopListening();
          onClose();
        }}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-h-[93dvh] sm:max-h-[88dvh] sm:max-w-3xl bg-white dark:bg-zinc-900 sm:border sm:border-slate-200 dark:sm:border-zinc-800 rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="quest-capture-title"
              className="text-base font-bold text-slate-900 dark:text-zinc-50 truncate"
            >
              {tr(lang, 'Przechwytywanie zadań (Radar)', 'Quest Capture Hub')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
              {tr(
                lang,
                'Messenger, Discord, głos z lekcji lub zdjęcie tablicy → 100% darmowy skrót przez własne AI',
                'Messenger, Discord, in-class voice, or whiteboard photo → 100% free Own-AI workflow',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopListening();
              onClose();
            }}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Top Mode Tabs */}
        <div className="px-5 pt-3.5 pb-2 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl">
            <button
              type="button"
              onClick={() => {
                stopListening();
                setActiveTab('chat-drop');
                setSavedBanner(null);
              }}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                activeTab === 'chat-drop'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {tr(lang, 'Czat (Messenger / Discord)', 'Chat Drop (Messenger / Discord)')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('class-capture');
                setSavedBanner(null);
              }}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                activeTab === 'class-capture'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              {tr(lang, 'Na lekcji (Głos i tablica)', 'In-Class (Voice & Board)')}
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-3 space-y-4">
          {activeTab === 'chat-drop' ? (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4">
              {/* Left: Paste Conversation */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl">
                    {(['messenger', 'discord'] as const).map((src) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setChatSource(src)}
                        className={`px-3 min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                          chatSource === src
                            ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {src === 'messenger' ? 'Messenger' : 'Discord'}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    value={chatChannelLabel}
                    onChange={(e) => setChatChannelLabel(e.target.value)}
                    placeholder={
                      chatSource === 'discord'
                        ? tr(lang, 'Kanał (np. #sprawdziany)', 'Channel (e.g. #exams)')
                        : tr(lang, 'Grupa (np. Klasa 2B)', 'Group name (e.g. Class 2B)')
                    }
                    className="flex-1 min-w-[160px] min-h-[40px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                      {tr(lang, 'Wklej wiadomości z czatu klasy', 'Paste class group messages')}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePasteChatClipboard()}
                        className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg"
                      >
                        <ClipboardPaste className="h-3.5 w-3.5" />
                        {tr(lang, 'Wklej', 'Paste')}
                      </button>
                      {chatText && (
                        <button
                          type="button"
                          onClick={() => setChatText('')}
                          className="inline-flex items-center gap-1 px-2 min-h-[32px] text-xs text-slate-500 hover:text-rose-600 rounded-lg"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={7}
                    value={chatText}
                    onChange={(e) => {
                      setChatText(e.target.value);
                      if (savedBanner) setSavedBanner(null);
                    }}
                    placeholder={tr(
                      lang,
                      'Zaznacz i skopiuj ostatnie wiadomości z Messengera lub Discorda (nawet ze spamem — Twoje AI odfiltruje żarty i wyciągnie tylko sprawdziany, zadania domowe i zmiany)...',
                      'Copy-paste recent messages from Messenger or Discord (even with chatter — your own AI filters out jokes and extracts only real homework, exams, and updates)...',
                    )}
                    className="w-full p-3.5 text-xs sm:text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500 leading-relaxed"
                  />
                </div>
              </div>

              {/* Right: Optional Screenshot Attachment + How It Works */}
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                    {tr(lang, 'Zrzut ekranu czatu (opcjonalnie)', 'Chat screenshot (optional)')}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                    {tr(
                      lang,
                      'Zamiast kopiować tekst, możesz dołączyć screena — prompt dla AI automatycznie doda instrukcję odczytu ze zdjęcia.',
                      'Instead of copying text, attach a chat screenshot — the copied AI prompt automatically tells your AI to read the image.',
                    )}
                  </p>

                  {chatImageUrl ? (
                    <div className="space-y-2">
                      <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900">
                        <img
                          src={chatImageUrl}
                          alt={tr(lang, 'Podgląd zrzutu czatu', 'Chat screenshot preview')}
                          className="w-full h-32 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(chatImageUrl);
                            setChatImageUrl(null);
                            setChatImageFile(null);
                          }}
                          aria-label={tr(lang, 'Usuń zdjęcie', 'Remove image')}
                          className="absolute top-1.5 right-1.5 h-8 w-8 rounded-lg bg-slate-950/75 text-white inline-flex items-center justify-center hover:bg-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                        {chatImageFile?.name}
                      </div>
                    </div>
                  ) : (
                    <label className="w-full min-h-[44px] px-3 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 hover:border-blue-500 text-xs font-semibold text-slate-700 dark:text-zinc-300 flex items-center justify-center gap-2 cursor-pointer transition-colors">
                      <ImagePlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <span>{tr(lang, 'Dodaj screena', 'Attach Screenshot')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleChatImageChange}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>

                <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed space-y-1">
                  <div className="font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Jak to działa ($0):', 'How it works ($0):')}
                  </div>
                  <div>1. {tr(lang, 'Skopiuj prompt poniżej.', 'Copy the prompt below.')}</div>
                  <div>2. {tr(lang, 'Wklej do ChatGPT / Gemini / Claude (+ zdjęcie, jeśli dodane).', 'Paste into ChatGPT / Gemini / Claude (+ image if attached).')}</div>
                  <div>3. {tr(lang, 'Kliknij „Wklej wynik AI” — wyskoczy skrót i lista do kalendarza.', 'Tap "Paste AI Result" for the TL;DR popup & calendar sync.')}</div>
                </div>
              </div>
            </div>
          ) : (
            /* Tab 2: In-Class Voice & Whiteboard Capture */
            <div className="space-y-4">
              {/* Sub-mode Switcher + Subject Picker */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto no-scrollbar">
                  {(
                    [
                      ['snippet', tr(lang, 'Szybki głos', 'Quick Voice'), Mic],
                      ['live', tr(lang, 'Transkrypcja na żywo', 'Live Transcript'), Radio],
                      ['whiteboard', tr(lang, 'Zdjęcie tablicy', 'Whiteboard Snap'), Camera],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (isListening) stopListening();
                        setClassMode(id);
                        setSpeechError(null);
                        setSavedBanner(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        classMode === id
                          ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                    {tr(lang, 'Przedmiot:', 'Subject:')}
                  </label>
                  <select
                    value={selectedSubject}
                    onChange={(e) => setSelectedSubject(e.target.value)}
                    className="min-h-[40px] px-3 text-xs font-medium bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                  >
                    <option value="">{tr(lang, 'Automatycznie / Ogólne', 'Auto / General')}</option>
                    {timetableSubjects.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {classMode === 'whiteboard' ? (
                /* Whiteboard / Worksheet Photo Snap Mode */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2.5">
                    {boardPreviewUrl ? (
                      <div className="space-y-2">
                        <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950">
                          <img
                            src={boardPreviewUrl}
                            alt={tr(lang, 'Zdjęcie tablicy', 'Whiteboard photo')}
                            className="w-full max-h-56 object-contain bg-slate-950/5 dark:bg-black/40"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              URL.revokeObjectURL(boardPreviewUrl);
                              setBoardPreviewUrl(null);
                              setBoardFile(null);
                            }}
                            aria-label={tr(lang, 'Usuń zdjęcie', 'Remove photo')}
                            className="absolute top-2 right-2 h-9 w-9 rounded-xl bg-slate-950/75 text-white inline-flex items-center justify-center hover:bg-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
                          <span className="truncate">{boardFile?.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleShareOrDownloadPhoto(boardFile, `tablica-${todayYmd}.jpg`)
                            }
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold whitespace-nowrap shrink-0"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {tr(lang, 'Udostępnij / Zapisz', 'Share / Save')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="p-5 rounded-2xl border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-center space-y-3">
                        <Camera className="h-7 w-7 text-blue-600 dark:text-blue-400 mx-auto" />
                        <div className="space-y-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                            {tr(lang, 'Zrób zdjęcie tablicy lub karty pracy', 'Snap the whiteboard or worksheet')}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-zinc-400">
                            {tr(
                              lang,
                              'Zdjęcie zostaje wyłącznie lokalnie w Twoim telefonie — zero kosztów chmury.',
                              'Photos stay strictly local on your device — zero cloud storage costs.',
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          <label className="inline-flex items-center gap-2 px-4 min-h-[44px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer transition-colors">
                            <Camera className="h-4 w-4" />
                            <span>{tr(lang, 'Aparat', 'Take Photo')}</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={handleBoardImageChange}
                              className="sr-only"
                            />
                          </label>
                          <label className="inline-flex items-center gap-2 px-4 min-h-[44px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl cursor-pointer transition-colors">
                            <ImagePlus className="h-4 w-4" />
                            <span>{tr(lang, 'Galeria', 'Upload Photo')}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleBoardImageChange}
                              className="sr-only"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                      {tr(lang, 'Krótka notatka do zdjęcia (opcjonalnie)', 'Quick note for this photo (optional)')}
                    </label>
                    <textarea
                      rows={5}
                      value={boardNote}
                      onChange={(e) => setBoardNote(e.target.value)}
                      placeholder={tr(
                        lang,
                        'Np. „Zadanie domowe na czwartek, str. 84 zad. 12–15, kartkówka z tego działu za tydzień”...',
                        'E.g. "Homework due Thursday, p. 84 ex. 12–15, quiz next week"...',
                      )}
                      className="w-full p-3.5 text-xs sm:text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                      {tr(
                        lang,
                        'Wskazówka: Skopiuj prompt poniżej, otwórz darmowe ChatGPT lub Gemini, wklej prompt + załącz to zdjęcie, a odpowiedź wklej przyciskiem „Wklej wynik AI”.',
                        'Tip: Tap "Copy for Own AI" below, paste into free ChatGPT or Gemini along with this photo, then paste its JSON reply right back.',
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                /* Quick Voice Snippet OR Continuous Live Transcript */
                <div className="space-y-3">
                  {classMode === 'live' && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>
                        {tr(
                          lang,
                          'Tryb transkrypcji na żywo: używaj wyłącznie za zgodą nauczyciela. Przetwarzanie mowy działa darmowo w przeglądarce — dźwięk nie jest nigdzie zapisywany.',
                          'Live transcript mode: use only when your teacher permits it. Speech recognition runs free in your browser — no audio recording is stored.',
                        )}
                      </span>
                    </div>
                  )}

                  {/* Voice Control Bar */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {classMode === 'snippet' ? (
                        <button
                          type="button"
                          disabled={!speechSupported}
                          onClick={() => (isListening ? stopListening() : startListening(false))}
                          className={`inline-flex items-center gap-2 px-4 min-h-[48px] text-xs sm:text-sm font-semibold rounded-xl transition-colors whitespace-nowrap disabled:opacity-45 ${
                            isListening
                              ? 'bg-rose-600 hover:bg-rose-500 text-white'
                              : 'bg-blue-600 hover:bg-blue-500 text-white'
                          }`}
                        >
                          {isListening ? (
                            <>
                              <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
                              <MicOff className="h-4 w-4" />
                              <span>{tr(lang, 'Zatrzymaj dyktowanie', 'Stop Dictating')}</span>
                            </>
                          ) : (
                            <>
                              <Mic className="h-4 w-4" />
                              <span>{tr(lang, 'Dyktuj szybko', 'Tap to Dictate')}</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!speechSupported}
                            onClick={handleToggleLivePause}
                            className={`inline-flex items-center gap-2 px-4 min-h-[48px] text-xs sm:text-sm font-semibold rounded-xl transition-colors whitespace-nowrap disabled:opacity-45 ${
                              isListening
                                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                                : 'bg-blue-600 hover:bg-blue-500 text-white'
                            }`}
                          >
                            {isListening ? (
                              <>
                                <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
                                <Pause className="h-4 w-4" />
                                <span>{tr(lang, 'Pauza', 'Pause')}</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-4 w-4" />
                                <span>
                                  {livePaused
                                    ? tr(lang, 'Wznów', 'Resume')
                                    : tr(lang, 'Start transkrypcji', 'Start Live Transcript')}
                                </span>
                              </>
                            )}
                          </button>

                          {(isListening || livePaused) && (
                            <button
                              type="button"
                              onClick={handlePinMoment}
                              className="inline-flex items-center gap-1.5 px-3.5 min-h-[48px] text-xs font-semibold text-slate-800 dark:text-zinc-100 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
                            >
                              <Flag className="h-3.5 w-3.5 text-rose-500" />
                              {tr(lang, 'Oznacz ważny moment', 'Pin Moment')}
                            </button>
                          )}

                          {(isListening || livePaused) && (
                            <button
                              type="button"
                              onClick={() => {
                                stopListening();
                                setLiveElapsedSec(0);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 min-h-[48px] text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl whitespace-nowrap"
                            >
                              <MicOff className="h-3.5 w-3.5" />
                              {tr(lang, 'Zakończ', 'End')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                      {classMode === 'live' && (
                        <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-zinc-200">
                          {formatElapsedSeconds(liveElapsedSec)}
                        </span>
                      )}
                      <span>{lang === 'pl' ? 'PL' : 'EN'}</span>
                    </div>
                  </div>

                  {!speechSupported && (
                    <div className="text-xs text-amber-700 dark:text-amber-300">
                      {tr(
                        lang,
                        'Przeglądarka nie udostępnia mikrofonu Web Speech — wpisz szybką notatkę w polu poniżej.',
                        'Web Speech recognition is unavailable in this browser — type your quick note below.',
                      )}
                    </div>
                  )}

                  {speechError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{speechError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                        {classMode === 'live'
                          ? tr(lang, 'Zapis transkrypcji lekcji (możesz edytować)', 'Live lesson transcript (editable)')
                          : tr(lang, 'Tekst notatki głosowej (możesz poprawić)', 'Voice note transcript (editable)')}
                      </label>
                      {voiceText && (
                        <button
                          type="button"
                          onClick={() => {
                            setVoiceText('');
                            setInterimText('');
                            setLiveElapsedSec(0);
                          }}
                          className="inline-flex items-center gap-1 px-2 min-h-[30px] text-xs text-slate-500 hover:text-rose-600 rounded-lg"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {tr(lang, 'Wyczyść', 'Clear')}
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={classMode === 'live' ? 7 : 5}
                      value={interimText ? `${voiceText}${voiceText ? ' ' : ''}${interimText}` : voiceText}
                      onChange={(e) => {
                        setInterimText('');
                        setVoiceText(e.target.value);
                        if (savedBanner) setSavedBanner(null);
                      }}
                      placeholder={tr(
                        lang,
                        'Np. „We wtorek kartkówka z historii z II wojny światowej, a na czwartek zad. 4 i 5 ze strony 112”...',
                        'E.g. "Quiz on Tuesday covering WWII, and homework ex. 4 & 5 on page 112 due Thursday"...',
                      )}
                      className="w-full p-3.5 text-xs sm:text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500 leading-relaxed"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Auto-detected Local Date & Subject Hints + Instant 1-Tap Local Convert */}
          {currentRawText.trim().length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                {detectedLinks && detectedLinks.linkedSubjects.length > 0 && (
                  <span className="text-blue-600 dark:text-blue-400 font-medium">
                    {detectedLinks.linkedSubjects.slice(0, 2).join(', ')}
                  </span>
                )}
                {detectedLinks && detectedLinks.mentionedDates.length > 0 && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {detectedLinks.mentionedDates
                      .slice(0, 2)
                      .map((d) => formatShortDate(d, lang))
                      .join(', ')}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleQuickConvert('homework')}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg whitespace-nowrap"
                >
                  <BookOpen className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  {tr(lang, '+ Zad. domowe', '+ Homework')}
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickConvert('exam')}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg whitespace-nowrap"
                >
                  <FileWarning className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  {tr(lang, '+ Sprawdzian', '+ Exam')}
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickConvert('task')}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg whitespace-nowrap"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  {tr(lang, '+ Zadanie', '+ Task')}
                </button>
              </div>
            </div>
          )}

          {savedBanner && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/70 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0" />
              <span>{savedBanner}</span>
            </div>
          )}
        </div>

        {/* Sticky Bottom Thumb-Zone Action Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/90 dark:bg-zinc-950/90 shrink-0 pb-safe">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!canCopyForAi}
              onClick={handleSaveCaptureToInbox}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 disabled:opacity-45 rounded-xl whitespace-nowrap"
            >
              <Inbox className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
              {tr(lang, 'Zapisz w Skrzynce', 'Save to Inbox')}
            </button>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  stopListening();
                  onClose();
                  onOpenAiPastePopup([]);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] text-xs font-semibold text-slate-800 dark:text-zinc-100 bg-slate-200/80 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl whitespace-nowrap"
              >
                <ClipboardPaste className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                {tr(lang, 'Wklej wynik AI', 'Paste AI Result')}
              </button>

              <button
                type="button"
                disabled={!canCopyForAi}
                onClick={() => void handleCopyPromptForOwnAi()}
                className="inline-flex items-center justify-center gap-2 px-4 min-h-[48px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl transition-colors whitespace-nowrap"
              >
                {copyFeedback === 'copied' ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copyFeedback === 'copied'
                  ? tr(lang, 'Skopiowano! Wklej do AI', 'Copied! Paste into AI')
                  : copyFeedback === 'error'
                    ? tr(lang, 'Błąd kopiowania', 'Copy failed')
                    : (
                      <span className="inline-flex items-center gap-1.5">
                        <span>{tr(lang, 'Kopiuj dla własnego AI', 'Copy for Own AI')}</span>
                        <Sparkles className="h-3.5 w-3.5 opacity-85" />
                      </span>
                    )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
