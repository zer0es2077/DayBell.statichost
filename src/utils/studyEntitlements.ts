import type { AppLanguage } from '../types';
import { tr } from './i18n';

export type StudyFeatureTier = 'free' | 'pro';

export type StudyFeatureId =
  | 'sm2-classic'
  | 'basic-quiz'
  | 'lightning-cram'
  | 'adaptive-learn'
  | 'match-grid'
  | 'cloze-tf-blitz'
  | 'exam-cram-sprint'
  | 'audio-oral-drill'
  | 'self-ai-mega-pool'
  | 'gemini-quiz-generator'
  | 'bulk-importer';

export interface StudyFeatureMeta {
  id: StudyFeatureId;
  tier: StudyFeatureTier;
  labelPl: string;
  labelEn: string;
  summaryPl: string;
  summaryEn: string;
}

/**
 * Single centralized switch for future paywall activation.
 * While `true`, every Pro-tagged study expansion is 100% unlocked with zero nags.
 */
export const ALL_STUDY_EXPANSIONS_UNLOCKED = true;

export const STUDY_FEATURE_CATALOG: Record<StudyFeatureId, StudyFeatureMeta> = {
  'sm2-classic': {
    id: 'sm2-classic',
    tier: 'free',
    labelPl: 'Fiszki SM-2',
    labelEn: 'SM-2 Flashcards',
    summaryPl: 'Klasyczne powtórki rozłożone w czasie',
    summaryEn: 'Classic spaced repetition flip cards',
  },
  'basic-quiz': {
    id: 'basic-quiz',
    tier: 'free',
    labelPl: 'Test i Blurting',
    labelEn: 'Quiz & Blurting',
    summaryPl: 'Sprawdzian wyboru, wpisywania i kartki z pamięci',
    summaryEn: 'Multiple choice, typed recall, and blurting',
  },
  'lightning-cram': {
    id: 'lightning-cram',
    tier: 'free',
    labelPl: 'Błyskawiczny Cram',
    labelEn: 'Lightning Cram',
    summaryPl: '60s/90s szybka seria z mnożnikiem combo',
    summaryEn: '60s/90s timed rapid-fire combo drill',
  },
  'adaptive-learn': {
    id: 'adaptive-learn',
    tier: 'pro',
    labelPl: 'Adaptacyjny Speedrun',
    labelEn: 'Adaptive Learn',
    summaryPl: 'Rundy mistrzostwa: rozpoznanie → aktywne przypominanie',
    summaryEn: 'Progressive mastery rounds until every item sticks',
  },
  'match-grid': {
    id: 'match-grid',
    tier: 'pro',
    labelPl: 'Siatka Dopasowań',
    labelEn: 'Rapid Match Grid',
    summaryPl: 'Łączenie par na czas ze stoperem i rekordami',
    summaryEn: 'Timed 4×3 / 4×4 pairs speedrun with personal bests',
  },
  'cloze-tf-blitz': {
    id: 'cloze-tf-blitz',
    tier: 'pro',
    labelPl: 'Luki i Prawda/Fałsz',
    labelEn: 'Cloze & True/False',
    summaryPl: 'Uzupełnianie luk i szybki blitz wyłapywania pułapek',
    summaryEn: 'Fill-in-the-blank cloze & rapid trap-spotting blitz',
  },
  'exam-cram-sprint': {
    id: 'exam-cram-sprint',
    tier: 'pro',
    labelPl: 'Sprint przed sprawdzianem',
    labelEn: 'Night-Before Sprint',
    summaryPl: '3-etapowy pakiet łączący fiszki, notatki, zagadnienia i błędy',
    summaryEn: '3-stage auto-assembled exam pack across all your materials',
  },
  'audio-oral-drill': {
    id: 'audio-oral-drill',
    tier: 'pro',
    labelPl: 'Trening Ustny Audio',
    labelEn: 'Hands-Free Oral Drill',
    summaryPl: 'Lektor czyta pytania z przerwą na odpowiedź na głos',
    summaryEn: 'Spoken Q&A drill with configurable answer pause',
  },
  'self-ai-mega-pool': {
    id: 'self-ai-mega-pool',
    tier: 'pro',
    labelPl: 'Mega-Pula Własnego AI (20–75+)',
    labelEn: 'Self-AI Mega-Pool (20–75+)',
    summaryPl: 'Generowanie 20–75 bogatych pytań i łączenie pul w 100+',
    summaryEn: 'Generate 20–75 rich multi-format items & stack decks',
  },
  'gemini-quiz-generator': {
    id: 'gemini-quiz-generator',
    tier: 'pro',
    labelPl: 'Generator AI z notatek i zdjęć',
    labelEn: 'Built-in AI Generator',
    summaryPl: 'Natychmiastowe zestawy pytań z notatek lub zdjęcia podręcznika',
    summaryEn: 'Instant quiz packs from notes, syllabus, or worksheet photos',
  },
  'bulk-importer': {
    id: 'bulk-importer',
    tier: 'free',
    labelPl: 'Import Quizlet / Lista',
    labelEn: 'Quizlet / Bulk Paste',
    summaryPl: 'Wklej listę z Quizleta, CSV lub notatek jednym kliknięciem',
    summaryEn: 'Paste tab-separated Quizlet exports, CSV, or bullet notes',
  },
};

export function isStudyFeatureUnlocked(
  featureId: StudyFeatureId,
  userHasPro = false,
): boolean {
  if (ALL_STUDY_EXPANSIONS_UNLOCKED) return true;
  const meta = STUDY_FEATURE_CATALOG[featureId];
  return meta.tier === 'free' || userHasPro;
}

export function getStudyFeatureLabel(featureId: StudyFeatureId, lang: AppLanguage): string {
  const meta = STUDY_FEATURE_CATALOG[featureId];
  return tr(lang, meta.labelPl, meta.labelEn);
}

export function getStudyFeatureTier(featureId: StudyFeatureId): StudyFeatureTier {
  return STUDY_FEATURE_CATALOG[featureId].tier;
}
