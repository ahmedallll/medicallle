import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  Search,
  ChevronDown,
  ArrowLeft,
  Check,
  CheckCheck,
  AlertTriangle,
  Info,
  Lock,
  Users,
  Plus,
  X,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { InternalMessage, UserAccount } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

type StationRole = 'DOCTOR' | 'SECRETARY';
type MessageUrgency = 'LOW' | 'NORMAL' | 'URGENT';
type ConversationFilter = 'ALL' | 'UNREAD' | 'URGENT';

interface ConversationThread {
  id: string;
  title: string;
  subtitle: string;
  isTeam: boolean;
  messages: InternalMessage[];
  lastMessage: InternalMessage | null;
  lastTimestamp: string;
  unreadCount: number;
  urgentCount: number;
  colorIndex: number;
}

interface DraftConversation {
  id: string;
  title: string;
  subtitle: string;
  recipientName: string;
  colorIndex: number;
}

const TEAM_CONVERSATION_ID = '__team__';
const TEAM_TO_USER = 'Équipe du cabinet';

const AVATAR_PALETTES = [
  'bg-[#1D6BFF] text-white',
  'bg-[#10B981] text-white',
  'bg-[#8B5CF6] text-white',
  'bg-[#0D9488] text-white',
  'bg-[#F97316] text-white',
];

const GENERIC_PARTICIPANTS = new Set([
  '',
  'tous',
  'all',
  'equipe',
  'equipe du cabinet',
  'cabinet',
  'accueil',
  'secretariat',
  'medecin',
  'doctor',
  'secretary',
  'admin',
  'administrateur',
  'فريق العيادة',
  'الطبيب',
  'الأمانة',
  'الاستقبال',
  'الكل',
  'قاعة الفحص',
]);

function normalizeToken(value?: string | null): string {
  if (!value) return '';
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function normalizeStationRole(role?: InternalMessage['senderRole']): StationRole {
  if (role === 'DOCTOR' || role === 'MEDECIN' || role === 'ADMIN') {
    return 'DOCTOR';
  }
  return 'SECRETARY';
}

function getMessageUrgency(msg: InternalMessage): MessageUrgency {
  const raw = msg.urgency || msg.priority;
  if (raw === 'URGENT' || raw === 'LOW') return raw;
  return 'NORMAL';
}

function getMessageTimestamp(msg: InternalMessage): string {
  return msg.createdAt || msg.date || '';
}

function getSenderName(
  msg: InternalMessage,
  doctorFallback: string,
  secretaryFallback: string
): string {
  const explicit = (msg.senderName || msg.fromUser || '').trim();
  if (explicit) return explicit;
  return normalizeStationRole(msg.senderRole) === 'DOCTOR'
    ? doctorFallback
    : secretaryFallback;
}

function hashColorIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % AVATAR_PALETTES.length;
}

function getInitials(label: string): string {
  const cleaned = label
    .trim()
    .replace(/^(dr\.?|د\.?)\s+/i, '')
    .trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0])[0] || '';
    const second = Array.from(parts[1])[0] || '';
    return `${first}${second}`.toUpperCase();
  }
  return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
}

function getDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10) || 'unknown';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function makeDirectPairKey(a: string, b: string): string {
  const sorted = [normalizeToken(a), normalizeToken(b)].sort();
  return `pair::${sorted[0]}::${sorted[1]}`;
}

function getUserDisplayName(user: UserAccount): string {
  return (user.displayName || user.fullName || user.username || '').trim();
}

function isMessageSentByUser(
  msg: InternalMessage,
  currentUserTokens: Set<string>,
  currentUserStationRole: StationRole
): boolean {
  const senderTokens = [
    normalizeToken(msg.senderName),
    normalizeToken(msg.fromUser),
  ].filter(Boolean);

  if (currentUserTokens.size > 0 && senderTokens.length > 0) {
    if (senderTokens.some((tok) => currentUserTokens.has(tok))) {
      return true;
    }
    const hasNamedSender = senderTokens.some(
      (tok) => !GENERIC_PARTICIPANTS.has(tok)
    );
    if (hasNamedSender) {
      return false;
    }
  }

  return normalizeStationRole(msg.senderRole) === currentUserStationRole;
}

const HIDDEN_SCROLLBAR_CLASS =
  'overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden';

export const InternalMessagesView: React.FC = () => {
  const { t, dir, language } = useTranslation();
  const { hasPermission, currentUser } = useAuth();
  const canSendMessages = hasPermission('messages.send');

  const db = StorageRepository.getDatabase();
  const settings = db.settings;

  const locale = language === 'ar' ? 'ar-DZ' : 'fr-FR';
  const doctorPrefix = t('common.doctorPrefix', 'Dr.');
  const defaultDoctorLabel = settings.doctorName
    ? `${doctorPrefix} ${settings.doctorName}`
    : t('users.roleDoctor', 'Médecin');
  const defaultSecretaryLabel = t('users.roleSecretary', 'Secrétariat');
  const teamTitle = t('messages.teamConversation', 'Équipe du cabinet');
  const teamSubtitle = t(
    'messages.teamConversationRole',
    'Fil partagé médecin-secrétariat'
  );

  const currentUserStationRole: StationRole =
    currentUser?.role === 'SECRETARY' ? 'SECRETARY' : 'DOCTOR';
  const currentUserDisplayName = (
    (currentUser && getUserDisplayName(currentUser)) ||
    (currentUserStationRole === 'SECRETARY'
      ? defaultSecretaryLabel
      : defaultDoctorLabel)
  ).trim();

  const currentUserTokens = useMemo(() => {
    const tokens = new Set<string>();
    if (currentUser) {
      [currentUser.displayName, currentUser.fullName, currentUser.username].forEach(
        (val) => {
          const tok = normalizeToken(val);
          if (tok) tokens.add(tok);
        }
      );
    } else if (currentUserDisplayName) {
      const tok = normalizeToken(currentUserDisplayName);
      if (tok) tokens.add(tok);
    }
    return tokens;
  }, [currentUser, currentUserDisplayName]);

  const getRoleLabel = (role?: string): string => {
    if (role === 'ADMIN') return t('users.roleAdmin', 'Administrateur');
    if (role === 'DOCTOR' || role === 'MEDECIN') {
      return t('users.roleDoctor', 'Médecin');
    }
    return t('users.roleSecretary', 'Secrétariat');
  };

  const [messages, setMessages] = useState<InternalMessage[]>(() =>
    StorageRepository.getInternalMessages()
  );
  const [clinicUsers, setClinicUsers] = useState<UserAccount[]>(() =>
    StorageRepository.getUserAccounts()
  );
  const [draftThreads, setDraftThreads] = useState<DraftConversation[]>([]);
  const [threadUrgencies, setThreadUrgencies] = useState<
    Record<string, MessageUrgency>
  >({});
  const [content, setContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ConversationFilter>('ALL');
  const [activeConversationId, setActiveConversationId] =
    useState<string>(TEAM_CONVERSATION_ID);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');

  // New Conversation Modal state
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(
    null
  );
  const [modalUrgency, setModalUrgency] = useState<MessageUrgency>('NORMAL');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevActiveCountRef = useRef<number>(0);
  const prevConvIdRef = useRef<string>(activeConversationId);

  const refreshList = () => {
    setMessages(StorageRepository.getInternalMessages());
  };

  const refreshUsers = async () => {
    try {
      const list = await StorageRepository.refreshUsersFromStorage();
      setClinicUsers(list);
    } catch {
      setClinicUsers(StorageRepository.getUserAccounts());
    }
  };

  useEffect(() => {
    void refreshUsers();
  }, []);

  useEffect(() => {
    if (!isNewModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsNewModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNewModalOpen]);

  const userLookupByName = useMemo(() => {
    const map = new Map<string, UserAccount>();
    for (const user of clinicUsers) {
      [user.displayName, user.fullName, user.username].forEach((val) => {
        const tok = normalizeToken(val);
        if (tok && !map.has(tok)) map.set(tok, user);
      });
    }
    return map;
  }, [clinicUsers]);

  // All selectable active clinic users excluding the currently signed-in account
  const contactableUsers = useMemo(() => {
    return clinicUsers
      .filter((u) => {
        if (u.archived || u.isActive === false) return false;
        if (currentUser) {
          if (u.id && currentUser.id && u.id === currentUser.id) return false;
          const userTokens = [u.username, u.displayName, u.fullName]
            .map((v) => normalizeToken(v))
            .filter(Boolean);
          if (
            userTokens.some((tok) => currentUserTokens.has(tok)) &&
            normalizeToken(u.username) === normalizeToken(currentUser.username)
          ) {
            return false;
          }
        }
        return Boolean(getUserDisplayName(u));
      })
      .sort((a, b) =>
        getUserDisplayName(a).localeCompare(getUserDisplayName(b), locale)
      );
  }, [clinicUsers, currentUser, currentUserTokens, locale]);

  const filteredModalUsers = useMemo(() => {
    const q = normalizeToken(userSearchQuery);
    if (!q) return contactableUsers;
    return contactableUsers.filter((u) => {
      const name = normalizeToken(getUserDisplayName(u));
      const username = normalizeToken(u.username);
      const role = normalizeToken(getRoleLabel(u.role));
      return name.includes(q) || username.includes(q) || role.includes(q);
    });
  }, [contactableUsers, userSearchQuery]);

  // Build conversation threads:
  // - "Équipe du cabinet" is always present as the group chat for all users
  // - Direct named conversations appear for the participants involved
  const conversations = useMemo<ConversationThread[]>(() => {
    const grouped = new Map<
      string,
      { title: string; subtitle: string; isTeam: boolean; msgs: InternalMessage[] }
    >();
    grouped.set(TEAM_CONVERSATION_ID, {
      title: teamTitle,
      subtitle: teamSubtitle,
      isTeam: true,
      msgs: [],
    });

    for (const draft of draftThreads) {
      if (!grouped.has(draft.id)) {
        grouped.set(draft.id, {
          title: draft.title,
          subtitle: draft.subtitle,
          isTeam: false,
          msgs: [],
        });
      }
    }

    for (const msg of messages) {
      const rawFrom = (msg.fromUser || msg.senderName || '').trim();
      const rawTo = (msg.toUser || '').trim();
      const fromNorm = normalizeToken(rawFrom);
      const toNorm = normalizeToken(rawTo);

      const hasDistinctNamedPair =
        Boolean(fromNorm && toNorm) &&
        fromNorm !== toNorm &&
        !GENERIC_PARTICIPANTS.has(fromNorm) &&
        !GENERIC_PARTICIPANTS.has(toNorm);

      if (hasDistinctNamedPair) {
        // Show direct thread only to its participants (or when no user context exists)
        const isCurrentUserParticipant =
          !currentUser ||
          currentUserTokens.has(fromNorm) ||
          currentUserTokens.has(toNorm);

        if (!isCurrentUserParticipant) {
          continue;
        }

        const key = makeDirectPairKey(rawFrom, rawTo);
        if (!grouped.has(key)) {
          const isFromMe = currentUserTokens.has(fromNorm);
          const counterpart = isFromMe ? rawTo : rawFrom;
          const counterpartUser = userLookupByName.get(
            normalizeToken(counterpart)
          );
          grouped.set(key, {
            title: counterpart,
            subtitle: counterpartUser
              ? getRoleLabel(counterpartUser.role)
              : t('messages.directMessageSubtitle', 'Conversation directe'),
            isTeam: false,
            msgs: [],
          });
        }
        grouped.get(key)!.msgs.push(msg);
      } else {
        grouped.get(TEAM_CONVERSATION_ID)!.msgs.push(msg);
      }
    }

    const threads: ConversationThread[] = [];
    grouped.forEach((bucket, id) => {
      const sorted = [...bucket.msgs].sort((a, b) =>
        getMessageTimestamp(a).localeCompare(getMessageTimestamp(b))
      );
      const lastMessage = sorted.length > 0 ? sorted[sorted.length - 1] : null;
      const unreadIncoming = sorted.filter(
        (m) =>
          !m.isRead &&
          !isMessageSentByUser(m, currentUserTokens, currentUserStationRole)
      );
      const unreadCount = unreadIncoming.length;
      const urgentCount = unreadIncoming.filter(
        (m) => getMessageUrgency(m) === 'URGENT'
      ).length;

      threads.push({
        id,
        title: bucket.title,
        subtitle: bucket.subtitle,
        isTeam: bucket.isTeam,
        messages: sorted,
        lastMessage,
        lastTimestamp: lastMessage ? getMessageTimestamp(lastMessage) : '',
        unreadCount,
        urgentCount,
        colorIndex: bucket.isTeam ? 0 : hashColorIndex(bucket.title),
      });
    });

    threads.sort((a, b) => {
      if (a.lastTimestamp && b.lastTimestamp) {
        return b.lastTimestamp.localeCompare(a.lastTimestamp);
      }
      if (a.lastTimestamp) return -1;
      if (b.lastTimestamp) return 1;
      if (a.isTeam) return -1;
      if (b.isTeam) return 1;
      return a.title.localeCompare(b.title, locale);
    });

    return threads;
  }, [
    messages,
    draftThreads,
    currentUser,
    currentUserTokens,
    currentUserStationRole,
    userLookupByName,
    teamTitle,
    teamSubtitle,
    locale,
    t,
  ]);

  const filteredConversations = useMemo(() => {
    const q = normalizeToken(searchQuery);
    return conversations.filter((conv) => {
      if (filterMode === 'UNREAD' && conv.unreadCount === 0) return false;
      if (
        filterMode === 'URGENT' &&
        !conv.messages.some((m) => getMessageUrgency(m) === 'URGENT') &&
        threadUrgencies[conv.id] !== 'URGENT'
      ) {
        return false;
      }
      if (!q) return true;
      if (normalizeToken(conv.title).includes(q)) return true;
      if (normalizeToken(conv.subtitle).includes(q)) return true;
      return conv.messages.some((m) => {
        const sender = getSenderName(
          m,
          defaultDoctorLabel,
          defaultSecretaryLabel
        );
        return (
          normalizeToken(m.content).includes(q) || normalizeToken(sender).includes(q)
        );
      });
    });
  }, [
    conversations,
    filterMode,
    searchQuery,
    threadUrgencies,
    defaultDoctorLabel,
    defaultSecretaryLabel,
  ]);

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.id === activeConversationId) ||
      conversations[0] ||
      null,
    [conversations, activeConversationId]
  );

  const activeUrgency: MessageUrgency = activeConversation
    ? threadUrgencies[activeConversation.id] || 'NORMAL'
    : 'NORMAL';

  useEffect(() => {
    if (
      !conversations.some((c) => c.id === activeConversationId) &&
      conversations[0]
    ) {
      setActiveConversationId(conversations[0].id);
    }
  }, [conversations, activeConversationId]);

  useEffect(() => {
    const count = activeConversation?.messages.length || 0;
    const convChanged = prevConvIdRef.current !== activeConversation?.id;
    const grew = count > prevActiveCountRef.current;

    if ((convChanged || grew) && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({
        behavior: convChanged ? 'auto' : 'smooth',
        block: 'end',
      });
    }

    prevConvIdRef.current = activeConversation?.id || '';
    prevActiveCountRef.current = count;
  }, [activeConversation?.id, activeConversation?.messages.length]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '22px';
    if (content) {
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 22), 96)}px`;
    }
  }, [content]);

  const isSentByCurrentUser = (msg: InternalMessage): boolean =>
    isMessageSentByUser(msg, currentUserTokens, currentUserStationRole);

  // Automatically mark incoming unread messages as read when entering/viewing a conversation
  useEffect(() => {
    if (!activeConversation) return;
    const isNarrowMobile =
      typeof window !== 'undefined' && window.innerWidth < 768;
    if (isNarrowMobile && mobileView !== 'chat') return;

    const toMarkRead = activeConversation.messages.filter(
      (m) =>
        !m.isRead &&
        !isMessageSentByUser(m, currentUserTokens, currentUserStationRole)
    );

    if (toMarkRead.length === 0) return;

    const now = new Date().toISOString();
    toMarkRead.forEach((msg) => {
      StorageRepository.saveInternalMessage({
        ...msg,
        isRead: true,
        readAt: now,
      });
    });
    setMessages(StorageRepository.getInternalMessages());
  }, [
    activeConversation,
    mobileView,
    currentUserTokens,
    currentUserStationRole,
  ]);

  const formatListTime = (iso: string): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    if (isSameDay(d, now)) {
      return formatMessageTime(iso);
    }
    if (isSameDay(d, yesterday)) {
      return t('messages.yesterday', 'Hier');
    }
    const diffDays = Math.floor(
      (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (diffDays < 7) {
      return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d);
    }
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
    }).format(d);
  };

  const formatDateSeparator = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    const formattedFull = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);

    if (isSameDay(d, now)) {
      return t('messages.today', 'Aujourd\'hui');
    }
    if (isSameDay(d, yesterday)) {
      return `${t('messages.yesterday', 'Hier')}, ${formattedFull}`;
    }
    return formattedFull;
  };

  const handleOpenNewModal = () => {
    void refreshUsers();
    setUserSearchQuery('');
    setSelectedRecipientId(null);
    setModalUrgency('NORMAL');
    setIsNewModalOpen(true);
  };

  const handleConfirmNewConversation = () => {
    if (!selectedRecipientId) return;

    let targetId = TEAM_CONVERSATION_ID;
    if (selectedRecipientId !== TEAM_CONVERSATION_ID) {
      const recipient = contactableUsers.find((u) => u.id === selectedRecipientId);
      if (!recipient) return;

      const recipientName = getUserDisplayName(recipient);
      targetId = makeDirectPairKey(currentUserDisplayName, recipientName);

      setDraftThreads((prev) => {
        if (prev.some((d) => d.id === targetId)) return prev;
        return [
          {
            id: targetId,
            title: recipientName,
            subtitle: getRoleLabel(recipient.role),
            recipientName,
            colorIndex: hashColorIndex(recipientName),
          },
          ...prev,
        ];
      });
    }

    setThreadUrgencies((prev) => ({ ...prev, [targetId]: modalUrgency }));
    setActiveConversationId(targetId);
    setMobileView('chat');
    setIsNewModalOpen(false);

    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleResetActiveUrgency = () => {
    if (!activeConversation) return;
    setThreadUrgencies((prev) => ({
      ...prev,
      [activeConversation.id]: 'NORMAL',
    }));
  };

  const handleSendMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canSendMessages) return;
    const trimmed = content.trim();
    if (!trimmed) return;

    const targetConvId = activeConversation?.id || TEAM_CONVERSATION_ID;
    const recipientName =
      activeConversation && !activeConversation.isTeam
        ? activeConversation.title
        : TEAM_TO_USER;

    const senderRoleValue: InternalMessage['senderRole'] =
      currentUser?.role || currentUserStationRole;

    const urgencyToSend: MessageUrgency = threadUrgencies[targetConvId] || 'NORMAL';

    StorageRepository.saveInternalMessage({
      senderName: currentUserDisplayName,
      fromUser: currentUserDisplayName,
      toUser: recipientName,
      senderRole: senderRoleValue,
      content: trimmed,
      urgency: urgencyToSend,
      priority: urgencyToSend,
      isRead: false,
    });

    setContent('');
    if (urgencyToSend !== 'NORMAL') {
      setThreadUrgencies((prev) => ({ ...prev, [targetConvId]: 'NORMAL' }));
    }
    refreshList();
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleSelectConversation = (id: string) => {
    setActiveConversationId(id);
    setMobileView('chat');
  };

  const messageGroups = useMemo(() => {
    if (!activeConversation) return [];
    const groups: { dayKey: string; label: string; items: InternalMessage[] }[] = [];
    for (const msg of activeConversation.messages) {
      const ts = getMessageTimestamp(msg);
      const key = getDayKey(ts);
      const existing = groups[groups.length - 1];
      if (!existing || existing.dayKey !== key) {
        groups.push({
          dayKey: key,
          label: formatDateSeparator(ts),
          items: [msg],
        });
      } else {
        existing.items.push(msg);
      }
    }
    return groups;
  }, [activeConversation, locale, t]);

  const roleStationLabel = (role: InternalMessage['senderRole']): string =>
    normalizeStationRole(role) === 'DOCTOR'
      ? t('messages.cabinetTag', 'Cabinet')
      : t('messages.accueilTag', 'Accueil');

  return (
    <div
      dir={dir}
      className="flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-hidden"
    >
      {/* Main Two-Panel Workspace — ~33% / ~67%, equal height, zero outer scroll */}
      <div className="flex-1 min-h-0 min-w-0 flex items-stretch gap-3.5 overflow-hidden">
        {/* Left Panel: Conversations (~33%, ~495px at reference resolution) */}
        <aside
          className={`${
            mobileView === 'chat' ? 'hidden md:flex' : 'flex'
          } flex-col min-h-0 w-full md:w-[33%] md:min-w-[300px] md:max-w-[520px] shrink-0 bg-white dark:bg-slate-900 rounded-[20px] border border-[#E2E8F0] dark:border-slate-800 shadow-[0_2px_12px_rgba(15,30,58,0.04)] overflow-hidden`}
        >
          {/* Conversations Header + New Conversation (+) Button + Search & Filter */}
          <div className="px-5 pt-4 pb-3.5 shrink-0 border-b border-[#EEF2F7] dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[18px] font-bold tracking-[-0.01em] text-[#0F1E3A] dark:text-white">
                {t('messages.conversations', 'Conversations')}
              </h2>

              {canSendMessages && (
                <button
                  type="button"
                  onClick={handleOpenNewModal}
                  aria-label={t(
                    'messages.newConversation',
                    'Nouvelle conversation'
                  )}
                  title={t('messages.newConversation', 'Nouvelle conversation')}
                  className="w-8 h-8 rounded-[10px] bg-[#1D6BFF] hover:bg-[#1558D6] text-white flex items-center justify-center shrink-0 transition-colors shadow-[0_2px_6px_rgba(29,107,255,0.25)] cursor-pointer"
                >
                  <Plus className="w-4.5 h-4.5" strokeWidth={2.4} />
                </button>
              )}
            </div>

            <div className="mt-3 flex items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(
                    'messages.searchConversations',
                    'Rechercher une conversation...'
                  )}
                  className="w-full h-10 ps-9.5 pe-3 bg-[#F8FAFC] dark:bg-slate-800/80 border border-[#E2E8F0] dark:border-slate-700 rounded-[12px] text-[13px] text-[#0F1E3A] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D6BFF]/20 focus:border-[#1D6BFF] transition-colors"
                />
              </div>

              <div className="relative shrink-0">
                <select
                  aria-label={t('messages.filterAll', 'Toutes')}
                  value={filterMode}
                  onChange={(e) =>
                    setFilterMode(e.target.value as ConversationFilter)
                  }
                  className="h-10 ps-3.5 pe-8 appearance-none bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-[12px] text-[13px] font-semibold text-[#0F1E3A] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D6BFF]/20 focus:border-[#1D6BFF] cursor-pointer transition-colors"
                >
                  <option value="ALL">{t('messages.filterAll', 'Toutes')}</option>
                  <option value="UNREAD">
                    {t('messages.filterUnread', 'Non lues')}
                  </option>
                  <option value="URGENT">
                    {t('messages.filterUrgent', 'Urgentes')}
                  </option>
                </select>
                <ChevronDown className="w-4 h-4 text-[#0F1E3A] dark:text-slate-300 absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Flat Conversation Rows with subtle hairline separators & hidden scrollbar */}
          <div
            className={`flex-1 min-h-0 divide-y divide-[#EEF2F7] dark:divide-slate-800/70 ${HIDDEN_SCROLLBAR_CLASS}`}
          >
            {filteredConversations.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 text-[#64748B] dark:text-slate-500">
                <MessageSquare className="w-8 h-8 mb-2 opacity-40" />
                <p className="text-[13px] font-medium">
                  {t('messages.noConversationsFound', 'Aucune conversation trouvée.')}
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = activeConversation?.id === conv.id;
                const previewText = conv.lastMessage
                  ? conv.lastMessage.content.replace(/\s+/g, ' ').trim()
                  : t('messages.emptyList', 'Aucun message pour le moment.');
                const hasUrgent =
                  conv.urgentCount > 0 || threadUrgencies[conv.id] === 'URGENT';

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelectConversation(conv.id)}
                    className={`relative w-full text-start flex items-center gap-3.5 px-5 py-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#EEF5FF] dark:bg-blue-950/45'
                        : 'bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute start-0 top-1.5 bottom-1.5 w-[4px] rounded-e-full bg-[#1D6BFF] dark:bg-blue-400"
                      />
                    )}

                    <div
                      className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center text-[15px] font-bold ${
                        AVATAR_PALETTES[conv.colorIndex]
                      }`}
                    >
                      {conv.isTeam ? (
                        <Users className="w-5 h-5" />
                      ) : (
                        getInitials(conv.title)
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={`text-[14.5px] truncate ${
                            isSelected || conv.unreadCount > 0
                              ? 'font-bold text-[#0F1E3A] dark:text-white'
                              : 'font-semibold text-[#0F1E3A] dark:text-slate-100'
                          }`}
                        >
                          {conv.title}
                        </span>
                        {conv.lastTimestamp && (
                          <span
                            dir="ltr"
                            className={`text-[12px] shrink-0 tabular-nums ${
                              conv.unreadCount > 0
                                ? 'font-semibold text-[#0F1E3A] dark:text-blue-300'
                                : 'text-[#64748B] dark:text-slate-400'
                            }`}
                          >
                            {formatListTime(conv.lastTimestamp)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span
                          className={`text-[13px] truncate ${
                            conv.unreadCount > 0
                              ? 'text-[#475569] dark:text-slate-200'
                              : 'text-[#64748B] dark:text-slate-400'
                          }`}
                        >
                          {previewText}
                        </span>

                        {(hasUrgent || conv.unreadCount > 0) && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {hasUrgent && (
                              <AlertTriangle
                                aria-label={t('messages.urgentTag', 'Urgent')}
                                className="w-3.5 h-3.5 text-rose-500 shrink-0"
                              />
                            )}
                            {conv.unreadCount > 0 && (
                              <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#1D6BFF] text-white text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
                                {conv.unreadCount}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Panel: Chat (~67% remaining width) */}
        <section
          className={`${
            mobileView === 'list' ? 'hidden md:flex' : 'flex'
          } flex-1 min-w-0 min-h-0 flex-col bg-white dark:bg-slate-900 rounded-[20px] border border-[#E2E8F0] dark:border-slate-800 shadow-[0_2px_12px_rgba(15,30,58,0.04)] overflow-hidden`}
        >
          {activeConversation ? (
            <>
              {/* Conversation Header — fixed compact height */}
              <header className="px-4 sm:px-5 py-2 border-b border-[#EEF2F7] dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileView('list')}
                    aria-label={t(
                      'messages.backToConversations',
                      'Retour aux conversations'
                    )}
                    className="md:hidden w-8 h-8 -ms-1 rounded-lg flex items-center justify-center text-[#475569] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                  </button>

                  <div
                    className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-[13px] font-bold ${
                      AVATAR_PALETTES[activeConversation.colorIndex]
                    }`}
                  >
                    {activeConversation.isTeam ? (
                      <Users className="w-[18px] h-[18px]" />
                    ) : (
                      getInitials(activeConversation.title)
                    )}
                  </div>

                  <div className="min-w-0">
                    <h2 className="text-[15px] font-bold text-[#0F1E3A] dark:text-white leading-tight truncate">
                      {activeConversation.title}
                    </h2>
                    <p className="text-[11.5px] text-[#64748B] dark:text-slate-400 leading-tight mt-0.5 truncate">
                      {activeConversation.subtitle}
                    </p>
                  </div>
                </div>

                {/* Urgency chip only when next message is non-NORMAL (no fake call/video buttons) */}
                {activeUrgency !== 'NORMAL' && canSendMessages && (
                  <button
                    type="button"
                    onClick={handleResetActiveUrgency}
                    title={t('messages.resetToNormal', 'Remettre en normal')}
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11.5px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      activeUrgency === 'URGENT'
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-950/70'
                        : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-950/70'
                    }`}
                  >
                    {activeUrgency === 'URGENT' ? (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    ) : (
                      <Info className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {t('messages.nextMessageUrgency', 'Prochain message')} :
                    </span>
                    <span>
                      {activeUrgency === 'URGENT'
                        ? t('messages.urgencyUrgentShort', 'Urgent')
                        : t('messages.urgencyLowShort', 'Info')}
                    </span>
                    <X className="w-3 h-3 opacity-70" />
                  </button>
                )}
              </header>

              {/* Message History — light blue-gray surface, hidden scrollbar, spacious */}
              <div
                className={`flex-1 min-h-0 px-5 sm:px-7 pt-5 pb-8 bg-[#F6F9FD] bg-[radial-gradient(ellipse_at_top_right,rgba(219,234,254,0.45),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(224,238,255,0.5),transparent_60%)] dark:bg-slate-950/70 dark:bg-none ${HIDDEN_SCROLLBAR_CLASS}`}
              >
                {activeConversation.messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6">
                    <div className="w-12 h-12 rounded-2xl bg-[#EEF5FF] dark:bg-blue-950/50 text-[#1D6BFF] dark:text-blue-400 flex items-center justify-center mb-3">
                      <MessageSquare className="w-6 h-6" />
                    </div>
                    <p className="text-[14px] font-semibold text-[#0F1E3A] dark:text-slate-100">
                      {t(
                        'messages.noMessagesInConversation',
                        'Aucun message dans cette conversation.'
                      )}
                    </p>
                    <p className="text-[12.5px] text-[#64748B] dark:text-slate-400 mt-1 max-w-xs">
                      {t(
                        'messages.noMessagesHint',
                        'Envoyez votre premier message pour démarrer l\'échange.'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {messageGroups.map((group) => (
                      <div key={group.dayKey} className="space-y-5">
                        {/* Centered rounded date separator pill */}
                        {group.label && (
                          <div className="flex items-center justify-center">
                            <span className="px-4 py-1 rounded-full bg-[#E6ECF5] dark:bg-slate-800 text-[12px] font-medium text-[#4B5B73] dark:text-slate-300 tabular-nums">
                              {group.label}
                            </span>
                          </div>
                        )}

                        {group.items.map((msg) => {
                          const isSent = isSentByCurrentUser(msg);
                          const urgencyLevel = getMessageUrgency(msg);
                          const displaySender = getSenderName(
                            msg,
                            defaultDoctorLabel,
                            defaultSecretaryLabel
                          );
                          const timeLabel = formatMessageTime(
                            getMessageTimestamp(msg)
                          );
                          const avatarColor = isSent
                            ? 'bg-[#10B981] text-white'
                            : AVATAR_PALETTES[hashColorIndex(displaySender)];

                          return (
                            <div
                              key={msg.id}
                              className={`group flex items-center gap-3 ${
                                isSent ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              {/* Received sender avatar on leading side */}
                              {!isSent && (
                                <div
                                  title={`${displaySender} · ${roleStationLabel(
                                    msg.senderRole
                                  )}`}
                                  className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-[12px] font-bold ${avatarColor}`}
                                >
                                  {getInitials(displaySender)}
                                </div>
                              )}

                              <div
                                className={`relative flex flex-col max-w-[82%] sm:max-w-[70%] ${
                                  isSent ? 'items-end' : 'items-start'
                                }`}
                              >
                                {/* In the shared group chat, show who sent received messages */}
                                {!isSent && activeConversation.isTeam && (
                                  <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1 px-1">
                                    {displaySender}
                                  </span>
                                )}

                                {/* Compact Bubble matching reference screenshot */}
                                <div
                                  className={`rounded-[14px] px-4 py-2.5 ${
                                    isSent
                                      ? urgencyLevel === 'URGENT'
                                        ? 'bg-[#1D6BFF] text-white rounded-se-[6px] ring-2 ring-rose-500/75 shadow-[0_2px_8px_rgba(29,107,255,0.2)]'
                                        : 'bg-[#1D6BFF] text-white rounded-se-[6px] shadow-[0_2px_8px_rgba(29,107,255,0.2)]'
                                      : urgencyLevel === 'URGENT'
                                        ? 'bg-rose-50/95 dark:bg-rose-950/45 text-[#0F1E3A] dark:text-rose-50 border border-rose-300 dark:border-rose-800 rounded-ss-[6px]'
                                        : 'bg-[#EFF3F9] dark:bg-slate-800 text-[#0F1E3A] dark:text-slate-100 border border-[#DFE6F0] dark:border-slate-700 rounded-ss-[6px]'
                                  }`}
                                >
                                  {urgencyLevel !== 'NORMAL' && (
                                    <div
                                      className={`inline-flex items-center gap-1 text-[10.5px] font-bold mb-1 ${
                                        urgencyLevel === 'URGENT'
                                          ? isSent
                                            ? 'text-rose-100'
                                            : 'text-rose-600 dark:text-rose-400'
                                          : isSent
                                            ? 'text-blue-100'
                                            : 'text-sky-600 dark:text-sky-400'
                                      }`}
                                    >
                                      {urgencyLevel === 'URGENT' ? (
                                        <>
                                          <AlertTriangle className="w-3 h-3" />
                                          {t('messages.urgentTag', 'Urgent')}
                                        </>
                                      ) : (
                                        <>
                                          <Info className="w-3 h-3" />
                                          {t('messages.infoTag', 'Info')}
                                        </>
                                      )}
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
                                    <p className="text-[13.5px] leading-[1.45] whitespace-pre-wrap break-words min-w-0">
                                      {msg.content}
                                    </p>

                                    <span
                                      dir="ltr"
                                      className={`ms-auto inline-flex items-center gap-1 text-[11px] leading-none pb-0.5 tabular-nums shrink-0 ${
                                        isSent
                                          ? 'text-white/90'
                                          : 'text-[#5B6B82] dark:text-slate-400'
                                      }`}
                                    >
                                      <span>{timeLabel}</span>
                                      {isSent &&
                                        (msg.isRead ? (
                                          <CheckCheck
                                            aria-label={t(
                                              'messages.readStatus',
                                              'Lu'
                                            )}
                                            className="w-3.5 h-3.5 text-white"
                                          />
                                        ) : (
                                          <Check
                                            aria-label={t(
                                              'messages.unreadStatus',
                                              'Non lu'
                                            )}
                                            className="w-3.5 h-3.5 text-blue-100"
                                          />
                                        ))}
                                    </span>
                                  </div>
                                </div>

                                {/* Subtle sender station label on hover */}
                                <div
                                  className={`hidden sm:flex items-center pt-1 px-1 sm:absolute sm:top-full sm:z-10 sm:opacity-0 sm:pointer-events-none sm:group-hover:opacity-100 transition-opacity whitespace-nowrap ${
                                    isSent ? 'sm:end-0' : 'sm:start-0'
                                  }`}
                                >
                                  <span className="text-[10.5px] text-[#64748B] dark:text-slate-400 font-medium">
                                    {displaySender} ·{' '}
                                    {roleStationLabel(msg.senderRole)}
                                  </span>
                                </div>
                              </div>

                              {/* Sent sender avatar on trailing side */}
                              {isSent && (
                                <div
                                  title={`${displaySender} · ${roleStationLabel(
                                    msg.senderRole
                                  )}`}
                                  className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-[12px] font-bold ${avatarColor}`}
                                >
                                  {getInitials(displaySender)}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Fixed Bottom Composer — clean single row matching reference screenshot */}
              {canSendMessages ? (
                <form
                  onSubmit={handleSendMessage}
                  className="px-4 sm:px-5 py-2.5 border-t border-[#EEF2F7] dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"
                >
                  <div className="flex items-end gap-2.5">
                    <div className="flex-1 min-w-0 min-h-[42px] bg-white dark:bg-slate-800 border border-[#DCE4F0] dark:border-slate-700 rounded-[12px] px-3.5 py-[9px] shadow-[0_1px_4px_rgba(15,30,58,0.03)] focus-within:border-[#1D6BFF] focus-within:ring-2 focus-within:ring-[#1D6BFF]/15 transition-all flex items-center">
                      <textarea
                        ref={textareaRef}
                        rows={1}
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                        onKeyDown={handleComposerKeyDown}
                        placeholder={t(
                          'messages.writeMessage',
                          'Écrire un message...'
                        )}
                        className="block w-full h-[22px] min-h-[22px] max-h-[96px] p-0 m-0 bg-transparent text-[13.5px] text-[#0F1E3A] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 resize-none focus:outline-none leading-[22px] overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={!content.trim()}
                      aria-label={t('messages.sendMessage', 'Envoyer le message')}
                      title={t('messages.sendMessage', 'Envoyer le message')}
                      className="w-[42px] h-[42px] rounded-[12px] bg-[#1D6BFF] hover:bg-[#1558D6] disabled:bg-[#E2E8F0] dark:disabled:bg-slate-800 disabled:text-[#94A3B8] dark:disabled:text-slate-500 text-white flex items-center justify-center shrink-0 transition-colors shadow-[0_2px_8px_rgba(29,107,255,0.22)] disabled:shadow-none cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Send className="w-[17px] h-[17px] rtl:-scale-x-100" />
                    </button>
                  </div>
                </form>
              ) : (
                <div className="px-5 py-3 border-t border-[#EEF2F7] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/80 flex items-center gap-2 text-[12.5px] text-[#64748B] dark:text-slate-400 shrink-0">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {t(
                      'messages.readOnlyNotice',
                      'Consultation seule — vous n\'avez pas l\'autorisation d\'envoyer des messages.'
                    )}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 text-[#64748B] dark:text-slate-500">
              <MessageSquare className="w-10 h-10 mb-2 opacity-40" />
              <p className="text-[14px] font-medium">
                {t('messages.selectConversation', 'Sélectionnez une conversation')}
              </p>
            </div>
          )}
        </section>
      </div>

      {/* New Conversation Modal */}
      {isNewModalOpen && (
        <div
          dir={dir}
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-conversation-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[2px]"
          onClick={() => setIsNewModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 rounded-[20px] border border-[#E2E8F0] dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-[#EEF2F7] dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div>
                <h3
                  id="new-conversation-title"
                  className="text-[16px] font-bold text-[#0F1E3A] dark:text-white"
                >
                  {t('messages.newConversation', 'Nouvelle conversation')}
                </h3>
                <p className="text-[12px] text-[#64748B] dark:text-slate-400 mt-0.5">
                  {t(
                    'messages.newConversationSubtitle',
                    'Choisissez un destinataire et le niveau d\'urgence'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewModalOpen(false)}
                aria-label={t('common.close', 'Fermer')}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F1E3A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              {/* Recipient Selection */}
              <div className="space-y-2.5">
                <label className="block text-[12px] font-bold text-[#0F1E3A] dark:text-slate-200">
                  {t('messages.selectRecipient', 'Destinataire')}
                </label>

                {contactableUsers.length > 4 && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#64748B] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder={t(
                        'messages.searchUsers',
                        'Rechercher un utilisateur...'
                      )}
                      className="w-full h-9 ps-9 pe-3 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-[10px] text-[12.5px] text-[#0F1E3A] dark:text-slate-100 placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#1D6BFF]/20 focus:border-[#1D6BFF]"
                    />
                  </div>
                )}

                <div className="space-y-1.5 max-h-[240px] overflow-y-auto pe-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                  {/* Shared Group Chat Option */}
                  {(() => {
                    const isSelected =
                      selectedRecipientId === TEAM_CONVERSATION_ID;
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedRecipientId(TEAM_CONVERSATION_ID)
                        }
                        className={`w-full text-start flex items-center gap-3 px-3 py-2.5 rounded-[12px] border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#EEF5FF] dark:bg-blue-950/45 border-[#1D6BFF] dark:border-blue-500'
                            : 'bg-white dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="w-9 h-9 rounded-full bg-[#1D6BFF] text-white flex items-center justify-center shrink-0">
                          <Users className="w-4.5 h-4.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13.5px] font-bold text-[#0F1E3A] dark:text-white truncate">
                            {teamTitle}
                          </p>
                          <p className="text-[11.5px] text-[#64748B] dark:text-slate-400 truncate">
                            {t(
                              'messages.groupChatOption',
                              'Chat de groupe · Tous les utilisateurs du cabinet'
                            )}
                          </p>
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-[#1D6BFF] dark:text-blue-400 shrink-0" />
                        )}
                      </button>
                    );
                  })()}

                  {/* Individual Clinic Users */}
                  {filteredModalUsers.map((user) => {
                    const displayName = getUserDisplayName(user);
                    const isSelected = selectedRecipientId === user.id;
                    const colorClass =
                      AVATAR_PALETTES[hashColorIndex(displayName)];

                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => setSelectedRecipientId(user.id)}
                        className={`w-full text-start flex items-center gap-3 px-3 py-2.5 rounded-[12px] border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#EEF5FF] dark:bg-blue-950/45 border-[#1D6BFF] dark:border-blue-500'
                            : 'bg-white dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold shrink-0 ${colorClass}`}
                        >
                          {getInitials(displayName)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[13.5px] font-bold text-[#0F1E3A] dark:text-white truncate">
                            {displayName}
                          </p>
                          <p className="text-[11.5px] text-[#64748B] dark:text-slate-400 truncate">
                            {getRoleLabel(user.role)}
                          </p>
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-[#1D6BFF] dark:text-blue-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}

                  {contactableUsers.length === 0 && (
                    <p className="text-[11.5px] text-[#64748B] dark:text-slate-400 text-center py-2.5 px-2">
                      {t(
                        'messages.noOtherUsers',
                        'Aucun autre compte utilisateur actif n\'est disponible.'
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* Urgency Selection — shown once a recipient is selected */}
              {selectedRecipientId && (
                <div className="space-y-2 pt-3 border-t border-[#EEF2F7] dark:border-slate-800">
                  <label className="block text-[12px] font-bold text-[#0F1E3A] dark:text-slate-200">
                    {t('messages.urgencyLevel', 'Niveau d\'urgence')}
                  </label>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setModalUrgency('LOW')}
                      className={`p-2.5 rounded-[12px] border text-center transition-colors cursor-pointer flex flex-col items-center gap-1 ${
                        modalUrgency === 'LOW'
                          ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-sky-700 dark:text-sky-300'
                          : 'bg-white dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-400 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                      }`}
                    >
                      <Info className="w-4 h-4" />
                      <span className="text-[12px] font-bold">
                        {t('messages.urgencyLowShort', 'Info')}
                      </span>
                      <span className="text-[10px] leading-tight opacity-80">
                        {t('messages.urgencyLowDesc', 'Information simple')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setModalUrgency('NORMAL')}
                      className={`p-2.5 rounded-[12px] border text-center transition-colors cursor-pointer flex flex-col items-center gap-1 ${
                        modalUrgency === 'NORMAL'
                          ? 'bg-[#EEF5FF] dark:bg-blue-950/50 border-[#1D6BFF] text-[#1D6BFF] dark:text-blue-300'
                          : 'bg-white dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-400 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                      }`}
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span className="text-[12px] font-bold">
                        {t('messages.urgencyNormalShort', 'Normal')}
                      </span>
                      <span className="text-[10px] leading-tight opacity-80">
                        {t('messages.urgencyNormalDesc', 'Message standard')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setModalUrgency('URGENT')}
                      className={`p-2.5 rounded-[12px] border text-center transition-colors cursor-pointer flex flex-col items-center gap-1 ${
                        modalUrgency === 'URGENT'
                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-700 dark:text-rose-300'
                          : 'bg-white dark:bg-slate-800/40 border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-400 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                      }`}
                    >
                      <AlertTriangle className="w-4 h-4" />
                      <span className="text-[12px] font-bold">
                        {t('messages.urgencyUrgentShort', 'Urgent')}
                      </span>
                      <span className="text-[10px] leading-tight opacity-80">
                        {t('messages.urgencyUrgentDesc', 'Action immédiate')}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-[#EEF2F7] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/80 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsNewModalOpen(false)}
                className="px-3.5 py-2 rounded-[10px] text-[12.5px] font-semibold text-[#475569] dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t('common.cancel', 'Annuler')}
              </button>
              <button
                type="button"
                disabled={!selectedRecipientId}
                onClick={handleConfirmNewConversation}
                className="px-4 py-2 rounded-[10px] text-[12.5px] font-semibold bg-[#1D6BFF] hover:bg-[#1558D6] disabled:bg-[#E2E8F0] dark:disabled:bg-slate-800 disabled:text-[#94A3B8] text-white transition-colors cursor-pointer disabled:cursor-not-allowed shadow-[0_2px_6px_rgba(29,107,255,0.2)] disabled:shadow-none"
              >
                {t('messages.openConversation', 'Ouvrir la conversation')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
