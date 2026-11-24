/**
 * MediFlow DZ — Login View, Password Recovery & Forced Change Engine
 * Medical-themed authentication view with show/hide password,
 * offline emergency administrator recovery, employee reset assistance,
 * and email verification recovery.
 */

import React, { useState, useEffect } from 'react';
import logoImg from '../../assets/logo.webp';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageFlag } from '../common/FlagIcons';
import { AuthService } from '../../services/authService';
import {
  Lock,
  User,
  KeyRound,
  AlertCircle,
  LogIn,
  Shield,
  Eye,
  EyeOff,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  ArrowLeft,
  Mail,
  AlertTriangle,
  HelpCircle,
  Check,
} from 'lucide-react';

export function LoginView() {
  const { login, forcedPasswordChangeState, isSoloEdition, editionName } = useAuth();
  const { t, language, setLanguage } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(t('auth.fillRequired', "Veuillez saisir votre nom d'utilisateur et votre mot de passe."));
      return;
    }

    setError(null);
    setSuccessNotice(null);
    setIsSubmitting(true);

    try {
      const res = await login(username, password);
      if (!res.success) {
        setError(res.error || t('auth.wrongPassword', 'Mot de passe incorrect.'));
      } else if (res.mustChangePassword) {
        // Will be intercepted by ForcedPasswordChangeModal
        setError(null);
      }
    } catch (err: any) {
      setError(err?.message || t('auth.loginError', 'Erreur lors de la connexion.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="h-dvh w-full flex flex-col lg:flex-row bg-white dark:bg-slate-950 select-none overflow-hidden"
    >
      {/* Left Visual Panel — Soft gray-blue canvas with brand header & medical workspace illustration */}
      <div className="hidden lg:flex lg:w-[50%] xl:w-[52%] h-full bg-[#EAEEF4] dark:bg-slate-900 flex-col justify-between p-6 xl:p-8 relative overflow-hidden">
        {/* Brand Lockup — Centered in grey frame */}
        <div className="w-full flex items-center justify-center z-10 pt-2">
          <img
            src={logoImg}
            alt="MediFlow DZ"
            className="h-32 xl:h-40 w-auto max-w-[480px] object-contain drop-shadow-xs mx-auto"
          />
        </div>

        {/* Center 3D-Styled Vector Medical Workspace Illustration */}
        <div className="flex-1 min-h-0 flex items-center justify-center relative z-10 w-full px-2 py-1">
          <svg
            viewBox="50 70 525 400"
            className="w-full max-w-[700px] 2xl:max-w-[820px] max-h-[76vh] h-auto drop-shadow-md mx-auto"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="MediFlow DZ Medical Workspace Illustration"
          >
            <defs>
              <linearGradient id="archBg" x1="340" y1="80" x2="340" y2="450" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F8FAFC" stopOpacity="0.92" />
                <stop offset="100%" stopColor="#DCE8F8" stopOpacity="0.7" />
              </linearGradient>
              <linearGradient id="archAccent" x1="260" y1="100" x2="490" y2="440" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#D0E4FF" />
                <stop offset="100%" stopColor="#93C5FD" stopOpacity="0.55" />
              </linearGradient>
              <linearGradient id="blueShelf" x1="80" y1="120" x2="210" y2="450" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2584F4" />
                <stop offset="100%" stopColor="#0D5BD9" />
              </linearGradient>
              <linearGradient id="chairBlue" x1="210" y1="220" x2="345" y2="445" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#227BF2" />
                <stop offset="100%" stopColor="#0C4EB8" />
              </linearGradient>
              <linearGradient id="coatShade" x1="250" y1="230" x2="345" y2="355" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#CFE3FC" />
              </linearGradient>
              <linearGradient id="pantsShade" x1="270" y1="335" x2="395" y2="435" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1D6CE0" />
                <stop offset="100%" stopColor="#0F4699" />
              </linearGradient>
              <linearGradient id="skinTone" x1="265" y1="155" x2="320" y2="230" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFCAA6" />
                <stop offset="100%" stopColor="#F39F72" />
              </linearGradient>
              <linearGradient id="leafGrad" x1="450" y1="200" x2="540" y2="390" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2FB67C" />
                <stop offset="100%" stopColor="#13795B" />
              </linearGradient>
              <linearGradient id="potGrad" x1="468" y1="382" x2="528" y2="446" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="100%" stopColor="#94A3B8" />
              </linearGradient>
            </defs>

            {/* Soft Floor Shadow */}
            <ellipse cx="320" cy="452" rx="250" ry="16" fill="#CBD5E1" fillOpacity="0.65" />

            {/* Soft Circular Arch Backdrop */}
            <path
              d="M210 448V240C210 146 278 78 368 78C458 78 522 146 522 240V448H210Z"
              fill="url(#archAccent)"
            />
            <path
              d="M192 448V245C192 155 256 90 342 90C428 90 490 155 490 245V448H192Z"
              fill="url(#archBg)"
            />

            {/* Molecular / Medical Decorative Nodes Behind Left Shelf */}
            <g opacity="0.88">
              <line x1="106" y1="170" x2="144" y2="205" stroke="#2584F4" strokeWidth="6" strokeLinecap="round" />
              <line x1="90" y1="242" x2="144" y2="235" stroke="#2584F4" strokeWidth="6" strokeLinecap="round" />
              <line x1="102" y1="380" x2="145" y2="352" stroke="#2584F4" strokeWidth="6" strokeLinecap="round" />
              <circle cx="98" cy="164" r="20" fill="#1D76EA" />
              <circle cx="98" cy="164" r="9" fill="#93C5FD" />
              <circle cx="76" cy="240" r="18" fill="#3B82F6" />
              <circle cx="76" cy="240" r="7" fill="#DBEAFE" />
              <circle cx="115" cy="236" r="24" fill="#1D76EA" />
              <circle cx="115" cy="236" r="10" fill="#BFDBFE" />
              <circle cx="96" cy="382" r="32" fill="#2584F4" />
              <circle cx="96" cy="382" r="22" fill="#93C5FD" />
              <path d="M96 364V382L108 390" stroke="#1E40AF" strokeWidth="4" strokeLinecap="round" />
            </g>

            {/* Left Blue Medical Shelving Unit */}
            <g>
              {/* Main Vertical Pillar */}
              <rect x="135" y="130" width="22" height="318" rx="11" fill="url(#blueShelf)" />
              {/* Shelf Outer Frame */}
              <rect x="146" y="160" width="60" height="288" rx="8" stroke="url(#blueShelf)" strokeWidth="8" fill="#E0EEFF" fillOpacity="0.45" />
              {/* Shelf Horizontal Dividers */}
              <rect x="122" y="216" width="88" height="10" rx="5" fill="#1B6FE0" />
              <rect x="108" y="294" width="102" height="10" rx="5" fill="#1B6FE0" />
              <rect x="122" y="366" width="88" height="10" rx="5" fill="#1B6FE0" />
              <rect x="115" y="438" width="102" height="10" rx="5" fill="#0F52BA" />

              {/* Books & Medical Binders on Shelves */}
              {/* Top Shelf */}
              <rect x="164" y="176" width="10" height="38" rx="2" fill="#38BDF8" />
              <rect x="176" y="172" width="11" height="42" rx="2" fill="#1E40AF" />
              <rect x="189" y="178" width="9" height="36" rx="2" fill="#60A5FA" />
              {/* Second Shelf */}
              <rect x="158" y="256" width="38" height="9" rx="2" fill="#1D4ED8" />
              <rect x="160" y="266" width="34" height="8" rx="2" fill="#60A5FA" />
              <rect x="156" y="275" width="40" height="9" rx="2" fill="#93C5FD" />
              {/* Third Shelf */}
              <rect x="162" y="314" width="32" height="48" rx="4" fill="#93C5FD" />
              <rect x="167" y="320" width="22" height="36" rx="2" fill="#DBEAFE" />
              {/* Bottom Shelf */}
              <rect x="158" y="396" width="38" height="10" rx="2" fill="#2563EB" />
              <rect x="160" y="408" width="35" height="9" rx="2" fill="#60A5FA" />
              <rect x="156" y="419" width="40" height="10" rx="2" fill="#1E3A8A" />
            </g>

            {/* Stationary Holder on Floor Left of Chair */}
            <g>
              <path d="M214 408L228 402L221 430L208 426Z" fill="#F97316" />
              <path d="M225 398L233 400L228 430L220 429Z" fill="#1E293B" />
              <path d="M210 418H236L232 448H214L210 418Z" fill="#93C5FD" fillOpacity="0.85" stroke="#3B82F6" strokeWidth="2" />
            </g>

            {/* Wall Clock */}
            <g>
              <circle cx="388" cy="176" r="14" stroke="#60A5FA" strokeWidth="3" fill="none" />
              <circle cx="388" cy="212" r="35" fill="#1D76EA" />
              <circle cx="388" cy="212" r="28" fill="#E0F2FE" />
              {/* Clock Ticks */}
              <line x1="388" y1="188" x2="388" y2="193" stroke="#1E3A8A" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="388" y1="231" x2="388" y2="236" stroke="#1E3A8A" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="364" y1="212" x2="369" y2="212" stroke="#1E3A8A" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="407" y1="212" x2="412" y2="212" stroke="#1E3A8A" strokeWidth="2.5" strokeLinecap="round" />
              {/* Clock Hands */}
              <path d="M378 205L388 212L401 200" stroke="#0F172A" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="388" cy="212" r="3.5" fill="#0F172A" />
            </g>

            {/* Potted Medical Office Plant on Right */}
            <g>
              {/* Stems */}
              <path d="M498 390C498 340 482 280 468 232" stroke="#155E75" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M498 390C504 335 516 270 524 218" stroke="#155E75" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M498 390C490 355 466 328 450 305" stroke="#155E75" strokeWidth="3" strokeLinecap="round" />
              {/* Leaves */}
              <ellipse cx="466" cy="230" rx="18" ry="12" transform="rotate(-25 466 230)" fill="url(#leafGrad)" />
              <ellipse cx="508" cy="212" rx="16" ry="24" transform="rotate(15 508 212)" fill="url(#leafGrad)" />
              <ellipse cx="534" cy="252" rx="20" ry="13" transform="rotate(-30 534 252)" fill="url(#leafGrad)" />
              <ellipse cx="484" cy="268" rx="19" ry="13" transform="rotate(25 484 268)" fill="#22A06B" />
              <ellipse cx="450" cy="306" rx="22" ry="14" transform="rotate(-15 450 306)" fill="url(#leafGrad)" />
              <ellipse cx="526" cy="302" rx="21" ry="13" transform="rotate(20 526 302)" fill="#1F9D68" />
              <ellipse cx="468" cy="348" rx="21" ry="13" transform="rotate(28 468 348)" fill="url(#leafGrad)" />
              <ellipse cx="532" cy="345" rx="20" ry="13" transform="rotate(-24 532 345)" fill="url(#leafGrad)" />
              {/* Ceramic Pot */}
              <path d="M472 384H524L516 444C515 447 512 449 508 449H488C484 449 481 447 480 444L472 384Z" fill="url(#potGrad)" />
              <ellipse cx="498" cy="384" rx="26" ry="5" fill="#64748B" />
            </g>

            {/* Ergonomic Blue Office Chair (Back & Base) */}
            <g>
              {/* Chair Base & Wheels */}
              <rect x="282" y="396" width="14" height="38" rx="4" fill="#0F4699" />
              <path d="M244 438H334" stroke="#0F4699" strokeWidth="9" strokeLinecap="round" />
              <circle cx="246" cy="445" r="6" fill="#1E3A8A" />
              <circle cx="289" cy="445" r="6" fill="#1E3A8A" />
              <circle cx="332" cy="445" r="6" fill="#1E3A8A" />
              {/* Chair Backrest & Headrest */}
              <rect x="228" y="218" width="56" height="24" rx="12" fill="#1B6FE0" />
              <rect x="220" y="236" width="76" height="145" rx="24" fill="url(#chairBlue)" />
              {/* Chair Seat Cushion */}
              <rect x="234" y="366" width="108" height="28" rx="14" fill="#1662CA" />
            </g>

            {/* Doctor Character */}
            <g>
              {/* Legs & Shoes */}
              <path d="M295 356L342 356L376 426H354L322 378H288V356Z" fill="url(#pantsShade)" />
              <path d="M276 362L322 362L334 428H312L296 382H276V362Z" fill="#1E56C5" />
              {/* White Medical Sneakers */}
              <path d="M352 424H378L398 438C402 440 400 446 394 446H350C346 446 345 442 346 438L352 424Z" fill="#F8FAFC" stroke="#93C5FD" strokeWidth="2" />
              <path d="M310 426H334L350 440C354 442 352 447 346 447H308C304 447 303 443 304 439L310 426Z" fill="#EFF6FF" stroke="#93C5FD" strokeWidth="2" />

              {/* Doctor Torso / Lab Coat & Light Blue Shirt */}
              <path
                d="M254 242C254 232 264 224 278 224H310C325 224 336 234 340 248L352 346H258L254 242Z"
                fill="url(#coatShade)"
              />
              {/* Inner Shirt & Tie Collar */}
              <path d="M284 224L296 258L310 224H284Z" fill="#60A5FA" />
              <path d="M293 232L297 262L301 232H293Z" fill="#1E40AF" />

              {/* Stethoscope Around Neck */}
              <path
                d="M274 226C268 254 272 288 294 294C316 298 326 266 314 230"
                stroke="#0284C7"
                strokeWidth="4.5"
                strokeLinecap="round"
                fill="none"
              />
              <ellipse cx="298" cy="296" rx="12" ry="9" fill="#38BDF8" stroke="#0369A1" strokeWidth="3" />
              <circle cx="272" cy="268" r="5" fill="#0284C7" />

              {/* Neck & Head */}
              <rect x="282" y="205" width="20" height="24" rx="8" fill="url(#skinTone)" />
              {/* Ear */}
              <circle cx="270" cy="186" r="9" fill="#F5A67E" />
              {/* Face */}
              <path
                d="M270 164C270 146 285 136 304 138C322 140 332 154 330 176C328 198 314 214 295 214C278 214 270 198 270 164Z"
                fill="url(#skinTone)"
              />
              {/* Soft Cheek Blush & Smile */}
              <ellipse cx="292" cy="190" rx="6" ry="3.5" fill="#F472B6" fillOpacity="0.35" />
              <path d="M298 196C303 200 310 199 314 195" stroke="#9A3412" strokeWidth="2.5" strokeLinecap="round" />

              {/* Styled Navy Blue Hair */}
              <path
                d="M266 176C260 154 268 130 292 126C306 123 328 126 336 140C344 152 336 166 326 162C314 156 296 154 282 162C278 168 276 176 272 180L266 176Z"
                fill="#0F3C8A"
              />
              <path
                d="M282 128C296 116 326 120 334 136"
                stroke="#2563EB"
                strokeWidth="5"
                strokeLinecap="round"
              />

              {/* Doctor Glasses */}
              <g>
                <rect x="284" y="168" width="20" height="15" rx="4" fill="#E0F2FE" fillOpacity="0.45" stroke="#0F2952" strokeWidth="3.2" />
                <rect x="310" y="170" width="19" height="15" rx="4" fill="#E0F2FE" fillOpacity="0.45" stroke="#0F2952" strokeWidth="3.2" />
                <line x1="304" y1="175" x2="310" y2="176" stroke="#0F2952" strokeWidth="3" />
                <line x1="272" y1="174" x2="284" y2="174" stroke="#0F2952" strokeWidth="3" />
                {/* Eyes */}
                <circle cx="295" cy="176" r="2.6" fill="#0F172A" />
                <circle cx="319" cy="178" r="2.6" fill="#0F172A" />
              </g>

              {/* Left Arm & Hand Resting Near Laptop */}
              <path
                d="M264 246C258 274 262 308 292 316L328 318"
                stroke="#DBEAFE"
                strokeWidth="22"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <ellipse cx="338" cy="318" rx="12" ry="7" fill="url(#skinTone)" />
            </g>

            {/* Chair Front Armrest */}
            <path
              d="M238 334H296C302 334 306 338 306 344C306 350 302 354 296 354H256L248 378H234L238 334Z"
              fill="#2584F4"
            />

            {/* Floating Desk Surface & Laptop */}
            <g>
              {/* Desk Top */}
              <rect x="274" y="324" width="166" height="8" rx="4" fill="#E2E8F0" />
              <rect x="284" y="332" width="146" height="5" rx="2.5" fill="#93C5FD" />
              {/* Primary Blue Medical Laptop */}
              <path
                d="M324 274C325 270 329 267 334 267H394C399 267 402 271 401 276L390 322H314L324 274Z"
                fill="#1D76EA"
                stroke="#EFF6FF"
                strokeWidth="3"
              />
              {/* Laptop Apple/Medical Emblem */}
              <circle cx="358" cy="291" r="6" fill="#DBEAFE" />
              <circle cx="356" cy="305" r="4" fill="#93C5FD" />
              {/* Secondary Screen / Tablet Stand on Desk */}
              <path d="M402 324L426 286L432 288L409 324H402Z" fill="#1E40AF" />
              <rect x="372" y="320" width="48" height="4" rx="2" fill="#1E3A8A" />
            </g>
          </svg>
        </div>

        <div />
      </div>

      {/* Right Login Panel — Crisp white surface with clean outlined inputs */}
      <div className="w-full lg:w-[50%] xl:w-[48%] h-full flex flex-col justify-between bg-white dark:bg-slate-950 px-6 py-4 sm:px-12 sm:py-6 xl:px-16 overflow-hidden">
        {/* Top Header Bar (Language Switcher) */}
        <header className="w-full flex items-center justify-end">
          <button
            type="button"
            onClick={() => setLanguage(language === 'fr' ? 'ar' : 'fr')}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-2 text-xs font-semibold cursor-pointer"
            title={language === 'fr' ? 'Passer en Arabe (العربية)' : 'Passer en Français (FR)'}
            aria-label={language === 'fr' ? 'Passer en Arabe' : 'Passer en Français'}
          >
            <LanguageFlag lang={language === 'fr' ? 'ar' : 'fr'} className="w-5 h-3.5 rounded-xs" />
            <span>{language === 'fr' ? 'العربية' : 'Français'}</span>
          </button>
        </header>

        {/* Centered Form Container */}
        <main className="w-full max-w-[400px] mx-auto my-auto py-2">
          <div className="space-y-5 sm:space-y-6">
            {/* Greeting Title */}
            <div className="space-y-1.5">
              <h1 className="text-2xl sm:text-[28px] font-bold text-slate-800 dark:text-white tracking-tight leading-snug">
                {language === 'ar'
                  ? 'مرحباً بك في MediFlow DZ !'
                  : 'Bienvenue sur MediFlow DZ !'}
              </h1>
              <p
                data-testid="login-edition-label"
                className="text-xs font-semibold text-slate-500 dark:text-slate-400"
              >
                {editionName}
              </p>
            </div>

            {/* Success Notice if coming from password recovery */}
            {successNotice && (
              <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 rounded-lg text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5 animate-fade-in">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{successNotice}</span>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 rounded-lg text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 animate-fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Username / Email Input Box */}
              <div className="relative group">
                <div className="flex items-center w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-3 transition-all focus-within:border-[#3B5BDB] focus-within:ring-2 focus-within:ring-[#3B5BDB]/15">
                  <Mail className="w-4 h-4 text-slate-400 group-focus-within:text-[#3B5BDB] shrink-0 me-3 transition-colors" />
                  <div className="flex-1 min-w-0">
                    <label className="block text-[10px] font-medium text-slate-400 group-focus-within:text-[#3B5BDB] leading-none mb-1 transition-colors">
                      {t('auth.username', "Nom d'utilisateur")}
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={t('auth.usernamePlaceholder')}
                      className="w-full text-sm text-slate-800 dark:text-white bg-transparent border-none p-0 focus:outline-none focus:ring-0 placeholder:text-slate-400"
                      autoFocus
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Password Input Box */}
              <div className="relative group">
                <div className="flex items-center w-full rounded-lg border border-[#6378E3]/70 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-3 transition-all focus-within:border-[#3B5BDB] focus-within:ring-2 focus-within:ring-[#3B5BDB]/15">
                  <Lock className="w-4 h-4 text-[#4C6EF5] shrink-0 me-3 transition-colors" />
                  <div className="flex-1 min-w-0">
                    <label className="block text-[10px] font-medium text-[#4C6EF5] leading-none mb-1">
                      {t('auth.password', "Mot de passe")}
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full text-sm text-slate-800 dark:text-white bg-transparent border-none p-0 focus:outline-none focus:ring-0 placeholder:text-slate-400 font-mono"
                      required
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? t('common.hidePassword') : t('common.showPassword')}
                    className="ms-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Remember Me & Forgot Password Row */}
              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-[#1D58D8] focus:ring-[#1D58D8]/30 cursor-pointer"
                  />
                  <span>
                    {language === 'ar' ? 'تذكرني' : 'Se souvenir de moi'}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setIsRecoveryOpen(true);
                  }}
                  className="text-xs text-[#3B5BDB] hover:text-[#1D58D8] dark:text-blue-400 hover:underline font-medium cursor-pointer"
                >
                  {t('auth.forgotPassword')}
                </button>
              </div>

              {/* Primary Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#1D58D8] hover:bg-[#1648B8] active:bg-[#123B99] disabled:opacity-50 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
              >
                {isSubmitting ? (
                  <span>{t('auth.verifying')}</span>
                ) : (
                  <span>{t('auth.loginBtn')}</span>
                )}
              </button>
            </form>

            {/* Secondary Account / Recovery Prompt Line */}
            <div className="pt-1 text-xs text-slate-600 dark:text-slate-400">
              <span>
                {language === 'ar'
                  ? 'هل تحتاج إلى مساعدة في الدخول؟ '
                  : 'Besoin d’aide pour accéder à votre compte ? '}
              </span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setIsRecoveryOpen(true);
                }}
                className="font-semibold text-[#3B5BDB] hover:text-[#1D58D8] dark:text-blue-400 hover:underline cursor-pointer"
              >
                {language === 'ar' ? 'استعادة الحساب' : 'Récupérer un accès'}
              </button>
            </div>
          </div>
        </main>

        <div />
      </div>

      {/* Forced Password Change Modal */}
      {forcedPasswordChangeState && (
        <ForcedPasswordChangeModal
          targetUsername={forcedPasswordChangeState.user.username}
          targetDisplayName={forcedPasswordChangeState.user.displayName}
        />
      )}

      {/* Password Recovery Modal */}
      {isRecoveryOpen && (
        <PasswordRecoveryModal
          isSoloEdition={isSoloEdition}
          onClose={() => setIsRecoveryOpen(false)}
          onSuccess={(msg) => {
            setIsRecoveryOpen(false);
            setSuccessNotice(msg);
          }}
        />
      )}
    </div>
  );
}

/**
 * Forced Password Change Modal when logging in with temporary password
 */
function ForcedPasswordChangeModal({
  targetUsername,
  targetDisplayName,
}: {
  targetUsername: string;
  targetDisplayName: string;
}) {
  const { completeForcedPasswordChange, cancelForcedPasswordChange } = useAuth();
  const { t, dir } = useTranslation();
  const [currentTempPassword, setCurrentTempPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!newPassword || newPassword.length < 10) {
      setError(t('auth.minPasswordError'));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(t('auth.passwordMismatchError'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await completeForcedPasswordChange(newPassword, currentTempPassword || undefined);
      if (!res.success) {
        setError(res.error || t('auth.passwordUpdateError'));
      }
    } catch (err: any) {
      setError(err?.message || t('auth.passwordUpdateError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="med-card w-full max-w-md p-6 sm:p-8 rounded-2xl shadow-2xl space-y-5 animate-fade-in">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center p-3 bg-amber-50 dark:bg-amber-950/80 rounded-2xl text-amber-600 dark:text-amber-400 mb-1">
            <KeyRound className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {t('auth.forcedChangeTitle')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('auth.forcedChangeUserLabel')} <strong className="text-slate-800 dark:text-slate-200">{targetDisplayName}</strong> (<span dir="ltr">@{targetUsername}</span>)
          </p>
        </div>

        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl text-xs text-amber-800 dark:text-amber-300">
          {t('auth.forcedChangeNotice')}
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('auth.currentTempPasswordLabel')}
            </label>
            <input
              type="password"
              value={currentTempPassword}
              onChange={(e) => setCurrentTempPassword(e.target.value)}
              placeholder={t('auth.currentTempPasswordPlaceholder')}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('auth.newPermPasswordLabel')} *
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••••••"
                required
                autoFocus
                className="w-full ps-3 pe-10 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? t('common.hidePassword') : t('common.showPassword')}
                className="absolute end-3 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('auth.confirmNewPasswordLabel')} *
            </label>
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              required
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
            />
          </div>

          <div className="pt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={cancelForcedPasswordChange}
              className="px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            >
              {t('auth.cancelAndReturn')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 transition-all cursor-pointer shadow-md shadow-blue-500/20"
            >
              {isSubmitting ? t('auth.updating') : t('auth.setMyPasswordBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Password Recovery Interface with 3 Methods:
 * 1. Administrator offline emergency code
 * 2. Employee administrator-assisted recovery
 * 3. Email recovery (if configured)
 */
function PasswordRecoveryModal({
  onClose,
  onSuccess,
  isSoloEdition = false,
}: {
  onClose: () => void;
  onSuccess: (message: string) => void;
  isSoloEdition?: boolean;
}) {
  const { t, language, dir } = useTranslation();
  const [tab, setTab] = useState<'admin_emergency' | 'employee_assistance' | 'email'>('admin_emergency');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Admin Emergency Form State
  const [emergencyCode, setEmergencyCode] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [confirmIntent, setConfirmIntent] = useState(false);

  // Success state for newly generated emergency code
  const [generatedNewCode, setGeneratedNewCode] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  // Email recovery state
  const [email, setEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [newEmailPassword, setNewEmailPassword] = useState('');
  const [confirmEmailPassword, setConfirmEmailPassword] = useState('');
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [emailNotice, setEmailNotice] = useState<string | null>(null);

  const handleAdminEmergencySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!emergencyCode.trim()) {
      setError(t('auth.recoveryCodeRequired'));
      return;
    }

    if (!confirmIntent) {
      setError(t('auth.recoveryConfirmRequired'));
      return;
    }

    if (!newAdminPassword || newAdminPassword.length < 10) {
      setError(t('auth.minPasswordError'));
      return;
    }

    if (newAdminPassword !== confirmAdminPassword) {
      setError(t('auth.passwordMismatchError'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await AuthService.emergencyRecoverAdmin({
        recoveryCode: emergencyCode.trim(),
        newPassword: newAdminPassword,
        confirmIntent: true,
      });

      if (!res.success) {
        setError(res.error || t('auth.recoveryInvalidCode'));
      } else if (res.newRecoveryCode) {
        setGeneratedNewCode(res.newRecoveryCode);
      } else {
        onSuccess(t('auth.recoverySuccess'));
      }
    } catch (err: any) {
      setError(err?.message || t('auth.recoveryError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyNewCode = () => {
    if (!generatedNewCode) return;
    navigator.clipboard.writeText(generatedNewCode);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 3000);
  };

  const handleDownloadNewCode = () => {
    if (!generatedNewCode) return;
    const isAr = language === 'ar';
    const content = isAr
      ? `=========================================\nMEDIFLOW DZ — رمز الطوارئ للمسؤول\n=========================================\nالتاريخ: ${new Date().toLocaleString('ar-DZ')}\nرمز الاسترداد لمرة واحدة:\n\n${generatedNewCode}\n\nتنبيه: هذا الرمز سري للغاية وللاستخدام مرة واحدة فقط.\nاحتفظ به في مكان آمن ومغلق.\n=========================================`
      : `=========================================\nMEDIFLOW DZ — CODE DE SECOURS ADMINISTRATEUR\n=========================================\nDate: ${new Date().toLocaleString('fr-DZ')}\nCode de récupération unique:\n\n${generatedNewCode}\n\nATTENTION: Ce code est strictement confidentiel et à usage unique.\nConservez-le sous pli confidentiel dans un lieu sécurisé.\n=========================================`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediflow-code-secours-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintNewCode = () => {
    if (!generatedNewCode) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const isAr = language === 'ar';
    printWindow.document.write(`
      <html dir="${dir}">
        <head>
          <title>${isAr ? 'رمز الطوارئ — MediFlow DZ' : 'Code de Secours — MediFlow DZ'}</title>
          <style>
            body { font-family: monospace; padding: 40px; text-align: center; }
            .box { border: 2px dashed #000; padding: 30px; margin: 30px auto; max-width: 500px; }
            .code { font-size: 24px; font-weight: bold; letter-spacing: 2px; margin: 20px 0; direction: ltr; }
          </style>
        </head>
        <body>
          <h2>${isAr ? 'MediFlow DZ — رمز الطوارئ للمسؤول' : 'MediFlow DZ — Code de Secours Administrateur'}</h2>
          <p>${t('common.medicalClinic')}</p>
          <div class="box">
            <p>${isAr ? 'رمز الاسترداد للطوارئ (لاستخدام واحد) :' : "Code de récupération d'urgence (Usage unique) :"}</p>
            <div class="code">${generatedNewCode}</div>
            <p>${isAr ? `تم الإنشاء في ${new Date().toLocaleString('ar-DZ')}` : `Généré le ${new Date().toLocaleString('fr-DZ')}`}</p>
          </div>
          <p>${isAr ? 'احتفظ بهذه الوثيقة في مكان آمن وسري.' : 'Conservez ce document dans un endroit sûr et confidentiel.'}</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  // Email Recovery Handlers
  const handleRequestEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailNotice(null);

    if (!email.trim()) {
      setError(t('auth.emailRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await AuthService.requestEmailRecovery(email.trim());
      if (!res.success) {
        setError(res.error || t('auth.emailRecoveryUnavailable'));
      } else {
        setEmailNotice(res.message || t('auth.emailCodeSentDefault'));
        setEmailStep('verify');
      }
    } catch (err: any) {
      setError(err?.message || t('auth.emailRecoveryUnavailable'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyEmailCodeAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!emailCode.trim()) {
      setError(t('auth.verificationCodeRequired'));
      return;
    }

    if (!newEmailPassword || newEmailPassword.length < 10) {
      setError(t('auth.minPasswordError'));
      return;
    }

    if (newEmailPassword !== confirmEmailPassword) {
      setError(t('auth.passwordMismatchError'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await AuthService.verifyEmailRecovery({
        email: email.trim(),
        code: emailCode.trim(),
        newPassword: newEmailPassword,
      });

      if (!res.success) {
        setError(res.error || t('auth.recoveryInvalidCode'));
      } else {
        onSuccess(res.message || t('auth.recoverySuccess'));
      }
    } catch (err: any) {
      setError(err?.message || t('auth.recoveryError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="med-card w-full max-w-lg p-6 sm:p-8 rounded-2xl shadow-2xl space-y-6 my-8 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/80 rounded-xl text-blue-600 dark:text-blue-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t('auth.recoveryTitle')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('auth.recoverySubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* If New Code was generated, display it prominently */}
        {generatedNewCode ? (
          <div className="space-y-5 text-center py-2 animate-fade-in">
            <div className="inline-flex items-center justify-center p-3 bg-emerald-50 dark:bg-emerald-950/80 rounded-2xl text-emerald-600">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t('auth.recoverySuccess')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('auth.newEmergencyCodeHeading')}
              </p>
            </div>

            <div className="p-4 bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-300 dark:border-amber-800 rounded-xl space-y-2">
              <div dir="ltr" className="text-lg font-mono font-bold text-amber-900 dark:text-amber-200 tracking-wider select-all">
                {generatedNewCode}
              </div>
              <p className="text-2xs text-amber-700 dark:text-amber-400">
                {t('auth.newEmergencyCodeWarning')}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyNewCode}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isCopied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{isCopied ? t('common.copied') : t('common.copy')}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadNewCode}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{t('common.download')}</span>
              </button>

              <button
                type="button"
                onClick={handlePrintNewCode}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{t('common.print')}</span>
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onSuccess(t('auth.recoverySuccess'))}
                className="w-full py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl cursor-pointer"
              >
                {t('auth.loginWithNewPassword')}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTab('admin_emergency');
                }}
                className={`flex-1 py-2 px-2 rounded-lg transition-all text-center cursor-pointer ${
                  tab === 'admin_emergency'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {t('auth.recoveryTabEmergency')}
              </button>

              {!isSoloEdition && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setTab('employee_assistance');
                  }}
                  className={`flex-1 py-2 px-2 rounded-lg transition-all text-center cursor-pointer ${
                    tab === 'employee_assistance'
                      ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {t('auth.recoveryTabEmployee')}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setTab('email');
                }}
                className={`flex-1 py-2 px-2 rounded-lg transition-all text-center cursor-pointer ${
                  tab === 'email'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {t('auth.recoveryTabEmail')}
              </button>
            </div>

            {/* Error Message */}
            {error && (
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* TAB 1: Administrator Emergency Recovery Code (Offline) */}
            {tab === 'admin_emergency' && (
              <form onSubmit={handleAdminEmergencySubmit} className="space-y-4">
                <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-blue-800 dark:text-blue-300">
                  <strong>{t('auth.recoveryAdminNoticeTitle')}</strong> {t('auth.recoveryAdminNoticeBody')}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('auth.recoveryCodeLabel')} *
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    placeholder="MFDZ-XXXX-XXXX-XXXX-XXXX"
                    value={emergencyCode}
                    onChange={(e) => setEmergencyCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2.5 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white uppercase tracking-wider"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('auth.newAdminPasswordLabel')} *
                  </label>
                  <div className="relative">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      placeholder="••••••••••••"
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      className="w-full ps-3 pe-10 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                      aria-label={showAdminPassword ? t('common.hidePassword') : t('common.showPassword')}
                      className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('auth.confirmNewPasswordLabel')} *
                  </label>
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••••••"
                    value={confirmAdminPassword}
                    onChange={(e) => setConfirmAdminPassword(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                  />
                </div>

                {/* Deliberate Confirmation Checkbox */}
                <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmIntent}
                      onChange={(e) => setConfirmIntent(e.target.checked)}
                      className="mt-0.5 rounded text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      {t('auth.recoveryConfirmIntentLabel')}
                    </span>
                  </label>
                </div>

                <div className="pt-2 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    {t('common.back')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !confirmIntent}
                    className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 cursor-pointer shadow-md shadow-blue-500/20"
                  >
                    {isSubmitting ? t('auth.verifying') : t('auth.resetAndGenerateBtn')}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: Employee Reset Assistance */}
            {tab === 'employee_assistance' && (
              <div className="space-y-4 py-2">
                <div className="p-4 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 rounded-xl space-y-2 text-xs text-purple-900 dark:text-purple-200">
                  <h4 className="font-bold flex items-center gap-2 text-sm text-purple-950 dark:text-purple-100">
                    <KeyRound className="w-4 h-4 text-purple-600" />
                    {t('auth.employeeResetTitle')}
                  </h4>
                  <p>
                    {t('auth.employeeResetDesc')}
                  </p>
                </div>

                <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                  <div className="font-bold text-slate-900 dark:text-white">{t('auth.employeeResetStepsTitle')}</div>
                  <ol className="list-decimal ps-4 space-y-2">
                    <li>{t('auth.employeeResetStep1')}</li>
                    <li>{t('auth.employeeResetStep2')}</li>
                    <li>{t('auth.employeeResetStep3')}</li>
                    <li>{t('auth.employeeResetStep4')}</li>
                    <li>{t('auth.employeeResetStep5')}</li>
                  </ol>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl cursor-pointer"
                  >
                    {t('auth.understoodReturnBtn')}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: Email Recovery */}
            {tab === 'email' && (
              <div className="space-y-4">
                {/* Information banner on real email requirements */}
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300">
                  {t('auth.emailRecoveryNotice')}
                </div>

                {emailNotice && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    <span>{emailNotice}</span>
                  </div>
                )}

                {emailStep === 'request' ? (
                  <form onSubmit={handleRequestEmailCode} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t('auth.emailRegisteredLabel')} *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                        <input
                          type="email"
                          required
                          dir="ltr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="votre.email@cabinet.dz"
                          className="w-full ps-9 pe-3 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                          autoFocus
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 rounded-xl cursor-pointer"
                      >
                        {t('common.back')}
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 cursor-pointer shadow-md shadow-blue-500/20"
                      >
                        {isSubmitting ? t('auth.sending') : t('auth.requestCodeBtn')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyEmailCodeAndReset} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t('auth.verificationCodeLabel')} *
                      </label>
                      <input
                        type="text"
                        required
                        dir="ltr"
                        value={emailCode}
                        onChange={(e) => setEmailCode(e.target.value)}
                        placeholder="839201"
                        maxLength={8}
                        className="w-full px-3 py-2.5 font-mono text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white text-center tracking-widest font-bold"
                        autoFocus
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t('auth.newPermPasswordLabel')} *
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="••••••••••••"
                        value={newEmailPassword}
                        onChange={(e) => setNewEmailPassword(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {t('auth.confirmNewPasswordLabel')} *
                      </label>
                      <input
                        type="password"
                        required
                        placeholder="••••••••••••"
                        value={confirmEmailPassword}
                        onChange={(e) => setConfirmEmailPassword(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white"
                      />
                    </div>

                    <div className="pt-2 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setEmailStep('request')}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 rounded-xl cursor-pointer"
                      >
                        {t('common.back')}
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-6 py-2.5 text-xs font-bold text-white btn-brand-primary rounded-xl disabled:opacity-50 cursor-pointer shadow-md shadow-blue-500/20"
                      >
                        {isSubmitting ? t('auth.verifying') : t('auth.validateNewPasswordBtn')}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function LockScreenModal() {
  const { session, unlockSession, logout } = useAuth();
  const { t, language, dir } = useTranslation();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!session || !session.isLocked) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError(language === 'ar' ? 'يرجى إدخال كلمة المرور.' : 'Veuillez saisir votre mot de passe.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const res = await unlockSession(password);
      if (!res.success) {
        setError(res.error || t('auth.wrongPassword', 'Mot de passe incorrect.'));
      }
    } catch (err: any) {
      setError(err?.message || (language === 'ar' ? 'حدث خطأ أثناء فتح القفل.' : 'Erreur lors du déverrouillage.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="med-card w-full max-w-md p-6 sm:p-8 rounded-2xl shadow-2xl space-y-6 text-center animate-fade-in">
        <div className="inline-flex items-center justify-center p-4 bg-amber-50 dark:bg-amber-950/80 rounded-2xl text-amber-600 dark:text-amber-400">
          <Lock className="w-8 h-8" />
        </div>

        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t('auth.sessionLocked')}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t('auth.activeUser')} <strong className="text-slate-800 dark:text-slate-200">{session.displayName}</strong> ({session.username})
          </p>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-4 text-start">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {t('auth.unlockPrompt')}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full ps-9 pe-10 py-2.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none dark:text-white font-mono"
                autoFocus
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              {t('auth.switchAccount')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors shadow-md shadow-blue-500/20 cursor-pointer"
            >
              {isSubmitting ? t('auth.unlocking') : t('auth.unlockBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
