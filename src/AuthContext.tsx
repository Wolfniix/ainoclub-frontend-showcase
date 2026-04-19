/**
 * AuthContext.tsx
 * ═══════════════════════════════════════════════════════════════
 * ✅ UNIFIED ARCHITECTURE FIX: Now supports Dual-Capability Adult Profiles!
 * ✅ AUTO-SELECT FIX: Catch the Auth Sandwich race condition! If a parent signs up and children populate into the array, instantly auto-select the first child.
 * ✅ DATA FLOW FIX: `effectiveWarriorUid` strictly prioritizes the first child over "My Space" for managers.
 * ✅ AUDIO/UX FIX: Implemented "Nuclear Option" pointer-events shield during sign-out.
 * ✅ GAMIFICATION DATA-FLOW FIX: `useAchievementStore` now reactively hydrates based on `effectiveWarriorUid`, perfectly supporting View-As mode switching.
 */

import React, { createContext, useState, useEffect, useContext, ReactNode, useCallback, useRef, useMemo } from 'react';
import { 
  onAuthStateChanged, 
  User as FirebaseUser, 
  signOut as firebaseSignOut,
  signInWithEmailAndPassword as firebaseSignIn
} from 'firebase/auth';
import { 
  doc, 
  onSnapshot, 
  collection, 
  query, 
  where
} from 'firebase/firestore';
import { auth, db } from '../services/firebase';

// ✅ IMPORT ZUSTAND STORES
import { useQuestStore } from '../src/store/useQuestStore';
import { useGuideStore } from '../src/store/useGuideStore';
import { useAchievementStore } from '../src/store/useAchievementStore'; 

// ═══════════════════════════════════════════════════════════════
// TYPE DEFINITIONS
// ═══════════════════════════════════════════════════════════════

export type UserRole = 'guardian' | 'warrior' | 'admin' | 'superadmin' | 'supervisor' | 'teacher' | 'self_learner';

export interface GameplayProfile {
  enabled: boolean;
  avatarUrl: string;
  profile: any;
  /** If true, this adult warrior can complete quests with interactive digital inputs */
  allowDigitalQuests?: boolean;
}

export interface UserData {
  uid: string;
  email?: string;
  name: string;
  warriorName?: string;
  role: UserRole;
  orgId: string;
  orgRole?: string;
  managedWarriors?: string[];
  groupIds?: string[]; 
  isActive?: boolean;
  avatarUrl?: string;
  grade?: string;
  guardianUid?: string;
  stats?: any;
  medals?: any;
  gameplayProfile?: GameplayProfile;
  /** If true, Guardian has enabled Digital Quest Mode for this Warrior */
  allowDigitalQuests?: boolean;
}

interface AuthContextType {
  currentUser: UserData | null;
  firebaseUser: FirebaseUser | null;
  isLoading: boolean;
  activeRole: UserRole | null;
  activeOrganization: any | null;
  managedWarriors: UserData[];
  selectedWarriorUid: string | null;
  isMasterAccount: boolean;
  
  effectiveWarriorUid: string | null;
  isAdultPlayingAsWarrior: boolean;
  toggleViewMode: () => void;

  signIn: (identifier: string, secret: string, role: UserRole) => Promise<any>;
  signOut: () => Promise<void>;
  switchRole: (role: UserRole, warriorUid?: string | null) => void;
}

// ═══════════════════════════════════════════════════════════════
// CONTEXT INITIALIZATION
// ═══════════════════════════════════════════════════════════════

const AuthContext = createContext<AuthContextType>({
  currentUser: null,
  firebaseUser: null,
  isLoading: true,
  activeRole: null,
  activeOrganization: null,
  managedWarriors: [],
  selectedWarriorUid: null,
  isMasterAccount: false,
  effectiveWarriorUid: null,
  isAdultPlayingAsWarrior: false,
  toggleViewMode: () => {},
  signIn: async () => {},
  signOut: async () => {},
  switchRole: () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<UserData | null>(null);
  const [activeOrganization, setActiveOrganization] = useState<any | null>(null);
  const [managedWarriors, setManagedWarriors] = useState<UserData[]>([]);
  const [activeRole, setActiveRole] = useState<UserRole | null>(null);
  const [selectedWarriorUid, setSelectedWarriorUid] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  
  const roleInitializedRef = useRef(false);

  // ✅ AUTO-SELECT FIX: If a guardian's selection is null, but children load in, instantly select the first child!
  useEffect(() => {
    if (activeRole && ['guardian', 'teacher', 'admin', 'supervisor'].includes(activeRole)) {
      if (!selectedWarriorUid && managedWarriors && managedWarriors.length > 0) {
        console.log('🧹 [Auth] Auto-selecting first child warrior:', managedWarriors[0].uid);
        setSelectedWarriorUid(managedWarriors[0].uid);
      }
    }
  }, [activeRole, selectedWarriorUid, managedWarriors]);

  // ═══════════════════════════════════════════════════════════════
  // UNIFIED ARCHITECTURE: DERIVED IDENTITIES
  // ═══════════════════════════════════════════════════════════════

  const isMasterAccount = firebaseUser !== null && currentUser?.uid === firebaseUser.uid;

  // ✅ DATA FLOW FIX: effectiveWarriorUid now strictly prioritizes the first child over "My Space" for parents.
  const effectiveWarriorUid = useMemo(() => {
    // Self Learners & Playing Warriors are always themselves
    if (activeRole === 'warrior' || activeRole === 'self_learner' || activeRole === 'self-learner') {
      return currentUser?.uid || null;
    }
    // For Guardians/Teachers: Default to the first managed warrior if nothing is explicitly selected
    if (managedWarriors && managedWarriors.length > 0) {
       return selectedWarriorUid || managedWarriors[0].uid || null;
    }
    // Final absolute fallback
    return selectedWarriorUid || currentUser?.uid || null;
  }, [activeRole, selectedWarriorUid, currentUser?.uid, managedWarriors]);

  // ✅ IDENTIFY IF AN ADULT IS IN PLAY MODE
  const isAdultPlayingAsWarrior = !!(
    (currentUser?.gameplayProfile?.enabled && activeRole === 'warrior' && (!selectedWarriorUid || selectedWarriorUid === currentUser.uid)) ||
    currentUser?.role === 'self_learner' || currentUser?.role === 'self-learner'
  );

  // ═══════════════════════════════════════════════════════════════
  // 🏆 DYNAMIC GAMIFICATION HYDRATION
  // ═══════════════════════════════════════════════════════════════
  
  useEffect(() => {
    if (effectiveWarriorUid) {
      console.log(`💧 [Auth] Re-Hydrating Gamification Engine for target: ${effectiveWarriorUid}`);
      // Wipe the old state so we don't accidentally show old popups to a new user
      useAchievementStore.setState({ isHydrated: false, unlockedIds: [], popupQueue: [] });
      // Fetch the specific user's achievements
      useAchievementStore.getState().hydrateFromFirestore(effectiveWarriorUid);
    } else {
      useAchievementStore.setState({ isHydrated: false, unlockedIds: [], popupQueue: [] });
    }
  }, [effectiveWarriorUid]);

  // ═══════════════════════════════════════════════════════════════
  // ROLE SWITCHING LOGIC (Personification)
  // ═══════════════════════════════════════════════════════════════

  const switchRole = useCallback((requestedRole: UserRole, warriorUid?: string | null) => {
    let targetRole = requestedRole;
    
    if (requestedRole === 'supervisor' && currentUser?.role === 'guardian') {
      targetRole = 'guardian';
    } else if (requestedRole === 'guardian' && currentUser?.role === 'supervisor') {
      targetRole = 'supervisor';
    }

    if (warriorUid !== undefined && warriorUid !== selectedWarriorUid) {
      console.log(`🧹 [Auth] Wiping local quest cache for Warrior switch...`);
      try {
          const questStore = useQuestStore.getState() as any;
          if (questStore.reset) questStore.reset();
          else if (questStore.clearAll) questStore.clearAll();
      } catch(e) { }
    }

    console.log(`🔄 [Auth] Switching mode to: ${targetRole} ${warriorUid ? `(Warrior: ${warriorUid})` : ''}`);
    setActiveRole(targetRole);
    if (warriorUid !== undefined) setSelectedWarriorUid(warriorUid);
    
    sessionStorage.setItem('preferredRole', targetRole);
    if (warriorUid) sessionStorage.setItem('preferredWarriorUid', warriorUid);
    else if (warriorUid === null) sessionStorage.removeItem('preferredWarriorUid');
  }, [currentUser?.role, selectedWarriorUid]);

  const toggleViewMode = useCallback(() => {
    setActiveRole(prev => {
      const newRole = prev === 'guardian' ? 'warrior' : 'guardian';
      sessionStorage.setItem('preferredRole', newRole);
      return newRole;
    });
  }, []);

  // ═══════════════════════════════════════════════════════════════
  // SIGN IN LOGIC
  // ═══════════════════════════════════════════════════════════════

  const signIn = async (identifier: string, secret: string, role: UserRole) => {
    console.log("🧹 [Auth] Pre-emptive cache wipe before sign in...");
    localStorage.clear();
    sessionStorage.clear();
    
    try {
        const questStore = useQuestStore.getState() as any;
        const guideStore = useGuideStore.getState() as any;
        if (questStore.reset) questStore.reset();
        else if (questStore.clearAll) questStore.clearAll();
        if (guideStore.reset) guideStore.reset();
    } catch (e) {}

    let email = identifier;
    if (role === 'warrior') {
      const sanitized = identifier.toLowerCase().trim().replace(/\s+/g, '');
      email = `${sanitized}@warrior.ainoclub.com`;
    }
    return await firebaseSignIn(auth, email, secret);
  };

  // ═══════════════════════════════════════════════════════════════
  // SIGN OUT LOGIC (Deep Flush & Audio Mute)
  // ═══════════════════════════════════════════════════════════════

  const signOut = async () => {
    // 🛡️ THE NUCLEAR OPTION: Instantly kill all pointer events across the app
    // before any React state updates or DOM reflows occur. This strictly prevents
    // the "Audio Stacking" glitch caused by collapsing elements sliding under the mouse.
    (window as any).ainoGlobalMute = true;
    document.documentElement.style.pointerEvents = 'none';

    console.log("🚪 [Auth] Executing deep cache wipe and signing out...");
    try {
      try {
          const questStore = useQuestStore.getState() as any;
          const guideStore = useGuideStore.getState() as any;
          if (questStore.reset) questStore.reset();
          else if (questStore.clearAll) questStore.clearAll();
          
          if (guideStore.reset) guideStore.reset();
          else if (guideStore.clearAll) guideStore.clearAll();
      } catch (e) {
          console.warn("Store reset skipped", e);
      }

      localStorage.clear();
      sessionStorage.clear();

      roleInitializedRef.current = false;
      setCurrentUser(null);
      setFirebaseUser(null);
      setActiveOrganization(null);
      setManagedWarriors([]);
      setActiveRole(null);
      setSelectedWarriorUid(null);

      // ✅ Gamification store wipe is now handled automatically by the effectiveWarriorUid useEffect!

      await firebaseSignOut(auth);
    } catch (error) {
      console.error("❌ Sign out error:", error);
    } finally {
      // 🛡️ Restore pointer events after the navigation/unmount completes
      setTimeout(() => {
        (window as any).ainoGlobalMute = false;
        document.documentElement.style.pointerEvents = '';
      }, 1500);
    }
  };

  // ═══════════════════════════════════════════════════════════════
  // DATA PIPELINE: AUTH -> USER DOC -> ORG DOC -> WARRIORS
  // ═══════════════════════════════════════════════════════════════

  useEffect(() => {
    let unsubUser: (() => void) | null = null;
    let unsubOrg: (() => void) | null = null;
    let unsubWarriors: (() => void) | null = null;
    let currentOrgId: string | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (sessionStorage.getItem('isSigningUp') === 'true') {
        console.log("⏸️ AuthContext is paused: User registration in progress.");
        return;
      }

      setFirebaseUser(user);

      if (unsubUser) { unsubUser(); unsubUser = null; }
      if (unsubOrg) { unsubOrg(); unsubOrg = null; }
      if (unsubWarriors) { unsubWarriors(); unsubWarriors = null; }
      currentOrgId = null;

      if (user) {
        const userDocRef = doc(db, 'users', user.uid);
        
        unsubUser = onSnapshot(userDocRef, (docSnap) => {
          if (docSnap.exists()) {
            const userData = { uid: docSnap.id, ...docSnap.data() } as UserData;
            setCurrentUser(userData);

            // Note: Gamification hydration was removed from here to support View-As mode properly.

            if (!roleInitializedRef.current) {
              roleInitializedRef.current = true;
              const savedRole = sessionStorage.getItem('preferredRole') as UserRole;
              const savedWarrior = sessionStorage.getItem('preferredWarriorUid');
              
              if (savedRole) {
                let validSavedRole = savedRole;
                if (savedRole === 'supervisor' && userData.role === 'guardian') {
                  validSavedRole = 'guardian';
                }
                setActiveRole(validSavedRole);
                setSelectedWarriorUid(savedWarrior || null);
              } else {
                setActiveRole(userData.role === 'admin' ? 'admin' : userData.role);
              }
            }

            if (userData.orgId && userData.orgId !== currentOrgId) {
              currentOrgId = userData.orgId;
              
              if (unsubOrg) unsubOrg();
              unsubOrg = onSnapshot(doc(db, 'organizations', userData.orgId), (orgSnap) => {
                if (orgSnap.exists()) {
                  setActiveOrganization({ id: orgSnap.id, ...orgSnap.data() });
                }
              });

              const managerRoles = ['guardian', 'admin', 'superadmin', 'supervisor', 'teacher', 'self_learner'];
              if (managerRoles.includes(userData.role)) {
                if (unsubWarriors) unsubWarriors();
                
                const warriorsQuery = query(
                  collection(db, 'users'),
                  where('orgId', '==', userData.orgId),
                  where('role', '==', 'warrior')
                );
                
                unsubWarriors = onSnapshot(warriorsQuery, (warriorSnaps) => {
                  let warriorList = warriorSnaps.docs.map(d => ({ uid: d.id, ...d.data() } as UserData));
                  
                  warriorList = warriorList.filter(w => w.isActive !== false);

                  if (userData.role === 'teacher' && userData.groupIds?.length) {
                    warriorList = warriorList.filter(w => 
                      w.groupIds?.some(g => userData.groupIds?.includes(g))
                    );
                  }

                  setManagedWarriors(warriorList);
                });
              }
            }
          } else {
            console.warn("⚠️ User authenticated but no Firestore document found.");
          }
          setIsLoading(false);
        }, (error) => {
          if (error.code === 'permission-denied') {
            console.log("ℹ️ Profile listener safely detached during sign out.");
          } else {
            console.error("❌ User Profile snapshot error:", error);
          }
          setIsLoading(false);
        });

      } else {
        roleInitializedRef.current = false;
        setCurrentUser(null);
        setActiveOrganization(null);
        setManagedWarriors([]);
        setActiveRole(null);
        setSelectedWarriorUid(null);
        setIsLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubUser) unsubUser();
      if (unsubOrg) unsubOrg();
      if (unsubWarriors) unsubWarriors();
    };
  }, []); 

  // ═══════════════════════════════════════════════════════════════
  // CONTEXT PROVIDER
  // ═══════════════════════════════════════════════════════════════

  const value = {
    currentUser,
    firebaseUser,
    isLoading,
    activeRole,
    activeOrganization,
    managedWarriors,
    selectedWarriorUid,
    isMasterAccount,
    effectiveWarriorUid,
    isAdultPlayingAsWarrior,
    toggleViewMode,
    signIn,
    signOut,
    switchRole,
  };

  return (
    <AuthContext.Provider value={value}>
      {!isLoading ? children : (
        <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50">
          <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-slate-400 font-black text-[10px] uppercase tracking-widest">
            AinoClub Secure Entry...
          </p>
        </div>
      )}
    </AuthContext.Provider>
  );
};