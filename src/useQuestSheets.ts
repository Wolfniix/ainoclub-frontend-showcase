/**
 * ═══════════════════════════════════════════════════════════════
 * useQuestSheets.ts
 * ═══════════════════════════════════════════════════════════════
 *
 * React hook for loading quest sheets from Firestore.
 *
 * Consumers:
 * - RecentQuestsTabContent  → list quest sheets in QuestForgeTab
 * - DiscoveryTab            → browse available quests
 * - QuestIngestTab          → fetch a specific quest sheet by ID
 *
 * GLOBAL-FIRST: works for any language/subject.
 * ✅ STATE MACHINE ALIGNED: getStats now safely tracks UN-DISCOVERED 
 * and DISCOVERED states, gracefully handling legacy GENERATED states.
 */

import { useState, useCallback, useMemo } from 'react';
import {
  getQuestSheets,
  getQuestSheetById,
  QuestSheetDocument,
  QuestSheetStatus,
} from '../services/questSheetService';

// ─────────────────────────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────────────────────────

interface UseQuestSheetsState {
  questSheets: QuestSheetDocument[];
  isLoading: boolean;
  isFetchingById: boolean;
  error: string | null;
}

// ─────────────────────────────────────────────────────────────────
// HOOK
// ─────────────────────────────────────────────────────────────────

const useQuestSheets = (uid: string | null) => {
  const [state, setState] = useState<UseQuestSheetsState>({
    questSheets: [],
    isLoading: false,
    isFetchingById: false,
    error: null,
  });

  // ─────────────────────────────────────────────────────────────
  // LOAD LIST
  // ─────────────────────────────────────────────────────────────

  /**
   * Load quest sheets for the current user.
   *
   * @param subject  - Subject filter. Pass 'All' or omit for no filter.
   * @param maxResults - How many results to fetch (default: 20).
   * @param status   - Status filter. Omit for all statuses.
   */
  const loadQuestSheets = useCallback(
    async (
      subject: string = 'All',
      maxResults: number = 20,
      status?: QuestSheetStatus
    ) => {
      if (!uid) return;

      setState(prev => ({ ...prev, isLoading: true, error: null }));

      try {
        const sheets = await getQuestSheets(uid, {
          subject: subject === 'All' ? undefined : subject,
          status,
          maxResults,
        });
        setState(prev => ({ ...prev, questSheets: sheets, isLoading: false }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load quest sheets';
        setState(prev => ({ ...prev, error: msg, isLoading: false }));
      }
    },
    [uid]
  );

  // ─────────────────────────────────────────────────────────────
  // FETCH SINGLE BY ID
  // ─────────────────────────────────────────────────────────────

  /**
   * Fetch a single quest sheet by its ID.
   * Used by QuestIngestTab to load the original questions before evaluation.
   *
   * @returns The quest sheet document, or null if not found.
   */
  const fetchById = useCallback(
    async (questId: string): Promise<QuestSheetDocument | null> => {
      if (!uid || !questId) return null;

      setState(prev => ({ ...prev, isFetchingById: true, error: null }));

      try {
        const sheet = await getQuestSheetById(uid, questId);
        setState(prev => ({ ...prev, isFetchingById: false }));
        return sheet;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to fetch quest sheet';
        setState(prev => ({ ...prev, error: msg, isFetchingById: false }));
        return null;
      }
    },
    [uid]
  );

  // ─────────────────────────────────────────────────────────────
  // DERIVED DATA
  // ─────────────────────────────────────────────────────────────

  /** Unique list of subjects across all loaded quest sheets */
  const getSubjects = useCallback((): string[] => {
    const subjects = new Set<string>();
    state.questSheets.forEach(s => {
      if (s.subject) subjects.add(s.subject);
    });
    return Array.from(subjects).sort();
  }, [state.questSheets]);

  /** Filter the loaded list by subject without a new Firestore call */
  const filterBySubject = useCallback(
    (subject: string): QuestSheetDocument[] => {
      if (!subject || subject === 'All') return state.questSheets;
      return state.questSheets.filter(s => s.subject === subject);
    },
    [state.questSheets]
  );

  /** Filter the loaded list by status */
  const filterByStatus = useCallback(
    (status: QuestSheetStatus): QuestSheetDocument[] => {
      return state.questSheets.filter(s => s.status === status);
    },
    [state.questSheets]
  );

  /** Summary stats for display - ✅ ALIGNED TO NEW STATE MACHINE */
  const getStats = useCallback(() => {
    const total = state.questSheets.length;
    const completed = state.questSheets.filter(s => s.status === 'COMPLETED').length;
    
    // Safely map old GENERATED to UN-DISCOVERED for display purposes
    const unDiscovered = state.questSheets.filter(s => s.status === 'UN-DISCOVERED' || s.status === 'GENERATED').length;
    
    // Track discovered (in-progress) but not yet evaluated
    const discovered = state.questSheets.filter(s => s.status === 'DISCOVERED' || s.status === 'IN_PROGRESS').length;
    
    const subjects = new Set(state.questSheets.map(s => s.subject)).size;
    
    return { total, completed, unDiscovered, discovered, subjects };
  }, [state.questSheets]);

  /** Clear error state */
  const resetError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }));
  }, []);

  return {
    // State
    questSheets: state.questSheets,
    isLoading: state.isLoading,
    isFetchingById: state.isFetchingById,
    error: state.error,

    // Actions
    loadQuestSheets,
    fetchById,

    // Derived
    getSubjects,
    filterBySubject,
    filterByStatus,
    getStats,
    resetError,
  };
};

export type { QuestSheetDocument };
export default useQuestSheets;