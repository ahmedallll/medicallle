/**
 * TechDesk DZ — Courier Integration Settings Card (Transporteurs)
 * Secure configuration for Yalidine and ZR Express courier accounts with
 * credential persistence and live connection testing via Electron safeStorage.
 */

import React, { useState, useEffect } from 'react';
import { Truck, CheckCircle2, AlertCircle, Trash2, Save } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';

export const CourierSettingsCard = React.memo(() => {
  const { t } = useTranslation();

  // Yalidine State
  const [yalidineId, setYalidineId] = useState('');
  const [yalidineToken, setYalidineToken] = useState('');
  const [yalidineStatus, setYalidineStatus] = useState<'idle' | 'testing' | 'success' | 'unverified' | 'error' | 'insecure'>('idle');
  const [yalidineMessage, setYalidineMessage] = useState<string | null>(null);

  // ZR Express State
  const [zrTenantId, setZrTenantId] = useState('');
  const [zrApiKey, setZrApiKey] = useState('');
  const [zrStatus, setZrStatus] = useState<'idle' | 'testing' | 'success' | 'unverified' | 'error' | 'insecure'>('idle');
  const [zrMessage, setZrMessage] = useState<string | null>(null);

  useEffect(() => {
    loadCredentialStatuses();
  }, []);

  const loadCredentialStatuses = async () => {
    try {
      if (window.electronAPI && typeof window.electronAPI.courierGetCredentialStatus === 'function') {
        const yStatus = await window.electronAPI.courierGetCredentialStatus('yalidine');
        if (yStatus && yStatus.success && yStatus.configured) {
          setYalidineStatus('unverified');
          setYalidineMessage(t('courier.status.unverified'));
        } else if (yStatus && !yStatus.secureStorageAvailable) {
          setYalidineStatus('insecure');
          setYalidineMessage(t('courier.status.insecure'));
        }

        const zStatus = await window.electronAPI.courierGetCredentialStatus('zr_express');
        if (zStatus && zStatus.success && zStatus.configured) {
          setZrStatus('unverified');
          setZrMessage(t('courier.status.unverified'));
        } else if (zStatus && !zStatus.secureStorageAvailable) {
          setZrStatus('insecure');
          setZrMessage(t('courier.status.insecure'));
        }
      } else {
        setYalidineStatus('insecure');
        setYalidineMessage(t('courier.status.insecure'));
      }
    } catch (err: any) {
      setYalidineMessage(err?.message);
    }
  };

  const handleSaveYalidine = async (e: React.FormEvent) => {
    e.preventDefault();
    setYalidineStatus('testing');
    setYalidineMessage(null);

    const creds = { apiId: yalidineId.trim(), apiToken: yalidineToken.trim() };
    if (!creds.apiId || !creds.apiToken) {
      setYalidineStatus('error');
      setYalidineMessage(t('courier.error.missingCredentials'));
      return;
    }

    try {
      if (!window.electronAPI || typeof window.electronAPI.courierSaveCredentials !== 'function') {
        setYalidineStatus('insecure');
        setYalidineMessage(t('courier.status.insecure'));
        return;
      }

      const saveRes = await window.electronAPI.courierSaveCredentials('yalidine', creds);
      if (!saveRes.success) {
        setYalidineStatus('error');
        setYalidineMessage(saveRes.error || t('courier.error.saveFailed'));
        return;
      }

      // Test connection
      const testRes = window.electronAPI && typeof window.electronAPI.courierTestConnection === 'function'
        ? await window.electronAPI.courierTestConnection('yalidine')
        : { success: false, error: 'Fonction de test non disponible.' };
      if (testRes.success) {
        setYalidineStatus('success');
        setYalidineMessage(testRes.message || t('courier.status.connected'));
        setYalidineToken(''); // Clear token from view after save
      } else {
        setYalidineStatus('error');
        setYalidineMessage(testRes.error || t('courier.error.testFailed'));
      }
    } catch (err: any) {
      setYalidineStatus('error');
      setYalidineMessage(err?.message || t('courier.error.testFailed'));
    }
  };

  const handleRemoveYalidine = async () => {
    try {
      if (!window.electronAPI || typeof window.electronAPI.courierRemoveCredentials !== 'function') {
        setYalidineStatus('error');
        setYalidineMessage('Suppression sécurisée indisponible.');
        return;
      }

      if (window.electronAPI && typeof window.electronAPI.courierRemoveCredentials === 'function') {
        const res = await window.electronAPI.courierRemoveCredentials('yalidine');
        if (!res || !res.success) {
          setYalidineStatus('error');
          setYalidineMessage(res?.error || 'Échec de la suppression des identifiants Yalidine.');
          return;
        }
      }
      setYalidineId('');
      setYalidineToken('');
      setYalidineStatus('idle');
      setYalidineMessage('Identifiants Yalidine supprimés.');
    } catch (err: any) {
      setYalidineStatus('error');
      setYalidineMessage(err?.message || 'Erreur lors de la suppression.');
    }
  };

  const handleSaveZR = async (e: React.FormEvent) => {
    e.preventDefault();
    setZrStatus('testing');
    setZrMessage(null);

    const creds = {
      tenantId: zrTenantId.trim(),
      apiKey: zrApiKey.trim(),
    };

    if (!creds.tenantId || !creds.apiKey) {
      setZrStatus('error');
      setZrMessage('Veuillez saisir à la fois le Tenant ID et la clé API ZR Express.');
      return;
    }

    try {
      if (!window.electronAPI || typeof window.electronAPI.courierSaveCredentials !== 'function') {
        setZrStatus('insecure');
        setZrMessage('Stockage sécurisé Electron indisponible.');
        return;
      }

      const saveRes = await window.electronAPI.courierSaveCredentials('zr_express', creds);
      if (!saveRes.success) {
        setZrStatus('error');
        setZrMessage(saveRes.error || 'Échec de l’enregistrement des identifiants.');
        return;
      }

      // Test connection
      const testRes = window.electronAPI && typeof window.electronAPI.courierTestConnection === 'function'
        ? await window.electronAPI.courierTestConnection('zr_express')
        : { success: false, error: 'Fonction de test non disponible.' };

      if (testRes.success) {
        setZrStatus('success');
        setZrMessage(testRes.message || 'ZR Express connecté avec succès.');
        setZrApiKey('');
      } else {
        setZrStatus('error');
        setZrMessage(testRes.error || 'Échec du test de connexion ZR Express.');
      }
    } catch (err: any) {
      setZrStatus('error');
      setZrMessage(err?.message || 'Erreur lors de l’enregistrement ZR Express.');
    }
  };

  const handleRemoveZR = async () => {
    try {
      if (!window.electronAPI || typeof window.electronAPI.courierRemoveCredentials !== 'function') {
        setZrStatus('error');
        setZrMessage('Suppression sécurisée indisponible.');
        return;
      }

      if (window.electronAPI && typeof window.electronAPI.courierRemoveCredentials === 'function') {
        const res = await window.electronAPI.courierRemoveCredentials('zr_express');
        if (!res || !res.success) {
          setZrStatus('error');
          setZrMessage(res?.error || 'Échec de la suppression des identifiants ZR Express.');
          return;
        }
      }
      setZrTenantId('');
      setZrApiKey('');
      setZrStatus('idle');
      setZrMessage('Identifiants ZR Express supprimés.');
    } catch (err: any) {
      setZrStatus('error');
      setZrMessage(err?.message || 'Erreur lors de la suppression.');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-6 text-slate-900 dark:text-slate-100">
      <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
          <Truck className="w-5 h-5" />
        </div>
        <div className="text-start">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('courier.title')}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{t('courier.description')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Yalidine Section */}
        <form onSubmit={handleSaveYalidine} className="space-y-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
              {t('courier.yalidine')}
            </h3>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              yalidineStatus === 'success'
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                : yalidineStatus === 'unverified'
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : yalidineStatus === 'error'
                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}>
              {yalidineStatus === 'success'
                ? t('courier.status.success')
                : yalidineStatus === 'unverified'
                  ? t('courier.status.unverified')
                  : yalidineStatus === 'error'
                    ? t('courier.status.error')
                    : yalidineStatus === 'insecure'
                      ? t('courier.secureStorageUnavailable')
                      : t('courier.notConfigured')}
            </span>
          </div>

          <div className="space-y-1 text-start">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('courier.apiId')}</label>
            <input
              type="text"
              value={yalidineId}
              onChange={(e) => setYalidineId(e.target.value)}
              placeholder={t('courier.placeholderApiId')}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl text-xs font-mono placeholder-slate-400 dark:placeholder-slate-500"
            />
          </div>

          <div className="space-y-1 text-start">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('courier.apiToken')}</label>
            <input
              type="password"
              value={yalidineToken}
              onChange={(e) => setYalidineToken(e.target.value)}
              placeholder={t('courier.placeholderApiToken')}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl text-xs font-mono placeholder-slate-400 dark:placeholder-slate-500"
            />
          </div>

          {yalidineMessage && (
            <div className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
              yalidineStatus === 'success' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
            }`}>
              {yalidineStatus === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{yalidineMessage}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleRemoveYalidine}
              className="px-3 py-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 font-bold rounded-xl text-xs flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('courier.delete')}</span>
            </button>
            <button
              type="submit"
              disabled={yalidineStatus === 'testing'}
              className="ms-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('courier.saveAndTest')}</span>
            </button>
          </div>
        </form>

        {/* ZR Express Section */}
        <form onSubmit={handleSaveZR} className="space-y-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-purple-600"></span>
              {t('courier.zrExpress')}
            </h3>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              zrStatus === 'success'
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                : zrStatus === 'unverified'
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : zrStatus === 'error'
                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}>
              {zrStatus === 'success'
                ? t('courier.status.success')
                : zrStatus === 'unverified'
                  ? t('courier.status.unverified')
                  : zrStatus === 'error'
                    ? t('courier.status.error')
                    : zrStatus === 'insecure'
                      ? t('courier.secureStorageUnavailable')
                      : t('courier.notConfigured')}
            </span>
          </div>

          <div className="space-y-1 text-start">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('courier.tenantId')}</label>
            <input
              type="text"
              value={zrTenantId}
              onChange={(e) => setZrTenantId(e.target.value)}
              placeholder={t('courier.placeholderTenantId')}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl text-xs font-mono placeholder-slate-400 dark:placeholder-slate-500"
            />
          </div>

          <div className="space-y-1 text-start">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('courier.merchantApiKey')}</label>
            <input
              type="password"
              value={zrApiKey}
              onChange={(e) => setZrApiKey(e.target.value)}
              placeholder={t('courier.placeholderMerchantApiKey')}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl text-xs font-mono placeholder-slate-400 dark:placeholder-slate-500"
            />
          </div>

          {zrMessage && (
            <div className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${
              zrStatus === 'success' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
            }`}>
              {zrStatus === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{zrMessage}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleRemoveZR}
              className="px-3 py-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 font-bold rounded-xl text-xs flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('courier.delete')}</span>
            </button>
            <button
              type="submit"
              disabled={zrStatus === 'testing'}
              className="ms-auto px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t('courier.saveAndTest')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
});
