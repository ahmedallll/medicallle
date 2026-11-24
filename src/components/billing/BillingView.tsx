import React, { useState } from 'react';
import {
  CreditCard,
  Plus,
  Search,
  Calendar,
  Printer,
  Trash2,
  TrendingUp,
  AlertCircle,
  CheckCircle,
  Clock,
  Filter,
  Archive,
  DollarSign,
  Receipt,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { BillingRecord } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDZD, formatDate } from '../../utils/formatters';
import { BillingModal } from './BillingModal';
import { DebtPaymentModal } from './DebtPaymentModal';

export const BillingView: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const { hasPermission, hasAnyPermission, currentUser } = useAuth();
  const db = StorageRepository.getDatabase();
  const patients = db.patients;

  const canView = hasPermission('billing.view');
  const canCreate = hasPermission('billing.create');
  const canUpdate = hasPermission('billing.update');
  const canRecordPayment = hasPermission('billing.record_payment');
  const canPrintReceipt = hasPermission('billing.print_receipt');
  const canArchive = hasPermission('billing.archive');
  const canDeletePermanent = hasPermission('billing.delete_permanent');

  const [records, setRecords] = useState<BillingRecord[]>(() =>
    StorageRepository.getBillingRecords().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<BillingRecord | null>(null);
  const [recordToArchive, setRecordToArchive] = useState<BillingRecord | null>(null);
  const [debtPaymentRecord, setDebtPaymentRecord] = useState<BillingRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const refreshList = () => {
    setRecords(
      StorageRepository.getBillingRecords().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const thisMonthStr = todayStr.slice(0, 7);

  const todayRevenue = records
    .filter((r) => r.date === todayStr)
    .reduce((sum, r) => sum + r.amountPaid, 0);

  const monthRevenue = records
    .filter((r) => r.date.startsWith(thisMonthStr))
    .reduce((sum, r) => sum + r.amountPaid, 0);

  const totalOutstandingDebt = records.reduce((sum, r) => {
    const balance = Math.max(0, r.totalAmount - r.amountPaid);
    return sum + balance;
  }, 0);

  const handleDelete = (id: string) => {
    if (!canDeletePermanent) return;
    setDeleteError(null);
    try {
      StorageRepository.deleteBillingRecord(id);
      setConfirmDeleteId(null);
      refreshList();
    } catch (err: any) {
      setDeleteError(err?.message || t('billing.deleteError', 'Erreur lors de la suppression de la facture.'));
    }
  };

  const filteredRecords = records.filter((r) => {
    const patient = patients.find((p) => p.id === r.patientId);
    const patientName = patient ? `${patient.lastName} ${patient.firstName}`.toLowerCase() : '';
    const query = searchQuery.toLowerCase();

    const matchesSearch =
      !query ||
      r.reference.toLowerCase().includes(query) ||
      patientName.includes(query) ||
      r.paymentMethod.toLowerCase().includes(query);

    const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const getPaymentMethodDisplay = (method: string) => {
    const norm = (method || '').toUpperCase();
    if (norm.includes('ESP') || norm.includes('CASH')) return t('bill.methodCash', 'Espèces');
    if (norm.includes('CIB')) return t('bill.methodCIB', 'Carte CIB');
    if (norm.includes('EDAHABIA') || norm.includes('DAHABIA')) return t('bill.methodEdahabia', 'Carte EDAHABIA');
    if (norm.includes('BARIDIMOB')) return t('bill.methodBaridiMob', 'BaridiMob');
    if (norm.includes('VIREMENT') || norm.includes('TRANSFER')) return t('bill.methodTransfer', 'Virement bancaire');
    return method || t('bill.methodOther', 'Autre');
  };

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('billing.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter la facturation.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {deleteError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{deleteError}</span>
          </div>
          <button type="button" onClick={() => setDeleteError(null)} className="underline cursor-pointer">
            {t('common.close', 'Fermer')}
          </button>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-emerald-600" />
            {t('billing.title', 'Caisse & Facturation Médicale')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('billing.subtitle', 'Suivi des encaissements journaliers, honoraires médicaux et créances patients')}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setSelectedRecord(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm shadow-emerald-500/20 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('billing.new', 'Nouvel encaissement')}
          </button>
        )}
      </div>

      {/* KPI Financial Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-2xs font-bold uppercase tracking-wider text-slate-500">
            {t('bill.todayTotal', "Recettes encaissées aujourd'hui")}
          </span>
          <div dir="ltr" className="text-2xl font-black font-mono text-emerald-600 mt-1">
            {formatDZD(todayRevenue)}
          </div>
          <p className="text-2xs text-slate-400 mt-1">
            {t('common.date', 'Date')} : <span dir="ltr">{formatDate(todayStr, language)}</span>
          </p>
        </div>

        <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-2xs font-bold uppercase tracking-wider text-slate-500">
            {t('bill.monthTotal', 'Total du mois en cours')}
          </span>
          <div dir="ltr" className="text-2xl font-black font-mono text-blue-600 mt-1">
            {formatDZD(monthRevenue)}
          </div>
          <p className="text-2xs text-slate-400 mt-1">
            {t('bill.monthTotalSub', 'Cumul des actes facturés ce mois-ci')}
          </p>
        </div>

        <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <span className="text-2xs font-bold uppercase tracking-wider text-rose-500">
            {t('bill.unpaidTotal', 'Créances & Reste dû patients')}
          </span>
          <div dir="ltr" className="text-2xl font-black font-mono text-rose-600 mt-1">
            {formatDZD(totalOutstandingDebt)}
          </div>
          <p className="text-2xs text-slate-400 mt-1">
            {t('bill.unpaidSub', 'Montants restants à recouvrer')}
          </p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder={t('bill.searchPlaceholder', 'Rechercher par patient, référence FAC, mode de paiement...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-9 pe-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">{t('common.all', 'Tous')} {t('bill.payments', 'les règlements')}</option>
          <option value="PAID">{t('bill.statusPaid', 'Réglés intégralement')}</option>
          <option value="PARTIAL">{t('bill.statusPartial', 'Partiellement réglés')}</option>
          <option value="PENDING">{t('bill.statusUnpaid', 'En attente / Impayés')}</option>
        </select>
      </div>

      {/* Billing Ledger Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            {t('bill.emptyList', 'Aucune opération de caisse enregistrée.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 text-start">{t('patients.colRef', 'Réf.')}</th>
                  <th className="py-3 px-4 text-start">{t('common.date', 'Date')}</th>
                  <th className="py-3 px-4 text-start">{t('patients.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4 text-start">{t('bill.colActs', 'Actes réalisés')}</th>
                  <th className="py-3 px-4 text-start">{t('bill.colMethod', 'Mode')}</th>
                  <th className="py-3 px-4 text-end">{t('bill.colTotal', 'Net à Payer')}</th>
                  <th className="py-3 px-4 text-end">{t('bill.colPaid', 'Encaissé')}</th>
                  <th className="py-3 px-4 text-end">{t('bill.colBalance', 'Reste dû')}</th>
                  <th className="py-3 px-4 text-center">{t('common.status', 'Statut')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRecords.map((record) => {
                  const patient = patients.find((p) => p.id === record.patientId);
                  const balanceDue = Math.max(0, record.totalAmount - record.amountPaid);

                  return (
                    <tr
                      key={record.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                        <span dir="ltr">{record.reference}</span>
                      </td>

                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <span dir="ltr">{formatDate(record.date, language)}</span>
                      </td>

                      <td className="py-3 px-4">
                        {patient ? (
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {patient.lastName.toUpperCase()} {patient.firstName}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">{t('common.unknown', 'Inconnu')}</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 max-w-xs truncate">
                        {record.acts.map((a) => a.actName).join(', ')}
                      </td>

                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-2xs font-semibold text-slate-700 dark:text-slate-300">
                          {getPaymentMethodDisplay(record.paymentMethod)}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-end font-mono font-bold text-slate-900 dark:text-white">
                        <span dir="ltr">{formatDZD(record.totalAmount)}</span>
                      </td>

                      <td className="py-3 px-4 text-end font-mono font-bold text-emerald-600">
                        <span dir="ltr">{formatDZD(record.amountPaid)}</span>
                      </td>

                      <td className="py-3 px-4 text-end">
                        <div dir="ltr" className={`font-mono font-bold ${balanceDue > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                          {balanceDue > 0 ? formatDZD(balanceDue) : '—'}
                        </div>
                        {record.paymentTransactions && record.paymentTransactions.length > 0 && (
                          <div className="text-[10px] text-emerald-600 font-medium">
                            {record.paymentTransactions.length} {t('bill.installments', 'versement(s)')}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        {record.status === 'PAID' ? (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-2xs">
                            {t('bill.badgePaid', 'Réglé')}
                          </span>
                        ) : record.status === 'PARTIAL' ? (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-bold text-2xs">
                            {t('bill.badgePartial', 'Partiel')}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold text-2xs">
                            {t('bill.badgeUnpaid', 'Impayé')}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          {canRecordPayment && balanceDue > 0 && (
                            <button
                              type="button"
                              title={t('bill.payDebtTip', 'Payer créance / Enregistrer un versement')}
                              onClick={() => setDebtPaymentRecord(record)}
                              className="p-1.5 text-rose-600 hover:text-white hover:bg-rose-600 rounded-lg transition-colors border border-rose-200 dark:border-rose-800 cursor-pointer"
                            >
                              <DollarSign className="w-4 h-4" />
                            </button>
                          )}
                          {hasAnyPermission(['billing.print_receipt', 'billing.update']) && (
                            <button
                              type="button"
                              title={t('bill.receiptTip', 'Reçu de caisse')}
                              onClick={() => {
                                setSelectedRecord(record);
                                setIsModalOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          {canArchive && (
                            <button
                              type="button"
                              title={t('common.archive', 'Archiver')}
                              onClick={() => setRecordToArchive(record)}
                              className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors cursor-pointer"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                          {canDeletePermanent && (
                            confirmDeleteId === record.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => handleDelete(record.id)}
                                  className="text-2xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                                >
                                  {t('common.confirm', 'Confirmer')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-2xs text-slate-500 hover:text-slate-700 ms-1 cursor-pointer"
                                >
                                  {t('common.cancel', 'Annuler')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title={t('common.delete', 'Supprimer')}
                                onClick={() => setConfirmDeleteId(record.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(canCreate || canUpdate || canPrintReceipt) && (
        <BillingModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setSelectedRecord(null);
          }}
          billingToEdit={selectedRecord}
          onSaved={refreshList}
        />
      )}

      {canRecordPayment && (
        <DebtPaymentModal
          isOpen={Boolean(debtPaymentRecord)}
          onClose={() => setDebtPaymentRecord(null)}
          targetBillingRecord={debtPaymentRecord}
          onPaymentSuccess={refreshList}
        />
      )}

      {canArchive && recordToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(recordToArchive)}
          onClose={() => setRecordToArchive(null)}
          module="billing"
          itemName={`${t('billing.invoicePrefix', 'Facture')} ${recordToArchive.patientName}`}
          itemReference={recordToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'billing',
              recordToArchive.id,
              reason,
              currentUser?.username || currentUser?.displayName || 'admin'
            );
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
