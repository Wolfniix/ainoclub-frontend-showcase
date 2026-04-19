/**
 * AinoClub/components/EnhancedSignUpModal.tsx
 * ═══════════════════════════════════════════════════════════════
 * ✅ SOUND ENGINE 5.2 — Added Window-Level Global Mute Shield & Local Sounds.
 * ✅ DATA FLOW FIX: Only self-learners get a `gameplayProfile` injected on creation.
 * ✅ SCHEMA FIX: Self-learners correctly receive initialized `gameplayProfile.stats`.
 * ✅ AUTH SANDWICH FIX: Securely manages Firestore Rules by signing in/out between roles.
 * ✅ ORPHAN CLEANUP FIX: Implements a Rollback mechanism to `deleteUser()` if the database fails!
 * ✅ STRICT NAMING FIX: Removed random digits from the child's Auth alias. It now strictly uses the validated unique warrior name.
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import { X, ChevronLeft, Loader2, AlertCircle, Eye, EyeOff, ChevronDown, Sparkles, Heart } from 'lucide-react';
import { cn } from '../utils/cn';
import { useTranslation } from '../hooks/useTranslation';
import { useLanguage, Language } from '../contexts/LanguageContext';

// --- FIREBASE & SERVICES ---
import { auth, db } from '../services/firebase';
import {
  createUserWithEmailAndPassword,
  signOut,
  signInWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  deleteUser // ✅ Imported for Rollback Cleanup
} from 'firebase/auth';
import { doc, updateDoc, getDoc, setDoc } from 'firebase/firestore';
import { sendVerificationCode, verifyEmailCode } from '../services/enhancedAuthService';
import { sendWelcomeEmail } from '../services/resendService';
import { getTierConfig } from '../src/config/subscriptions';
import { UserSchemaManager } from '../utils/UserSchemaManager';

// ─────────────────────────────────────────────────────────────────────────────
// 🌐 STATIC DATA
// ─────────────────────────────────────────────────────────────────────────────

const UI_LANGUAGES: { code: Language; label: string; flagCode: string }[] = [
  { code: 'en', label: 'English',    flagCode: 'gb' },
  { code: 'vi', label: 'Tiếng Việt', flagCode: 'vn' },
  { code: 'fi', label: 'Suomi',      flagCode: 'fi' },
  { code: 'fr', label: 'Français',   flagCode: 'fr' },
];

const WORLD_LANGUAGES = [
  'English', 'Finnish', 'Vietnamese', 'French', 'Spanish', 'German',
  'Japanese', 'Korean', 'Mandarin', 'Italian', 'Portuguese', 'Russian',
  'Arabic', 'Hindi', 'Swedish', 'Norwegian', 'Danish', 'Dutch', 'Polish',
  'Turkish', 'Thai', 'Indonesian', 'Greek', 'Hebrew', 'Czech', 'Ukrainian',
  'Tagalog', 'Malay', 'Swahili', 'Bengali', 'Urdu', 'Persian',
].sort();

// ─────────────────────────────────────────────────────────────────────────────
// 🎵 SOUND ENGINE 5.2 (Global Mute Aware + Local Audio)
// ─────────────────────────────────────────────────────────────────────────────

type SoundType = 'click' | 'hover' | 'error' | 'success';

const SOUND_URLS: Record<SoundType, string> = {
  click:   '/sounds/click.mp3',
  hover:   '/sounds/hover.mp3',
  error:   '/sounds/error.mp3',
  success: '/sounds/success.mp3',
};

const SOUND_VOLUMES: Record<SoundType, number> = {
  click:   0.6,
  hover:   0.12,
  error:   0.7,
  success: 0.7,
};

const _audioCache: Partial<Record<SoundType, HTMLAudioElement>> = {};

function getAudioNode(type: SoundType): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!_audioCache[type]) {
    try {
      const node = new Audio(SOUND_URLS[type]);
      node.volume  = SOUND_VOLUMES[type];
      node.preload = 'auto';
      _audioCache[type] = node;
    } catch {
      return null;
    }
  }
  return _audioCache[type] ?? null;
}

function preloadAllSounds(): void {
  (Object.keys(SOUND_URLS) as SoundType[]).forEach(getAudioNode);
}

function playSound(type: SoundType): void {
  if ((window as any).ainoGlobalMute) return;
  const node = getAudioNode(type);
  if (!node) return;
  try {
    node.currentTime = 0;
    const p = node.play();
    if (p !== undefined) p.catch(() => {});
  } catch {}
}

function stopAllSounds(): void {
  (Object.keys(_audioCache) as SoundType[]).forEach((type) => {
    const node = _audioCache[type];
    if (!node) return;
    try { node.pause(); node.currentTime = 0; } catch { }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 🎬 CHARACTER VIDEO
// ─────────────────────────────────────────────────────────────────────────────

const CHARACTER_VIDEO_VOLUME = 0.15;

const CharacterVideo: React.FC<{ name: string }> = ({ name }) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    el.muted = true;
    el.load();

    const tryUnmute = () => {
      if (!videoRef.current) return;
      try {
        videoRef.current.volume = CHARACTER_VIDEO_VOLUME;
        videoRef.current.muted  = false;
        const p = videoRef.current.play();
        if (p !== undefined) {
          p.catch(() => {
            if (videoRef.current) videoRef.current.muted = true;
          });
        }
      } catch {
        if (videoRef.current) videoRef.current.muted = true;
      }
    };

    el.addEventListener('canplay', tryUnmute, { once: true });

    return () => {
      el.removeEventListener('canplay', tryUnmute);
    };
  }, [name]);

  return (
    <div className="w-40 h-40 sm:w-56 sm:h-56 mx-auto mb-2 sm:mb-4 relative flex justify-center items-center pointer-events-none drop-shadow-2xl">
      <video
        ref={videoRef}
        autoPlay
        loop
        muted
        playsInline
        className="w-full h-full object-contain"
      >
        <source src={`/animations/signup/${name}.mov`}  type="video/quicktime" />
        <source src={`/animations/signup/${name}.webm`} type="video/webm" />
      </video>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

interface EnhancedSignUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSignUpSuccess: () => void;
  onSignInClick: () => void;
}

const EnhancedSignUpModal: React.FC<EnhancedSignUpModalProps> = ({
  isOpen, onClose, onSignUpSuccess, onSignInClick,
}) => {
  const { t }                     = useTranslation();
  const { language, setLanguage } = useLanguage();

  useEffect(() => {
    if (isOpen) {
      preloadAllSounds();
    } else {
      stopAllSounds();
    }
  }, [isOpen]);

  useEffect(() => {
    return () => { stopAllSounds(); };
  }, []);

  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playHover = useCallback(() => {
    if (hoverTimerRef.current) return;
    playSound('hover');
    hoverTimerRef.current = setTimeout(() => { hoverTimerRef.current = null; }, 80);
  }, []);

  const tSafe = useCallback((key: string, fallback: string, params?: Record<string, unknown>): string => {
    const raw = t(key, params);
    let res: string = (raw && typeof raw === 'string' && raw !== key) ? raw : fallback;
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        res = res.split(`{{${k}}}`).join(String(v));
        res = res.split(`{${k}}`).join(String(v));
      });
    }
    return res;
  }, [t]);

  const [step, setStep]         = useState(0);
  const stepRef                 = useRef(0);
  const setStepSafe = useCallback((n: number | ((p: number) => number)) => {
    setStep(prev => {
      const next = typeof n === 'function' ? n(prev) : n;
      stepRef.current = next;
      return next;
    });
  }, []);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError]               = useState<string | null>(null);
  const [forgingFailed, setForgingFailed] = useState(false);

  const [showLangDropdown, setShowLangDropdown] = useState(false);
  const langDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (langDropdownRef.current && !langDropdownRef.current.contains(e.target as Node))
        setShowLangDropdown(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  const activeLanguageConfig = UI_LANGUAGES.find(l => l.code === language) ?? UI_LANGUAGES[0];

  const [role, setRole]           = useState<'parent' | 'teacher' | 'self-learner'>('parent');
  const roleRef                   = useRef<'parent' | 'teacher' | 'self-learner'>('parent');
  const setRoleSafe = useCallback((r: 'parent' | 'teacher' | 'self-learner') => {
    roleRef.current = r;
    setRole(r);
  }, []);

  const [warriorName, setWarriorName]               = useState('');
  const [warriorGrade, setWarriorGrade]             = useState('');
  const [warriorPin, setWarriorPin]                 = useState('');
  const [showPin, setShowPin]                       = useState(false);
  const [educationLanguage, setEducationLanguage]   = useState('');
  const [motherTongue, setMotherTongue]             = useState('');
  const [hobby, setHobby]                           = useState('');
  const [superpower, setSuperpower]                 = useState('');
  const [guardianName, setGuardianName]             = useState('');
  const [guardianEmail, setGuardianEmail]           = useState('');
  const [guardianPassword, setGuardianPassword]     = useState('');
  const [showGuardianPassword, setShowGuardianPassword] = useState(false);
  const [otpCode, setOtpCode]                       = useState('');

  const nextStep = useCallback((targetRole?: 'parent' | 'teacher' | 'self-learner') => {
    const activeRole = targetRole ?? roleRef.current;
    playSound('click');
    setError(null);
    if      (stepRef.current === 1 && activeRole === 'self-learner') setStepSafe(4);
    else if (stepRef.current === 4 && activeRole === 'self-learner') setStepSafe(6);
    else setStepSafe(s => s + 1);
  }, [setStepSafe]);

  const prevStep = useCallback(() => {
    playSound('click');
    setError(null);
    setForgingFailed(false);
    const activeRole = roleRef.current;
    if      (stepRef.current === 6 && activeRole === 'self-learner') setStepSafe(4);
    else if (stepRef.current === 4 && activeRole === 'self-learner') setStepSafe(1);
    else if (stepRef.current === 8 && forgingFailed)                  setStepSafe(7);
    else setStepSafe(s => Math.max(0, s - 1));
  }, [forgingFailed, setStepSafe]);

  const handleWarriorNameSubmit = async () => {
    if (!warriorName.trim()) return;
    setIsSubmitting(true);
    playSound('click');
    try {
      // ✅ VERIFICATION ONLY: This reads the registry. It does NOT create an account!
      const snap = await getDoc(doc(db, 'warrior_names', warriorName.toLowerCase().trim()));
      if (snap.exists()) {
        playSound('error');
        throw new Error(tSafe('signUp.errors.nameTaken', 'This Warrior name is already taken. Try adding an initial or numbers!'));
      }
      nextStep();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendOtp = async () => {
    if (!guardianName.trim() || !guardianEmail.trim() || guardianPassword.length < 6) {
      playSound('error');
      setError(tSafe('signUp.errors.fillAll', 'Please fill all fields. Password must be 6+ characters.'));
      return;
    }
    setIsSubmitting(true);
    playSound('click');
    setError(null);
    try {
      const cleanEmail        = guardianEmail.toLowerCase().trim();
      const cleanGuardianName = guardianName.split(' ')[0].toLowerCase().trim();
      const cleanWarriorName  = warriorName.toLowerCase().trim();

      if (roleRef.current !== 'self-learner' && cleanGuardianName === cleanWarriorName) {
        throw new Error(tSafe('signUp.errors.sameName', "Your nickname cannot be the exact same as your Warrior's name."));
      }

      const nameSnap = await getDoc(doc(db, 'warrior_names', cleanGuardianName));
      if (nameSnap.exists()) {
        throw new Error(tSafe('signUp.errors.guardianNameTaken',
          `The nickname "${guardianName.split(' ')[0]}" is taken by another user. Try adding an initial!`));
      }

      try {
        const methods = await fetchSignInMethodsForEmail(auth, cleanEmail);
        if (methods && methods.length > 0)
          throw new Error(tSafe('signUp.errors.emailExists', 'This email is already registered. Please sign in.'));
      } catch (authErr: any) {
        if (authErr.code !== 'auth/operation-not-allowed') throw authErr;
      }

      await sendVerificationCode(cleanEmail);
      playSound('success');
      setStepSafe(7);
    } catch (err: any) {
      playSound('error');
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ═══════════════════════════════════════════════════════════════
  // 🛡️ THE AUTH SANDWICH & ROLLBACK ENGINE (Final Data Write)
  // ═══════════════════════════════════════════════════════════════
  const handleVerifyAndSubmit = async () => {
    if (otpCode.length !== 6) {
      playSound('error');
      setError(tSafe('signUp.errors.invalidCodeLength', 'Please enter the 6-digit code.'));
      return;
    }
    
    setIsSubmitting(true);
    setError(null);
    setForgingFailed(false);

    // 🔒 State Cache for Rollbacks
    const cleanEmail = guardianEmail.toLowerCase().trim();
    let createdGuardianUid: string | null = null;
    let createdChildUid: string | null = null;
    let childAliasCache = '';
    let childPinCache = '';

    try {
      // 1. VERIFY OTP
      const isVerified = await verifyEmailCode(cleanEmail, otpCode);
      if (!isVerified) {
        playSound('error');
        throw new Error(tSafe('signUp.errors.invalidCode', 'Invalid code.'));
      }

      playSound('success');
      setStepSafe(8);

      const canonicalTier = 'free';
      const tierConfig    = getTierConfig(canonicalTier);
      const firstName     = guardianName.split(' ')[0].trim();
      const isSelfLearner = roleRef.current === 'self-learner' || roleRef.current === 'self_learner';
      const finalOrgName  = isSelfLearner
        ? `${firstName.charAt(0).toUpperCase() + firstName.slice(1)}'s Space`
        : `${firstName.charAt(0).toUpperCase() + firstName.slice(1)}'s Family`;

      // ─────────────────────────────────────────────────────────────
      // 🍞 LAYER 1: GUARDIAN AUTH & DOCS
      // ─────────────────────────────────────────────────────────────
      const guardianCred = await createUserWithEmailAndPassword(auth, cleanEmail, guardianPassword);
      createdGuardianUid = guardianCred.user.uid;

      const orgId = `org_free_${Date.now()}`;
      
      await UserSchemaManager.createOrganization({
        orgId, name: finalOrgName, type: 'personal', warriors: [],
        subscription: {
          tier: canonicalTier, status: 'active',
          warriorLimit: tierConfig.warriors, groupLimit: 0, teacherLimit: 0,
          currentPeriodEnd: null, billingCycle: 'monthly', promoCode: null,
        },
      }, createdGuardianUid);

      await UserSchemaManager.createAdult(
        createdGuardianUid,
        isSelfLearner ? 'self_learner' : roleRef.current as any,
        { email: cleanEmail, name: guardianName, orgId, managedWarriors: [] },
        true,
      );

      if (isSelfLearner) {
        await updateDoc(doc(db, 'users', createdGuardianUid), {
          'gameplayProfile.enabled': true,
          'gameplayProfile.warriorName':               firstName,
          'gameplayProfile.avatarUrl':                 '🚀',
          'gameplayProfile.profile.gradeLevel':        'Independent Explorer',
          'gameplayProfile.profile.motherTongue':      motherTongue || 'English',
          'gameplayProfile.profile.educationLanguage': educationLanguage || 'English',
          'gameplayProfile.profile.hobbies':           hobby ? [hobby] : [],
          'gameplayProfile.profile.superpower':        superpower || 'Lifelong Learner',
          'gameplayProfile.stats.level':               1,
          'gameplayProfile.stats.currentXP':           0,
          'gameplayProfile.stats.totalXP':             0,
          'gameplayProfile.stats.questsDone':          0,
          'gameplayProfile.stats.questStreak':         0,
          'gameplayProfile.stats.averageScore':        0,
          'gameplayProfile.stats.coins':               0,
          'gameplayProfile.stats.medals':              {}
        });
        await setDoc(doc(db, 'warrior_names', firstName.toLowerCase().trim()), { guardianUid: createdGuardianUid }, { merge: true });
      }

      const createdWarriorUids: string[] = [];
      let finalWelcomeName = firstName;

      // ─────────────────────────────────────────────────────────────
      // 🥩 LAYER 2: CHILD AUTH & DOCS
      // ─────────────────────────────────────────────────────────────
      if (!isSelfLearner) {
        await signOut(auth);
        
        // ✅ STRICT NAMING FIX: We no longer append random numbers to the Auth Alias.
        // Because Step 2 strictly enforces uniqueness, we can safely use the pure name.
        childAliasCache = `${warriorName.toLowerCase().trim()}@warrior.ainoclub.com`;
        childPinCache   = warriorPin;

        const childCred = await createUserWithEmailAndPassword(auth, childAliasCache, childPinCache);
        createdChildUid = childCred.user.uid;
        
        createdWarriorUids.push(createdChildUid);
        finalWelcomeName = warriorName;

        await UserSchemaManager.createWarrior(createdChildUid, {
          role: 'warrior', name: warriorName, warriorName, avatarUrl: '⚔️',
          guardianUids: [createdGuardianUid], orgId, pin: childPinCache, warriorPin: childPinCache,
          profile: {
            gradeLevel:        warriorGrade || 'Grade 3-4',
            motherTongue:      motherTongue || 'English',
            educationLanguage: educationLanguage || 'English',
            learningStyle:     'mixed',
            hobbies:           hobby ? [hobby] : [],
            preferredSubjects: [],
            superpower,
            weaknesses:        [],
            homeCountry:       '',
            residence:         '',
          },
        });

        // ─────────────────────────────────────────────────────────────
        // 🍞 LAYER 3: RETURN TO GUARDIAN FOR LINKING
        // ─────────────────────────────────────────────────────────────
        await signOut(auth);
        await signInWithEmailAndPassword(auth, cleanEmail, guardianPassword);

        await setDoc(doc(db, 'warrior_names', warriorName.toLowerCase().trim()), { guardianUid: createdGuardianUid }, { merge: true });
      }

      if (createdWarriorUids.length > 0 && createdGuardianUid) {
        await updateDoc(doc(db, 'organizations', orgId), {
          warriors: createdWarriorUids,
          updatedAt: new Date().toISOString(),
        });
        
        await updateDoc(doc(db, 'users', createdGuardianUid), {
          managedWarriors: createdWarriorUids,
          updatedAt: new Date().toISOString(),
        });
      }

      try { await sendWelcomeEmail(cleanEmail, guardianName, finalWelcomeName); } catch { }

      sessionStorage.setItem('isBrandNewUser', 'true');
      stopAllSounds();
      onSignUpSuccess();
      onClose();
      window.location.reload();

    } catch (err: any) {
      console.error('[EnhancedSignUpModal] Account creation failed:', err);
      playSound('error');

      // 🔥 ROLLBACK ENGINE: Destroys orphaned accounts if Firestore fails
      try {
        if (createdChildUid && childAliasCache && childPinCache) {
          if (auth.currentUser?.uid !== createdChildUid) {
            await signInWithEmailAndPassword(auth, childAliasCache, childPinCache);
          }
          if (auth.currentUser) await deleteUser(auth.currentUser);
        }
        
        if (createdGuardianUid && cleanEmail && guardianPassword) {
          if (auth.currentUser?.uid !== createdGuardianUid) {
            await signInWithEmailAndPassword(auth, cleanEmail, guardianPassword);
          }
          if (auth.currentUser) await deleteUser(auth.currentUser);
        }
      } catch (cleanupErr) {
        console.error("Rollback cleanup failed:", cleanupErr);
      }

      try { await signOut(auth); } catch { }

      if (stepRef.current === 8) {
        setStepSafe(7);
        setForgingFailed(true);
      }

      if (err.code === 'auth/email-already-in-use') {
        setError(tSafe('signUp.errors.partialSetup',
          'Your account was partially set up in a previous attempt. Please sign in with your email and password.'));
      } else {
        setError(err.message);
      }
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const showBackButton = step > 0 && (step < 8 || (step === 8 && forgingFailed));

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[1050] p-4">

      <datalist id="languages-list">
        {WORLD_LANGUAGES.map(lang => <option key={lang} value={lang} />)}
      </datalist>

      <div className="bg-white w-full max-w-md rounded-[32px] sm:rounded-[40px] shadow-2xl overflow-hidden flex flex-col relative animate-in zoom-in-95 duration-300">

        {/* ── TOP NAV BAR ────────────────────────────────────────────────── */}
        <div className="absolute top-4 w-full px-4 flex justify-between items-center z-50">
          <div className="w-10 flex-shrink-0">
            {showBackButton ? (
              <button
                onClick={prevStep}
                onMouseEnter={playHover}
                disabled={isSubmitting}
                className="w-8 h-8 bg-slate-100/90 backdrop-blur-sm border border-slate-200/50 rounded-full flex items-center justify-center text-slate-500 hover:bg-[#38B6FF] hover:text-white transition-colors active:scale-95"
              >
                <ChevronLeft size={20} className="-ml-0.5" />
              </button>
            ) : <div />}
          </div>

          <div className="flex items-center gap-2">
            <div ref={langDropdownRef} className="relative">
              <button
                type="button"
                onMouseEnter={playHover}
                onClick={() => { playSound('click'); setShowLangDropdown(v => !v); }}
                className="flex items-center gap-1.5 cursor-pointer px-3 py-1.5 rounded-full bg-slate-100/90 backdrop-blur-sm border border-slate-200/50 hover:bg-slate-200 transition-all text-[11px] sm:text-xs font-bold text-slate-700 select-none active:scale-95"
              >
                <img
                  src={`https://flagcdn.com/w20/${activeLanguageConfig.flagCode}.png`}
                  srcSet={`https://flagcdn.com/w40/${activeLanguageConfig.flagCode}.png 2x`}
                  width="16"
                  alt={activeLanguageConfig.label}
                  className="rounded-[2px] shadow-sm"
                />
                <span className="hidden xs:inline-block tracking-wide">{activeLanguageConfig.label}</span>
                <ChevronDown size={14} className={cn('text-slate-400 transition-transform', showLangDropdown && 'rotate-180')} />
              </button>

              {showLangDropdown && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setShowLangDropdown(false)} />
                  <div className="absolute right-0 mt-2 w-36 bg-white rounded-2xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.15)] border border-slate-100 p-1.5 z-50 animate-fadeIn origin-top">
                    {UI_LANGUAGES.map(lang => (
                      <button
                        key={lang.code}
                        type="button"
                        onMouseEnter={playHover}
                        onClick={() => { playSound('click'); setLanguage(lang.code); setShowLangDropdown(false); }}
                        className={cn(
                          'w-full flex items-center gap-3 px-3 py-2.5 text-[11px] sm:text-xs font-bold rounded-xl transition-colors text-left',
                          language === lang.code ? 'bg-blue-50 text-[#38B6FF]' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                        )}
                      >
                        <img
                          src={`https://flagcdn.com/w20/${lang.flagCode}.png`}
                          srcSet={`https://flagcdn.com/w40/${lang.flagCode}.png 2x`}
                          width="16"
                          alt={lang.label}
                          className="rounded-[2px] shadow-sm"
                        />
                        <span>{lang.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              onMouseEnter={playHover}
              onClick={() => { stopAllSounds(); playSound('click'); onClose(); }}
              disabled={isSubmitting}
              className="w-8 h-8 bg-slate-100/90 backdrop-blur-sm border border-slate-200/50 rounded-full flex items-center justify-center text-slate-500 hover:bg-red-500 hover:text-white transition-colors active:scale-95"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ── CONTENT BODY ────────────────────────────────────────────────── */}
        <div className="p-6 pt-16 pb-6 sm:pb-8 flex flex-col min-h-[550px] justify-between relative">

          {error && (
            <div className="absolute top-16 left-6 right-6 bg-red-100 border border-red-200 text-red-700 text-[11px] sm:text-xs font-bold px-4 py-3 rounded-2xl flex items-start gap-2 z-[60] animate-shake shadow-sm">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* ── STEP 0: WELCOME ──────────────────────────────────────────── */}
          {step === 0 && (
            <div className="flex flex-col items-center text-center h-full justify-between animate-in fade-in slide-in-from-bottom-4 mt-2">
              <div>
                <CharacterVideo name="aino-wave" />
                <h2 className="text-2xl sm:text-3xl font-black text-slate-900 mb-3 tracking-tight leading-tight">
                  {tSafe('signUp.welcome.titleVirtualMentor', "Hi! I'm Ms. Aino, your Virtual Mentor.")}
                </h2>
                <p className="text-sm text-slate-500 px-2 leading-relaxed font-medium">
                  {tSafe('signUp.welcome.subtitleRealPaper', 'Kids write on real paper. You snap a photo. I do the grading. You relax and celebrate!')}
                </p>
              </div>
              <div className="w-full mt-6">
                <button
                  onMouseEnter={playHover}
                  onClick={() => nextStep()}
                  className="w-full py-4 bg-gradient-to-r from-ainoclub-secondary to-ainoclub-primary hover:scale-[1.02] text-white rounded-2xl font-black text-lg active:scale-95 transition-all shadow-lg shadow-[#38B6FF]/30"
                >
                  {tSafe('signUp.welcome.getStarted', 'Get Started')}
                </button>
                <button
                  onMouseEnter={playHover}
                  onClick={() => { playSound('click'); onClose(); onSignInClick(); }}
                  className="mt-4 text-xs font-bold text-slate-400 hover:text-[#38B6FF] transition-colors uppercase tracking-widest"
                >
                  {tSafe('signUp.welcome.alreadyHaveAccount', 'Already have an account? Sign in')}
                </button>
              </div>
            </div>
          )}

          {/* ── STEP 1: ROLE ─────────────────────────────────────────────── */}
          {step === 1 && (
            <div className="flex flex-col items-center text-center h-full animate-in fade-in slide-in-from-bottom-4 mt-2">
              <CharacterVideo name="kipina-point" />
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 mb-6 tracking-tight">
                {tSafe('signUp.role.title', 'Who is setting up this account?')}
              </h2>
              <div className="w-full space-y-3">
                {[
                  { id: 'parent',       icon: '👩‍👧', label: tSafe('signUp.role.parent',  'Parent / Guardian') },
                  { id: 'teacher',      icon: '🧑‍🏫', label: tSafe('signUp.role.teacher', 'Teacher') },
                  { id: 'self-learner', icon: '🚀',   label: tSafe('signUp.role.learner', 'Self-Learner') },
                ].map(r => (
                  <button
                    key={r.id}
                    onMouseEnter={playHover}
                    onClick={() => {
                      setRoleSafe(r.id as 'parent' | 'teacher' | 'self-learner');
                      nextStep(r.id as 'parent' | 'teacher' | 'self-learner');
                    }}
                    className="w-full p-4 bg-slate-50 hover:bg-[#38B6FF]/10 border-2 border-slate-100 hover:border-[#38B6FF]/30 rounded-2xl flex items-center gap-4 text-left transition-all active:scale-[0.98] shadow-sm"
                  >
                    <span className="text-2xl">{r.icon}</span>
                    <span className="font-bold text-slate-700 text-base">{r.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ── STEP 2: WARRIOR NAME ─────────────────────────────────────── */}
          {step === 2 && (
            <div className="flex flex-col items-center text-center h-full justify-between animate-in fade-in slide-in-from-bottom-4 mt-2">
              <div className="w-full">
                <CharacterVideo name="kipina-point" />
                <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
                  {tSafe('signUp.warrior.nameTitle', "What is your Warrior's name?")}
                </h2>
                <input
                  autoFocus
                  type="text"
                  placeholder={tSafe('signUp.warrior.namePlaceholder', 'First Name')}
                  value={warriorName}
                  onChange={e => { setWarriorName(e.target.value.replace(/[^a-zA-Z0-9\s]/g, '')); setError(null); }}
                  onKeyDown={e => e.key === 'Enter' && warriorName.trim() && handleWarriorNameSubmit()}
                  className="w-full mt-6 text-center text-2xl font-black text-[#38B6FF] bg-[#38B6FF]/10 border-2 border-[#38B6FF]/20 rounded-2xl py-4 focus:outline-none focus:border-[#38B6FF] placeholder:text-[#38B6FF]/40 shadow-sm transition-all"
                />
              </div>
              <button
                onMouseEnter={playHover}
                onClick={handleWarriorNameSubmit}
                disabled={!warriorName.trim() || isSubmitting}
                className="w-full mt-6 py-4 bg-[#38B6FF] text-white rounded-2xl font-black text-lg disabled:opacity-50 disabled:grayscale active:scale-95 transition-all shadow-md"
              >
                {isSubmitting ? <Loader2 className="animate-spin mx-auto" /> : tSafe('common.next', 'Next')}
              </button>
            </div>
          )}

          {/* ── STEP 3: GRADE ────────────────────────────────────────────── */}
          {step === 3 && (
            <div className="flex flex-col items-center text-center h-full animate-in fade-in slide-in-from-bottom-4 mt-2">
              <CharacterVideo name="kipina-point" />
              <h2 className="text-2xl font-black text-slate-900 mb-6 tracking-tight leading-tight px-4">
                {tSafe('signUp.grade.title', 'What grade is {{name}} in?', { name: warriorName || 'your Warrior' })}
              </h2>
              <div className="w-full grid grid-cols-2 gap-3">
                {['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6'].map(grade => (
                  <button
                    key={grade}
                    onMouseEnter={playHover}
                    onClick={() => { setWarriorGrade(grade); nextStep(); }}
                    className="p-4 bg-slate-50 hover:bg-[#38B6FF]/10 border-2 border-slate-100 hover:border-[#38B6FF]/30 rounded-2xl font-black text-slate-700 transition-all active:scale-[0.98] shadow-sm"
                  >
                    {tSafe(`signUp.grade.${grade.replace(' ', '')}`, grade)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ── STEP 4: QUICK PROFILE ────────────────────────────────────── */}
          {step === 4 && (
            <div className="flex flex-col items-center text-center h-full justify-between animate-in fade-in slide-in-from-bottom-4 mt-2">
              <div className="w-full">
                <CharacterVideo name="kipina-jump" />
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 mb-6 tracking-tight px-2">
                  {role === 'self-learner'
                    ? tSafe('signUp.profile.titleSelf', 'Tell Ms. Aino about yourself!')
                    : tSafe('signUp.profile.titleParent', 'Tell Ms. Aino about {{name}}!', { name: warriorName })}
                </h2>
                <div className="space-y-4 text-left">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2">
                        {tSafe('signUp.profile.educationLang', 'School Language')}
                      </label>
                      <input
                        type="text" list="languages-list" value={educationLanguage}
                        onChange={e => setEducationLanguage(e.target.value)}
                        placeholder={tSafe('signUp.profile.langPlaceholder', 'e.g. English')}
                        className="w-full p-3.5 bg-slate-50 border-2 border-slate-100 rounded-xl outline-none focus:border-[#38B6FF] font-bold text-slate-700 text-sm shadow-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2">
                        {tSafe('signUp.profile.motherTongue', 'Home Language')}
                      </label>
                      <input
                        type="text" list="languages-list" value={motherTongue}
                        onChange={e => setMotherTongue(e.target.value)}
                        placeholder={tSafe('signUp.profile.langPlaceholder', 'e.g. Spanish')}
                        className="w-full p-3.5 bg-slate-50 border-2 border-slate-100 rounded-xl outline-none focus:border-[#38B6FF] font-bold text-slate-700 text-sm shadow-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2 flex items-center gap-1">
                        <Heart size={10} className="text-rose-400" />
                        {tSafe('signUp.profile.hobby', 'Main Hobby')}
                      </label>
                      <input
                        type="text" value={hobby}
                        onChange={e => setHobby(e.target.value)}
                        placeholder={tSafe('signUp.profile.hobbyPlaceholder', 'e.g. Drawing')}
                        className="w-full p-3.5 bg-slate-50 border-2 border-slate-100 rounded-xl outline-none focus:border-rose-400 font-bold text-slate-700 text-sm shadow-sm"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2 flex items-center gap-1">
                        <Sparkles size={10} className="text-amber-400" />
                        {tSafe('signUp.profile.superpower', 'Superpower')}
                      </label>
                      <input
                        type="text" value={superpower}
                        onChange={e => setSuperpower(e.target.value)}
                        placeholder={tSafe('signUp.profile.powerPlaceholder', 'e.g. Math, Coding')}
                        className="w-full p-3.5 bg-slate-50 border-2 border-slate-100 rounded-xl outline-none focus:border-amber-400 font-bold text-slate-700 text-sm shadow-sm"
                      />
                    </div>
                  </div>
                </div>
              </div>
              <button
                onMouseEnter={playHover}
                onClick={() => nextStep()}
                className="w-full mt-6 py-4 bg-[#38B6FF] text-white rounded-2xl font-black text-lg active:scale-95 transition-all shadow-md"
              >
                {tSafe('common.next', 'Next')}
              </button>
            </div>
          )}

          {/* ── STEP 5: WARRIOR PIN ──────────────────────────────────────── */}
          {step === 5 && (
            <div className="flex flex-col items-center text-center h-full justify-between animate-in fade-in slide-in-from-bottom-4 mt-2">
              <div className="w-full">
                <CharacterVideo name="kipina-jump" />
                <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
                  {tSafe('signUp.pin.title', 'Create a Secret PIN')}
                </h2>
                <p className="text-sm text-slate-500 mb-6 font-medium px-4">
                  {tSafe('signUp.pin.subtitleSafely', 'They will use this to log into their Quest Board safely.')}
                </p>
                <div className="relative">
                  <input
                    autoFocus
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="000000"
                    value={warriorPin}
                    onChange={e => { setWarriorPin(e.target.value.replace(/\D/g, '')); setError(null); }}
                    onKeyDown={e => e.key === 'Enter' && warriorPin.length === 6 && nextStep()}
                    className="w-full text-center tracking-[0.5em] sm:tracking-[0.8em] text-3xl sm:text-4xl font-black text-[#38B6FF] bg-[#38B6FF]/10 border-2 border-[#38B6FF]/20 rounded-2xl py-4 focus:outline-none focus:border-[#38B6FF] placeholder:text-[#38B6FF]/40 shadow-sm transition-all pr-12"
                  />
                  <button
                    onMouseEnter={playHover}
                    onClick={() => { playSound('click'); setShowPin(v => !v); }}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#38B6FF]/60 hover:text-[#38B6FF]"
                  >
                    {showPin ? <EyeOff size={24} /> : <Eye size={24} />}
                  </button>
                </div>
              </div>
              <button
                onMouseEnter={playHover}
                onClick={() => nextStep()}
                disabled={warriorPin.length < 6}
                className="w-full mt-6 py-4 bg-[#38B6FF] text-white rounded-2xl font-black text-lg disabled:opacity-50 disabled:grayscale active:scale-95 transition-all shadow-md"
              >
                {tSafe('common.next', 'Next')}
              </button>
              <p className="text-[10px] text-slate-400 mt-2 font-medium">
                {tSafe('signUp.pin.hint', 'Enter exactly 6 digits')}
              </p>
            </div>
          )}

          {/* ── STEP 6: GUARDIAN CREDENTIALS ────────────────────────────── */}
          {step === 6 && (
            <div className="flex flex-col h-full justify-between animate-in fade-in slide-in-from-bottom-4 mt-2">
              <div className="w-full">
                <CharacterVideo name="kipina-loading" />
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 mb-5 text-center tracking-tight">
                  {role === 'self-learner'
                    ? tSafe('signUp.guardian.titleLearner', "Awesome! Let's save your profile.")
                    : tSafe('signUp.guardian.titleParent', "Awesome! Let's save {{name}}'s profile.", { name: warriorName })}
                </h2>
                <div className="space-y-3">
                  <input
                    type="text"
                    placeholder={tSafe('signUp.guardian.namePlaceholderGdpr', 'Your Name/Nickname')}
                    value={guardianName}
                    onChange={e => { setGuardianName(e.target.value); setError(null); }}
                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3.5 sm:py-4 font-bold text-slate-700 focus:outline-none focus:border-[#38B6FF] focus:bg-white transition-all shadow-sm"
                  />
                  <input
                    type="email"
                    inputMode="email"
                    placeholder={tSafe('signUp.guardian.emailPlaceholder', 'Your Email Address')}
                    value={guardianEmail}
                    onChange={e => { setGuardianEmail(e.target.value); setError(null); }}
                    className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3.5 sm:py-4 font-bold text-slate-700 focus:outline-none focus:border-[#38B6FF] focus:bg-white transition-all shadow-sm"
                  />
                  <div className="relative">
                    <input
                      type={showGuardianPassword ? 'text' : 'password'}
                      placeholder={tSafe('signUp.guardian.passPlaceholder', 'Create a Password (6+ chars)')}
                      value={guardianPassword}
                      onChange={e => { setGuardianPassword(e.target.value); setError(null); }}
                      onKeyDown={e => e.key === 'Enter' && handleSendOtp()}
                      className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl px-4 py-3.5 sm:py-4 font-bold text-slate-700 focus:outline-none focus:border-[#38B6FF] focus:bg-white transition-all shadow-sm pr-12"
                    />
                    <button
                      type="button"
                      onMouseEnter={playHover}
                      onClick={() => { playSound('click'); setShowGuardianPassword(v => !v); }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#38B6FF]"
                    >
                      {showGuardianPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                    </button>
                  </div>
                </div>
              </div>
              <div className="mt-6 w-full">
                <button
                  onMouseEnter={playHover}
                  onClick={handleSendOtp}
                  disabled={isSubmitting}
                  className="w-full py-4 bg-[#38B6FF] hover:bg-[#20A4F3] text-white rounded-2xl font-black text-lg active:scale-95 transition-all shadow-lg shadow-[#38B6FF]/30 disabled:opacity-50 disabled:grayscale flex justify-center items-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="animate-spin" /> : tSafe('signUp.guardian.createAccountBtn', 'Create Account')}
                </button>
                <p className="text-[9px] sm:text-[10px] text-slate-400 text-center mt-3 sm:mt-4 leading-relaxed px-2 font-medium">
                  {tSafe('signUp.legal.agreementProfile', 'By creating an account, you agree to the AinoClub Terms of Service and Privacy Policy, including the processing of educational images by our system.')}
                </p>
              </div>
            </div>
          )}

          {/* ── STEP 7: OTP ──────────────────────────────────────────────── */}
          {step === 7 && (
            <div className="flex flex-col items-center text-center h-full justify-between animate-in fade-in slide-in-from-bottom-4 mt-2">
              <div className="w-full">
                <CharacterVideo name="kipina-point" />
                <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
                  {tSafe('signUp.otp.title', 'Check your inbox!')}
                </h2>
                <p className="text-sm text-slate-500 mb-6 font-medium px-4 leading-relaxed">
                  {tSafe('signUp.otp.subtitle', 'I just sent a 6-digit code to:')}<br />
                  <strong className="text-[#38B6FF]">{guardianEmail}</strong>
                </p>
                <input
                  autoFocus
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={e => { setOtpCode(e.target.value.replace(/\D/g, '')); setError(null); }}
                  onKeyDown={e => e.key === 'Enter' && otpCode.length === 6 && handleVerifyAndSubmit()}
                  className="w-full text-center tracking-[0.5em] sm:tracking-[0.8em] text-3xl sm:text-4xl font-black text-[#38B6FF] bg-[#38B6FF]/10 border-2 border-[#38B6FF]/20 rounded-2xl py-4 focus:outline-none focus:border-[#38B6FF] placeholder:text-[#38B6FF]/40 shadow-sm transition-all"
                />
              </div>
              <button
                onMouseEnter={playHover}
                onClick={handleVerifyAndSubmit}
                disabled={otpCode.length !== 6 || isSubmitting}
                className="w-full mt-6 py-4 bg-[#38B6FF] text-white rounded-2xl font-black text-lg disabled:opacity-50 disabled:grayscale active:scale-95 transition-all shadow-md flex justify-center items-center gap-2"
              >
                {isSubmitting ? <Loader2 className="animate-spin" /> : tSafe('signUp.otp.verifyBtn', 'Verify & Launch')}
              </button>
            </div>
          )}

          {/* ── STEP 8: FORGING ──────────────────────────────────────────── */}
          {step === 8 && (
            <div className="flex flex-col items-center justify-center text-center h-full animate-in fade-in slide-in-from-bottom-4 py-10 mt-2">
              <CharacterVideo name="kipina-loading" />
              {forgingFailed ? (
                <>
                  <h2 className="text-2xl sm:text-3xl font-black text-red-500 mb-3 mt-4 tracking-tight">
                    {tSafe('signUp.forging.failedTitle', 'Something went wrong...')}
                  </h2>
                  <p className="text-sm font-bold text-slate-500 px-4">
                    {tSafe('signUp.forging.failedSubtitle', 'Tap the back arrow to retry. Your code is still valid.')} 
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-2xl sm:text-3xl font-black text-[#38B6FF] mb-3 mt-4 animate-pulse tracking-tight">
                    {tSafe('signUp.forging.title', 'Forging your adventure...')}
                  </h2>
                  <p className="text-sm font-bold text-slate-500">
                    {tSafe('signUp.forging.subtitleProfile', "Preparing Ms. Aino's desk... Generating Warrior Profile...")}
                  </p>
                </>
              )}
            </div>
          )}

        </div>
      </div>
    </div>
  );
};

export default EnhancedSignUpModal;