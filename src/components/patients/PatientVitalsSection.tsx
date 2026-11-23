import React, { useState, useMemo } from 'react';
import {
  Activity,
  Plus,
  TrendingUp,
  Trash2,
  X,
  Heart,
  Droplet,
  Gauge,
  Scale,
} from 'lucide-react';
import { Patient, PatientVitalEntry } from '../../types';
import { StorageRepository } from '../../services/storage';
import { formatDate } from '../../utils/formatters';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface PatientVitalsSectionProps {
  patient: Patient;
  onRefresh?: () => void;
}

export const PatientVitalsSection: React.FC<PatientVitalsSectionProps> = ({
  patient,
  onRefresh,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const canView = hasPermission('vitals.view');
  const canCreate = hasPermission('vitals.create');
  const canUpdate = hasPermission('vitals.update');

  const [vitals, setVitals] = useState<PatientVitalEntry[]>(() =>
    canView ? StorageRepository.getPatientVitals(patient.id) : []
  );

  const [dateRangeFilter, setDateRangeFilter] = useState<'ALL' | '30D' | '6M' | '1Y'>('ALL');
  const [chartMetric, setChartMetric] = useState<
    'bp' | 'weight' | 'bloodSugar' | 'heartRate'
  >('bp');

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Standalone measurement form
  const [measurementDate, setMeasurementDate] = useState(new Date().toISOString().slice(0, 16));
  const [systolicBp, setSystolicBp] = useState('');
  const [diastolicBp, setDiastolicBp] = useState('');
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [temperature, setTemperature] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [bloodSugar, setBloodSugar] = useState('');
  const [spO2, setSpO2] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const refreshVitals = () => {
    setVitals(canView ? StorageRepository.getPatientVitals(patient.id) : []);
    onRefresh?.();
  };

  const filteredVitals = useMemo(() => {
    if (dateRangeFilter === 'ALL') return vitals;
    const now = Date.now();
    const days = dateRangeFilter === '30D' ? 30 : dateRangeFilter === '6M' ? 180 : 365;
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    return vitals.filter((v) => new Date(v.date).getTime() >= cutoff);
  }, [vitals, dateRangeFilter]);

  // Latest recorded vitals for summary cards
  const latestBp = vitals.find((v) => v.systolicBp && v.diastolicBp);
  const latestWeight = vitals.find((v) => v.weight);
  const latestHeight = vitals.find((v) => v.height);
  const latestSugar = vitals.find((v) => v.bloodSugar);
  const latestPulse = vitals.find((v) => v.heartRate);
  const latestSpO2 = vitals.find((v) => v.spO2);

  // Latest BMI calculation
  const latestBmi = useMemo(() => {
    if (latestWeight?.weight && latestHeight?.height) {
      const hM = latestHeight.height / 100;
      const calc = latestWeight.weight / (hM * hM);
      return Math.round(calc * 10) / 10;
    }
    const withBmi = vitals.find((v) => v.bmi);
    return withBmi?.bmi;
  }, [latestWeight, latestHeight, vitals]);

  const handleAddMeasurement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    setError(null);

    const sBp = systolicBp ? parseFloat(systolicBp) : undefined;
    const dBp = diastolicBp ? parseFloat(diastolicBp) : undefined;
    const w = weight ? parseFloat(weight) : undefined;
    const h = height ? parseFloat(height) : undefined;
    const tVal = temperature ? parseFloat(temperature) : undefined;
    const hr = heartRate ? parseFloat(heartRate) : undefined;
    const bs = bloodSugar ? parseFloat(bloodSugar) : undefined;
    const spo2 = spO2 ? parseFloat(spO2) : undefined;

    let bmiVal: number | undefined = undefined;
    if (w && h) {
      const hM = h / 100;
      bmiVal = Math.round((w / (hM * hM)) * 10) / 10;
    }

    if (
      sBp === undefined &&
      dBp === undefined &&
      w === undefined &&
      h === undefined &&
      tVal === undefined &&
      hr === undefined &&
      bs === undefined &&
      spo2 === undefined
    ) {
      setError(t('common.required', 'Veuillez renseigner au moins une mesure.'));
      return;
    }

    const res = await StorageRepository.addPatientVitalEntry({
      patientId: patient.id,
      date: measurementDate,
      systolicBp: sBp,
      diastolicBp: dBp,
      weight: w,
      height: h,
      bmi: bmiVal,
      temperature: tVal,
      heartRate: hr,
      bloodSugar: bs,
      spO2: spo2,
      notes: notes.trim() || undefined,
      source: 'STANDALONE',
    });

    if (!res.success) {
      setError(res.error || t('common.error', "Erreur lors de l'enregistrement de la mesure."));
      return;
    }

    setIsAddModalOpen(false);
    refreshVitals();
  };

  const handleDeleteStandalone = async (id: string) => {
    if (!canUpdate) return;
    await StorageRepository.deletePatientVitalEntry(id);
    refreshVitals();
  };

  // Prepare chronological data points for historical graph (oldest to newest)
  const chartPoints = useMemo(() => {
    const list = [...filteredVitals].reverse(); // chronological asc
    return list.map((v) => {
      const label = v.date.slice(5, 10).replace('-', '/');
      return {
        date: v.date,
        label,
        systolic: v.systolicBp,
        diastolic: v.diastolicBp,
        weight: v.weight,
        bloodSugar: v.bloodSugar,
        heartRate: v.heartRate,
        temperature: v.temperature,
        spO2: v.spO2,
      };
    });
  }, [filteredVitals]);

  if (!canView) {
    return (
      <div className="p-8 text-center text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl">
        Accès aux constantes vitales restreint.
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{t('vitals.title', 'Constantes & Paramètres Vitaux')}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('vitals.subtitle', 'Suivi longitudinal : Tension artérielle, glycémie, poids, IMC, température et SpO2')}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setMeasurementDate(new Date().toISOString().slice(0, 16));
              setSystolicBp('');
              setDiastolicBp('');
              setWeight('');
              setHeight('');
              setTemperature('');
              setHeartRate('');
              setBloodSugar('');
              setSpO2('');
              setNotes('');
              setError(null);
              setIsAddModalOpen(true);
            }}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>{t('vitals.newMeasurement', 'Nouvelle mesure')}</span>
          </button>
        )}
      </div>

      {/* Latest Measurements Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        {/* Tension */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="font-bold">{t('vitals.metricBp', 'Tension artérielle')}</span>
            <Gauge className="w-4 h-4 text-blue-500 shrink-0" />
          </div>
          <div dir="ltr" className="text-lg font-mono font-black text-slate-900 dark:text-white">
            {latestBp?.systolicBp && latestBp?.diastolicBp
              ? `${latestBp.systolicBp}/${latestBp.diastolicBp} mmHg`
              : '—'}
          </div>
          <div dir="ltr" className="text-[10px] text-slate-400 mt-1">
            {latestBp ? formatDate(latestBp.date.slice(0, 10)) : '-'}
          </div>
        </div>

        {/* Poids & IMC */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="font-bold">{t('vitals.metricWeight', 'Poids & IMC')}</span>
            <Scale className="w-4 h-4 text-indigo-500 shrink-0" />
          </div>
          <div dir="ltr" className="text-lg font-mono font-black text-slate-900 dark:text-white">
            {latestWeight?.weight ? `${latestWeight.weight} kg` : '—'}
            {latestBmi && (
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 ms-2">
                ({t('vitals.shortBmi', 'IMC')} {latestBmi})
              </span>
            )}
          </div>
          <div dir="ltr" className="text-[10px] text-slate-400 mt-1">
            {latestWeight ? formatDate(latestWeight.date.slice(0, 10)) : '-'}
          </div>
        </div>

        {/* Glycémie */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="font-bold">{t('vitals.metricBloodSugar', 'Glycémie')}</span>
            <Droplet className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div dir="ltr" className="text-lg font-mono font-black text-slate-900 dark:text-white">
            {latestSugar?.bloodSugar ? `${latestSugar.bloodSugar} g/L` : '—'}
          </div>
          <div dir="ltr" className="text-[10px] text-slate-400 mt-1">
            {latestSugar ? formatDate(latestSugar.date.slice(0, 10)) : '-'}
          </div>
        </div>

        {/* Pouls & SpO2 */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between text-slate-400 mb-1">
            <span className="font-bold">{t('vitals.metricHeartRate', 'Pouls & SpO2')}</span>
            <Heart className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <div dir="ltr" className="text-lg font-mono font-black text-slate-900 dark:text-white">
            {latestPulse?.heartRate ? `${latestPulse.heartRate} bpm` : '—'}
            {latestSpO2?.spO2 && (
              <span className="text-xs font-bold text-rose-600 dark:text-rose-400 ms-2">
                ({latestSpO2.spO2}%)
              </span>
            )}
          </div>
          <div dir="ltr" className="text-[10px] text-slate-400 mt-1">
            {latestPulse ? formatDate(latestPulse.date.slice(0, 10)) : '-'}
          </div>
        </div>
      </div>

      {/* Date Range & Metric Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="font-bold text-slate-500 text-[11px] me-1">{t('vitals.filterRange', 'Période')} :</span>
          {(['ALL', '30D', '6M', '1Y'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDateRangeFilter(r)}
              className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                dateRangeFilter === r
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              {r === 'ALL'
                ? t('vitals.filterAll', 'Tout')
                : r === '30D'
                ? t('vitals.filter30D', '30 jours')
                : r === '6M'
                ? t('vitals.filter6M', '6 mois')
                : t('vitals.filter1Y', '1 an')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="font-bold text-slate-500 text-[11px] me-1">{t('vitals.chartTitle', 'Courbe')} :</span>
          {[
            { key: 'bp', label: t('vitals.metricBp', 'Tension (TA)') },
            { key: 'weight', label: t('vitals.metricWeight', 'Poids') },
            { key: 'bloodSugar', label: t('vitals.metricBloodSugar', 'Glycémie') },
            { key: 'heartRate', label: t('vitals.metricHeartRate', 'Pouls') },
          ].map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setChartMetric(m.key as any)}
              className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                chartMetric === m.key
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Historical Trend Chart */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between mb-4">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {t('vitals.chartTitle', 'Évolution chronologique')} (
              {chartMetric === 'bp'
                ? `${t('vitals.metricBp', 'Tension')} (mmHg)`
                : chartMetric === 'weight'
                ? `${t('vitals.weight', 'Poids')} (kg)`
                : chartMetric === 'bloodSugar'
                ? `${t('vitals.bloodSugar', 'Glycémie')} (g/L)`
                : `${t('vitals.heartRate', 'Pouls')} (bpm)`}
              )
            </span>
          </span>
          <span className="text-[11px] text-slate-400">
            {chartPoints.length} {t('vitals.measurementsUnit', 'mesures')}
          </span>
        </div>

        {chartPoints.length < 2 ? (
          <div className="p-8 text-center text-slate-400 text-xs italic">
            {t('vitals.emptyDesc', 'Au moins deux points de mesure sont nécessaires pour tracer une courbe d\'évolution.')}
          </div>
        ) : (
          <div className="w-full h-48 overflow-x-auto" dir="ltr">
            <svg className="w-full h-full" viewBox="0 0 600 160" preserveAspectRatio="none">
              {/* Grid Lines */}
              <line x1="40" y1="20" x2="580" y2="20" stroke="#94a3b8" strokeDasharray="3 3" opacity="0.2" />
              <line x1="40" y1="80" x2="580" y2="80" stroke="#94a3b8" strokeDasharray="3 3" opacity="0.2" />
              <line x1="40" y1="140" x2="580" y2="140" stroke="#94a3b8" strokeDasharray="3 3" opacity="0.2" />

              {/* Render dynamic path based on chosen metric */}
              {(() => {
                const n = chartPoints.length;
                const getX = (i: number) => 50 + (i / Math.max(1, n - 1)) * 510;

                if (chartMetric === 'bp') {
                  const sPoints = chartPoints
                    .map((p, i) => (p.systolic ? `${getX(i)},${140 - ((p.systolic - 60) / 140) * 120}` : null))
                    .filter(Boolean);
                  const dPoints = chartPoints
                    .map((p, i) => (p.diastolic ? `${getX(i)},${140 - ((p.diastolic - 40) / 100) * 120}` : null))
                    .filter(Boolean);

                  return (
                    <g>
                      <polyline
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        points={sPoints.join(' ')}
                      />
                      <polyline
                        fill="none"
                        stroke="#0d9488"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        points={dPoints.join(' ')}
                      />
                      {chartPoints.map((p, i) => {
                        const x = getX(i);
                        const sy = p.systolic ? 140 - ((p.systolic - 60) / 140) * 120 : null;
                        const dy = p.diastolic ? 140 - ((p.diastolic - 40) / 100) * 120 : null;
                        return (
                          <g key={i}>
                            {sy && <circle cx={x} cy={sy} r="3.5" fill="#2563eb" />}
                            {dy && <circle cx={x} cy={dy} r="3.5" fill="#0d9488" />}
                            <text x={x} y="155" textAnchor="middle" fontSize="9" fill="#94a3b8">
                              {p.label}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                }

                if (chartMetric === 'weight') {
                  const valid = chartPoints.filter((p) => p.weight !== undefined);
                  const minW = Math.min(...valid.map((p) => p.weight!)) - 2;
                  const maxW = Math.max(...valid.map((p) => p.weight!)) + 2;
                  const range = Math.max(5, maxW - minW);

                  const points = chartPoints
                    .map((p, i) =>
                      p.weight ? `${getX(i)},${140 - ((p.weight - minW) / range) * 120}` : null
                    )
                    .filter(Boolean);

                  return (
                    <g>
                      <polyline fill="none" stroke="#6366f1" strokeWidth="2.5" strokeLinecap="round" points={points.join(' ')} />
                      {chartPoints.map((p, i) => {
                        const x = getX(i);
                        const y = p.weight ? 140 - ((p.weight - minW) / range) * 120 : null;
                        return (
                          <g key={i}>
                            {y && <circle cx={x} cy={y} r="3.5" fill="#6366f1" />}
                            <text x={x} y="155" textAnchor="middle" fontSize="9" fill="#94a3b8">{p.label}</text>
                          </g>
                        );
                      })}
                    </g>
                  );
                }

                if (chartMetric === 'bloodSugar') {
                  const valid = chartPoints.filter((p) => p.bloodSugar !== undefined);
                  const minS = Math.min(0.5, ...valid.map((p) => p.bloodSugar!));
                  const maxS = Math.max(2.0, ...valid.map((p) => p.bloodSugar!));
                  const range = Math.max(0.5, maxS - minS);

                  const points = chartPoints
                    .map((p, i) =>
                      p.bloodSugar ? `${getX(i)},${140 - ((p.bloodSugar - minS) / range) * 120}` : null
                    )
                    .filter(Boolean);

                  return (
                    <g>
                      <polyline fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" points={points.join(' ')} />
                      {chartPoints.map((p, i) => {
                        const x = getX(i);
                        const y = p.bloodSugar ? 140 - ((p.bloodSugar - minS) / range) * 120 : null;
                        return (
                          <g key={i}>
                            {y && <circle cx={x} cy={y} r="3.5" fill="#f59e0b" />}
                            <text x={x} y="155" textAnchor="middle" fontSize="9" fill="#94a3b8">{p.label}</text>
                          </g>
                        );
                      })}
                    </g>
                  );
                }

                // Default heartRate
                const valid = chartPoints.filter((p) => p.heartRate !== undefined);
                const minH = 40;
                const maxH = 140;
                const points = chartPoints
                  .map((p, i) =>
                    p.heartRate ? `${getX(i)},${140 - ((p.heartRate - minH) / (maxH - minH)) * 120}` : null
                  )
                  .filter(Boolean);

                return (
                  <g>
                    <polyline fill="none" stroke="#e11d48" strokeWidth="2.5" strokeLinecap="round" points={points.join(' ')} />
                    {chartPoints.map((p, i) => {
                      const x = getX(i);
                      const y = p.heartRate ? 140 - ((p.heartRate - minH) / (maxH - minH)) * 120 : null;
                      return (
                        <g key={i}>
                          {y && <circle cx={x} cy={y} r="3.5" fill="#e11d48" />}
                          <text x={x} y="155" textAnchor="middle" fontSize="9" fill="#94a3b8">{p.label}</text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()}
            </svg>
          </div>
        )}
      </div>

      {/* Chronological Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full text-start text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold">
            <tr>
              <th className="py-2.5 px-3 text-start">{t('common.date', 'Date')}</th>
              <th className="py-2.5 px-3 text-start">{t('common.status', 'Source')}</th>
              <th className="py-2.5 px-3 text-start">{t('vitals.metricBp', 'Tension (TA)')}</th>
              <th className="py-2.5 px-3 text-start">{t('vitals.metricWeight', 'Poids / Taille / IMC')}</th>
              <th className="py-2.5 px-3 text-start">{t('vitals.metricHeartRate', 'Pouls & Temp.')}</th>
              <th className="py-2.5 px-3 text-start">{t('vitals.metricBloodSugar', 'Glycémie & SpO2')}</th>
              <th className="py-2.5 px-3 text-end">{t('common.actions', 'Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredVitals.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                  {t('vitals.emptyTitle', 'Aucune constante enregistrée pour cette période.')}
                </td>
              </tr>
            ) : (
              filteredVitals.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                  <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap" dir="ltr">
                    {formatDate(v.date.slice(0, 10))} {v.date.slice(11, 16)}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        v.source === 'CONSULTATION'
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      }`}
                    >
                      {v.source === 'CONSULTATION' ? t('nav.consultations', 'Consultation') : t('vitals.newMeasurement', 'Mesure isolée')}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono font-bold" dir="ltr">
                    {v.systolicBp && v.diastolicBp ? `${v.systolicBp}/${v.diastolicBp} mmHg` : '—'}
                  </td>
                  <td className="py-2.5 px-3" dir="ltr">
                    {v.weight ? `${v.weight} kg` : '—'}
                    {v.height ? ` / ${v.height} cm` : ''}
                    {v.bmi ? ` (${t('vitals.shortBmi', 'IMC')} ${v.bmi})` : ''}
                  </td>
                  <td className="py-2.5 px-3 font-mono" dir="ltr">
                    {v.heartRate ? `${v.heartRate} bpm` : '—'}
                    {v.temperature ? ` / ${v.temperature} °C` : ''}
                  </td>
                  <td className="py-2.5 px-3 font-mono" dir="ltr">
                    {v.bloodSugar ? `${v.bloodSugar} g/L` : '—'}
                    {v.spO2 ? ` / ${v.spO2}%` : ''}
                  </td>
                  <td className="py-2.5 px-3 text-end">
                    {canUpdate && v.source === 'STANDALONE' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteStandalone(v.id)}
                        className="p-1 rounded-md text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                        title={t('common.delete', 'Supprimer')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add Standalone Measurement Modal */}
      {isAddModalOpen && (
        <div
          dir={dir}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t('vitals.newMeasurement', 'Enregistrer des constantes isolées')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddMeasurement} className="p-5 space-y-4 text-xs">
              {error && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold">
                  {error}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('vitals.measurementDate', 'Date & Heure de la prise de mesure')} *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={measurementDate}
                  onChange={(e) => setMeasurementDate(e.target.value)}
                  dir="ltr"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.systolicBp', 'Tension Systolique')} (mmHg)
                  </label>
                  <input
                    type="number"
                    value={systolicBp}
                    onChange={(e) => setSystolicBp(e.target.value)}
                    placeholder="120"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.diastolicBp', 'Tension Diastolique')} (mmHg)
                  </label>
                  <input
                    type="number"
                    value={diastolicBp}
                    onChange={(e) => setDiastolicBp(e.target.value)}
                    placeholder="80"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.weight', 'Poids')} (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    placeholder="75.5"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.height', 'Taille')} (cm)
                  </label>
                  <input
                    type="number"
                    value={height}
                    onChange={(e) => setHeight(e.target.value)}
                    placeholder="175"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.heartRate', 'Pouls')} (bpm)
                  </label>
                  <input
                    type="number"
                    value={heartRate}
                    onChange={(e) => setHeartRate(e.target.value)}
                    placeholder="72"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.temperature', 'Température')} (°C)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                    placeholder="37.0"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.bloodSugar', 'Glycémie')} (g/L)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={bloodSugar}
                    onChange={(e) => setBloodSugar(e.target.value)}
                    placeholder="0.95"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('vitals.spO2', 'SpO2')} (%)
                  </label>
                  <input
                    type="number"
                    value={spO2}
                    onChange={(e) => setSpO2(e.target.value)}
                    placeholder="98"
                    dir="ltr"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('common.notes', 'Observations')}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('vitals.clinicalNotesPlaceholder', 'Observations / Circonstance...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  {t('vitals.saveMeasurementBtn', 'Enregistrer la constante')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
