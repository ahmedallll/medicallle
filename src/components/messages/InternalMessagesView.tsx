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
  const { hasPermission } = useAuth();
  const canSendMessages = hasPermission('messages.send');
  const db = StorageRepository.getDatabase();
  const settings = db.settings;

  const [messages, setMessages] = useState<InternalMessage[]>(() =>
    StorageRepository.getInternalMessages().sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
  );

  const [senderRole, setSenderRole] = useState<'DOCTOR' | 'SECRETARY'>('SECRETARY');
  const [content, setContent] = useState('');
  const [urgency, setUrgency] = useState<'LOW' | 'NORMAL' | 'URGENT'>('NORMAL');
  const [msgToArchive, setMsgToArchive] = useState<InternalMessage | null>(null);

  const refreshList = () => {
    setMessages(
      StorageRepository.getInternalMessages().sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date))
    );
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSendMessages) return;
    if (!content.trim()) return;

    StorageRepository.saveInternalMessage({
      senderName:
        senderRole === 'DOCTOR'
          ? `${t('common.doctorPrefix', 'Dr.')} ${settings.doctorName}`
          : t('users.roleSecretary', 'Secrétariat'),
      senderRole,
      content: content.trim(),
      urgency,
      isRead: false,
    });

    setContent('');
    setUrgency('NORMAL');
    refreshList();
  };

  const handleToggleRead = (msg: InternalMessage) => {
    StorageRepository.saveInternalMessage({
      ...msg,
      isRead: !msg.isRead,
    });
    refreshList();
  };

  const handleDelete = (id: string) => {
    if (!canSendMessages) return;
    StorageRepository.deleteInternalMessage(id);
    refreshList();
  };

  return (
    <div dir={dir} className="space-y-6">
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
        {canSendMessages && (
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
                    onClick={() => setSenderRole('SECRETARY')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      senderRole === 'SECRETARY'
                        ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('users.roleSecretary', 'Secrétariat')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSenderRole('DOCTOR')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                      senderRole === 'DOCTOR'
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
        <div className={`${canSendMessages ? 'lg:col-span-2' : 'lg:col-span-3'} bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col`}>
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

                    {canSendMessages && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setMsgToArchive(msg)}
                          title={t('common.archive', 'Archiver')}
                          className="text-slate-400 hover:text-amber-600 transition-colors cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(msg.id)}
                          title={t('common.delete', 'Supprimer')}
                          className="text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {msgToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(msgToArchive)}
          onClose={() => setMsgToArchive(null)}
          module="messages"
          itemName={`${t('messages.messageFromPrefix', 'Message de')} ${msgToArchive.senderName || msgToArchive.fromUser || t('common.user', 'Utilisateur')}`}
          itemReference={msgToArchive.content.slice(0, 30)}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord('messages', msgToArchive.id, reason);
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
