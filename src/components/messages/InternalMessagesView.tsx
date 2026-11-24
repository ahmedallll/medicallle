import React, { useState } from 'react';
import {
  MessageSquare,
  Send,
  AlertTriangle,
  Info,
  Clock,
  CheckCircle,
  Bell,
  Trash2,
  Archive,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { InternalMessage } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../utils/formatters';

export const InternalMessagesView: React.FC = () => {
  const { t, dir } = useTranslation();
  const { hasPermission, hasAnyPermission, role, currentUser } = useAuth();
  const db = StorageRepository.getDatabase();
  const settings = db.settings;

  const canView = hasPermission('messages.view');
  const canSend = hasPermission('messages.send');
  const canArchive = hasPermission('messages.archive');
  const canDeletePermanent = hasAnyPermission(['messages.archive', 'archive.delete_permanent']);

  const [messages, setMessages] = useState<InternalMessage[]>(() =>
    StorageRepository.getInternalMessages().sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
  );

  const [senderRole, setSenderRole] = useState<'DOCTOR' | 'SECRETARY'>(() =>
    role === 'SECRETARY' ? 'SECRETARY' : 'DOCTOR'
  );
  const [content, setContent] = useState('');
  const [urgency, setUrgency] = useState<'LOW' | 'NORMAL' | 'URGENT'>('NORMAL');
  const [msgToArchive, setMsgToArchive] = useState<InternalMessage | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refreshList = () => {
    setMessages(
      StorageRepository.getInternalMessages().sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
    );
  };

  const effectiveSenderRole: 'DOCTOR' | 'SECRETARY' =
    role === 'ADMIN' ? senderRole : role === 'SECRETARY' ? 'SECRETARY' : 'DOCTOR';

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || !content.trim()) return;
    setActionError(null);

    try {
      StorageRepository.saveInternalMessage({
        senderName:
          currentUser?.fullName ||
          currentUser?.displayName ||
          (effectiveSenderRole === 'DOCTOR'
            ? `${t('common.doctorPrefix', 'Dr.')} ${settings.doctorName}`
            : t('users.roleSecretary', 'Secrétariat')),
        senderRole: effectiveSenderRole,
        content: content.trim(),
        urgency,
        isRead: false,
      });
      setContent('');
      setUrgency('NORMAL');
      refreshList();
    } catch (err: any) {
      setActionError(err?.message || t('messages.sendError', "Erreur lors de l'envoi du message."));
    }
  };

  const handleToggleRead = (msg: InternalMessage) => {
    if (!canSend && !canView) return;
    setActionError(null);
    try {
      StorageRepository.saveInternalMessage({
        ...msg,
        isRead: !msg.isRead,
      });
      refreshList();
    } catch (err: any) {
      setActionError(err?.message || t('messages.updateError', 'Erreur lors de la mise à jour du message.'));
    }
  };

  const handleDelete = (id: string) => {
    if (!canDeletePermanent) return;
    setActionError(null);
    try {
      StorageRepository.deleteInternalMessage(id);
      refreshList();
    } catch (err: any) {
      setActionError(err?.message || t('messages.deleteError', 'Erreur lors de la suppression du message.'));
    }
  };

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('messages.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter la messagerie interne.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {actionError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="underline cursor-pointer">
            {t('common.close', 'Fermer')}
          </button>
        </div>
      )}

      {/* Top Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <MessageSquare className="w-6 h-6 text-blue-600" />
          {t('messages.title', 'Messagerie Interne Médecin-Secrétariat')}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('messages.subtitle', 'Communication instantanée hors-ligne au sein du cabinet médical')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Message Composer Panel */}
        {canSend && (
          <div className="lg:col-span-1 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Send className="w-4 h-4 text-blue-600" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('messages.sendConsigne', 'Transmettre une consigne')}
              </h2>
            </div>

            <form onSubmit={handleSendMessage} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('messages.senderStation', 'Poste émetteur')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={role !== 'ADMIN' && effectiveSenderRole !== 'SECRETARY'}
                    onClick={() => setSenderRole('SECRETARY')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      effectiveSenderRole === 'SECRETARY'
                        ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('users.roleSecretary', 'Secrétariat')}
                  </button>
                  <button
                    type="button"
                    disabled={role !== 'ADMIN' && effectiveSenderRole !== 'DOCTOR'}
                    onClick={() => setSenderRole('DOCTOR')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      effectiveSenderRole === 'DOCTOR'
                        ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('users.roleDoctor', 'Médecin')}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('messages.urgencyLevel', 'Niveau d\'urgence')}
                </label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                >
                  <option value="LOW">{t('messages.urgencyLow', 'Information simple')}</option>
                  <option value="NORMAL">{t('messages.urgencyNormal', 'Normal')}</option>
                  <option value="URGENT">{t('messages.urgencyUrgent', '⚠️ Urgent / Action immédiate')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('messages.messageConsigne', 'Message / Consigne *')}
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder={t('messages.contentPlaceholder', 'ex: Le patient Benali est arrivé pour ses résultats de glycémie...')}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white resize-none"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm shadow-blue-500/20 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {t('messages.sendConsigneBtn', 'Envoyer la consigne')}
              </button>
            </form>
          </div>
        )}

        {/* Message Feed */}
        <div className={`${canSend ? 'lg:col-span-2' : 'lg:col-span-3'} bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col`}>
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              {t('messages.historyTitle', 'Historique des échanges')} ({messages.length})
            </h2>
            <span className="text-2xs text-slate-400">
              {messages.filter((m) => !m.isRead).length} {t('messages.unreadCount', 'non lus')}
            </span>
          </div>

          <div className="space-y-3 flex-1 overflow-y-auto max-h-[500px] pe-1">
            {messages.length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-xs">
                {t('messages.emptyList', 'Aucun message pour le moment.')}
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-3.5 rounded-xl border transition-all ${
                    msg.urgency === 'URGENT'
                      ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60'
                      : !msg.isRead
                      ? 'bg-blue-50/30 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60'
                      : 'bg-slate-50/50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-white">
                        {msg.senderName}
                      </span>
                      <span className="text-3xs px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                        {msg.senderRole === 'DOCTOR' ? t('messages.cabinetTag', 'Cabinet') : t('messages.accueilTag', 'Accueil')}
                      </span>
                      {msg.urgency === 'URGENT' && (
                        <span className="text-3xs px-1.5 py-0.5 rounded bg-rose-500 text-white font-bold animate-pulse">
                          {t('messages.urgentTag', 'Urgent')}
                        </span>
                      )}
                    </div>

                    <span dir="ltr" className="text-3xs text-slate-400 font-mono">
                      {formatDateTime(msg.createdAt || msg.date)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </p>

                  <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/40 flex items-center justify-between text-2xs">
                    <button
                      type="button"
                      onClick={() => handleToggleRead(msg)}
                      className={`text-2xs font-semibold flex items-center gap-1 cursor-pointer ${
                        msg.isRead ? 'text-slate-400' : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      {msg.isRead ? t('messages.markUnread', 'Marquer non lu') : t('messages.markRead', 'Considérer comme lu')}
                    </button>

                    <div className="flex items-center gap-2">
                      {canArchive && (
                        <button
                          type="button"
                          onClick={() => setMsgToArchive(msg)}
                          title={t('common.archive', 'Archiver')}
                          className="text-slate-400 hover:text-amber-600 transition-colors cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {canDeletePermanent && (
                        <button
                          type="button"
                          onClick={() => handleDelete(msg.id)}
                          title={t('common.delete', 'Supprimer')}
                          className="text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {canArchive && msgToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(msgToArchive)}
          onClose={() => setMsgToArchive(null)}
          module="messages"
          itemName={`${t('messages.messageFromPrefix', 'Message de')} ${msgToArchive.senderName || msgToArchive.fromUser || t('common.user', 'Utilisateur')}`}
          itemReference={msgToArchive.content.slice(0, 30)}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'messages',
              msgToArchive.id,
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
