import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { UpdateStateData, UpdateProgressData } from '../../types/electron';

export const UpdateNotificationModal: React.FC = () => {
  const { t, dir } = useTranslation();
  const [updateState, setUpdateState] = useState<UpdateStateData | null>(null);
  const [progress, setProgress] = useState<UpdateProgressData | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showPostponedNotice, setShowPostponedNotice] = useState(false);

  useEffect(() => {
    if (!window.electronAPI) return;

    // Fetch initial state
    window.electronAPI.getUpdateState?.().then((res) => {
      if (res?.success && res.state) {
        setUpdateState(res.state);
        if (res.state.status === 'available' || res.state.status === 'downloaded') {
          setIsOpen(true);
        }
      }
    }).catch(() => {});

    // Subscribe to status events
    const unsubStatus = window.electronAPI.onUpdateStatus?.((data: UpdateStateData) => {
      setUpdateState(data);

      if (data.status === 'available') {
        setIsOpen(true);
        setIsMinimized(false);
      } else if (data.status === 'downloading') {
        setIsDownloading(true);
        setIsOpen(true);
      } else if (data.status === 'downloaded') {
        setIsDownloading(false);
        setIsOpen(true);
        setIsMinimized(false);
      } else if (data.status === 'error' && isDownloading) {
        setIsDownloading(false);
      }
    });

    // Subscribe to progress events
    const unsubProgress = window.electronAPI.onUpdateProgress?.((progData: UpdateProgressData) => {
      setProgress(progData);
      setIsDownloading(true);
    });

    return () => {
      unsubStatus?.();
      unsubProgress?.();
    };
  }, [isDownloading]);

  if (!isOpen || !updateState) return null;

  // Don't display anything if no update is available and not in downloading/downloaded state
  if (
    updateState.status !== 'available' &&
    updateState.status !== 'downloading' &&
    updateState.status !== 'downloaded' &&
    updateState.status !== 'error'
  ) {
    return null;
  }

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      await window.electronAPI?.startUpdateDownload?.();
    } catch (err) {
      console.warn('Error starting download:', err);
      setIsDownloading(false);
    }
  };

  const handleInstall = async () => {
    try {
      await window.electronAPI?.installUpdate?.();
    } catch (err) {
      console.warn('Error initiating install:', err);
    }
  };

  const handlePostpone = () => {
    setShowPostponedNotice(true);
    setTimeout(() => {
      setIsMinimized(true);
      setShowPostponedNotice(false);
    }, 2500);
  };

  // Minimized floating pill (non-intrusive)
  if (isMinimized) {
    return (
      <div
        dir={dir}
        className="fixed bottom-6 end-6 z-[9999] select-none animate-in fade-in slide-in-from-bottom-3 duration-200"
      >
        <button
          type="button"
          onClick={() => {
            setIsMinimized(false);
            setShowPostponedNotice(false);
          }}
          className="flex items-center gap-2.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-full shadow-2xl hover:scale-105 transition-all cursor-pointer text-xs font-semibold"
        >
          <div className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
          <span>
            {updateState.status === 'downloaded'
              ? t('updater.downloaded', 'Mise à jour prête')
              : `${t('updater.version', 'Version')} ${updateState.availableVersion || '1.0.2'}`}
          </span>
          {isDownloading && progress && (
            <span className="bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 px-2 py-0.5 rounded-full text-[10px] font-mono">
              {progress.percent}%
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      dir={dir}
      className="fixed bottom-6 end-6 z-[9999] w-[380px] max-w-[calc(100vw-3rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 pointer-events-auto animate-in slide-in-from-bottom-5 fade-in duration-300"
    >
      {/* Top Row: Icon + Title + Close Button */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-100 dark:border-purple-900/50 flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0 shadow-2xs">
            <Sparkles className="w-4 h-4" />
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white tracking-tight">
            {t('updater.title', 'Mise à jour disponible')}
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(false)}
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors p-1 rounded-lg cursor-pointer"
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Postponed Toast Banner */}
      {showPostponedNotice && (
        <div className="mb-3 p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900/60 rounded-xl text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{t('updater.postponedNotice', 'Rappel réduit en arrière-plan.')}</span>
        </div>
      )}

      {/* Version Comparison Row */}
      <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 font-mono mb-4">
        <span>v{updateState.currentVersion}</span>
        <span className="text-slate-300 dark:text-slate-600">→</span>
        <span className="font-bold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/80 px-2.5 py-0.5 rounded-full border border-purple-100 dark:border-purple-900/60">
          v{updateState.availableVersion || '1.0.2'}
        </span>
      </div>

      {/* Expandable Release Notes */}
      {updateState.releaseNotes && (
        <div className="mb-4">
          <button
            type="button"
            onClick={() => setShowNotes(!showNotes)}
            className="flex items-center gap-1.5 text-xs text-purple-600 dark:text-purple-400 hover:underline font-medium transition-colors cursor-pointer"
          >
            <span>{t('updater.releaseNotes', 'Nouveautés de la version')}</span>
            {showNotes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {showNotes && (
            <div className="mt-2 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-100 dark:border-slate-800 max-h-32 overflow-y-auto text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed font-mono">
              {updateState.releaseNotes}
            </div>
          )}
        </div>
      )}

      {/* STATUS: DOWNLOADING Progress */}
      {updateState.status === 'downloading' && (
        <div className="space-y-2 mb-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5 font-medium">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-600 dark:text-purple-400" />
              {t('updater.downloading', 'Téléchargement en cours...')}
            </span>
            <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
              {progress?.percent || 0}%
            </span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
            <div
              className="bg-purple-600 h-full rounded-full transition-all duration-300 ease-out"
              style={{ width: `${progress?.percent || 0}%` }}
            />
          </div>
        </div>
      )}

      {/* STATUS: DOWNLOADED READY TO INSTALL */}
      {updateState.status === 'downloaded' && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 rounded-xl space-y-1 mb-4">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold text-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{t('updater.downloaded', 'Mise à jour prête à être installée.')}</span>
          </div>
        </div>
      )}

      {/* STATUS: ERROR */}
      {updateState.status === 'error' && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 rounded-xl text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2 mb-4">
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{updateState.error || t('updater.error', 'Erreur de téléchargement.')}</span>
        </div>
      )}

      {/* Action Row */}
      <div className="space-y-2 pt-1">
        {updateState.status === 'downloaded' ? (
          <>
            <button
              type="button"
              onClick={handleInstall}
              className="w-full py-2.5 rounded-full bg-purple-600 hover:bg-purple-700 text-white font-medium transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer text-xs shadow-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('updater.restartAndInstall', 'Redémarrer et installer')}</span>
            </button>
            <button
              type="button"
              onClick={handlePostpone}
              className="w-full py-2.5 rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 font-medium transition-all duration-200 cursor-pointer text-xs text-center"
            >
              {t('updater.postpone', 'Plus tard')}
            </button>
          </>
        ) : updateState.status === 'available' ? (
          <>
            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading}
              className="w-full py-2.5 rounded-full bg-purple-600 hover:bg-purple-700 text-white font-medium transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer text-xs shadow-sm disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('updater.download', 'Télécharger la mise à jour')}</span>
            </button>
            <button
              type="button"
              onClick={handlePostpone}
              className="w-full py-2.5 rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 font-medium transition-all duration-200 cursor-pointer text-xs text-center"
            >
              {t('updater.postpone', 'Plus tard')}
            </button>
          </>
        ) : updateState.status === 'downloading' ? (
          <button
            type="button"
            onClick={() => setIsMinimized(true)}
            className="w-full py-2.5 rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 font-medium transition-all duration-200 cursor-pointer text-xs text-center"
          >
            {t('updater.postpone', 'Plus tard')} ({t('updater.minimizeLabel', 'Réduire')})
          </button>
        ) : null}
      </div>
    </div>
  );
};

