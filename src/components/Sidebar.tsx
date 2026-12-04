import React, { useState } from 'react';
import {
  Bookmark,
  Check,
  Compass,
  HelpCircle,
  LogIn,
  LogOut,
  MessageSquarePlus,
  PanelLeftClose,
  Pencil,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { UIStrings } from '../constants/i18n';
import type { Conversation, UserProfile } from '../types/mirai';
import { MiraiLogo } from './MiraiLogo';

interface SidebarProps {
  isOpen: boolean;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  strings: UIStrings;
  conversations: Conversation[];
  activeConversationId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  historyTab: 'all' | 'saved';
  onHistoryTabChange: (tab: 'all' | 'saved') => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onToggleSaveConversation: (id: string, nextSaved: boolean) => void;
  onDeleteConversation: (id: string) => void;
  onOpenExplore: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  user: UserProfile | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  isMobileOpen,
  onCloseMobile,
  onToggleCollapse,
  strings,
  conversations,
  activeConversationId,
  searchQuery,
  onSearchChange,
  historyTab,
  onHistoryTabChange,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onToggleSaveConversation,
  onDeleteConversation,
  onOpenExplore,
  onOpenSettings,
  onOpenHelp,
  user,
  onOpenAuth,
  onLogout,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredConversations = conversations.filter((c) => {
    if (historyTab === 'saved' && !c.isSaved) return false;
    if (searchQuery.trim()) {
      return c.title.toLowerCase().includes(searchQuery.trim().toLowerCase());
    }
    return true;
  });

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameConversation(id, trimmed);
    }
    setEditingId(null);
  };

  const sidebarBody = (
    <div className="flex flex-col h-full w-[272px] bg-slate-100/90 dark:bg-[#090E1C] border-r border-slate-200 dark:border-white/10">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-white/10">
        <MiraiLogo size={30} showWordmark />
        <button
          type="button"
          onClick={() => {
            onToggleCollapse();
            onCloseMobile();
          }}
          className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
          title="Collapse sidebar"
          aria-label="Collapse sidebar"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* New Chat & Search */}
      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors whitespace-nowrap"
        >
          <MessageSquarePlus className="w-4 h-4 shrink-0" />
          <span>{strings.newChat}</span>
        </button>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={strings.searchPlaceholder}
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
            aria-label={strings.searchPlaceholder}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* History / Saved Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-white/[0.04]">
          <button
            type="button"
            onClick={() => onHistoryTabChange('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              historyTab === 'all'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {strings.allChats}
          </button>
          <button
            type="button"
            onClick={() => onHistoryTabChange('saved')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              historyTab === 'saved'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {strings.savedChats}
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-2 space-y-1">
        {filteredConversations.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {historyTab === 'saved' ? strings.noSavedConversations : strings.noConversations}
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            const isEditing = editingId === conv.id;
            const isConfirmingDelete = confirmDeleteId === conv.id;

            return (
              <div
                key={conv.id}
                className={`group relative rounded-xl transition-colors ${
                  isActive
                    ? 'bg-indigo-600/12 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.05]'
                }`}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1 p-1.5">
                    <input
                      type="text"
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(conv.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 text-xs rounded-lg bg-white dark:bg-slate-900 border border-indigo-500 text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => commitRename(conv.id)}
                      className="p-1 text-emerald-500 hover:bg-emerald-500/10 rounded"
                      aria-label="Confirm rename"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-1 text-slate-400 hover:bg-white/10 rounded"
                      aria-label="Cancel rename"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : isConfirmingDelete ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="text-red-500 font-medium truncate">Delete chat?</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteConversation(conv.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2 py-1 rounded bg-red-600 text-white hover:bg-red-500"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-white/10"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }}
                      className="flex-1 min-w-0 text-left px-3 py-2.5 text-xs font-medium truncate"
                      title={conv.title}
                    >
                      {conv.title}
                    </button>

                    <div className="flex items-center pr-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleSaveConversation(conv.id, !conv.isSaved)}
                        className={`p-1.5 rounded-lg transition-colors ${
                          conv.isSaved
                            ? 'text-indigo-500 dark:text-indigo-400'
                            : 'text-slate-400 hover:text-slate-700 dark:hover:text-white'
                        }`}
                        title={conv.isSaved ? 'Remove bookmark' : 'Save conversation'}
                        aria-label={conv.isSaved ? 'Remove bookmark' : 'Save conversation'}
                      >
                        <Bookmark className={`w-3.5 h-3.5 ${conv.isSaved ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(conv.id);
                          setEditingTitle(conv.title);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                        title="Rename conversation"
                        aria-label="Rename conversation"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(conv.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500"
                        title="Delete conversation"
                        aria-label="Delete conversation"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Navigation Utilities */}
      <div className="px-2.5 py-2 border-t border-slate-200 dark:border-white/10 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onOpenExplore();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.05] transition-colors whitespace-nowrap"
        >
          <Compass className="w-4 h-4 text-indigo-500 shrink-0" />
          <span>{strings.exploreModes}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.05] transition-colors whitespace-nowrap"
        >
          <Settings className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <span>{strings.settings}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenHelp();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.05] transition-colors whitespace-nowrap"
        >
          <HelpCircle className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          <span>{strings.helpSupport}</span>
        </button>
      </div>

      {/* User Profile Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-white/10">
        {user ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-white/70 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 via-indigo-500 to-purple-600 flex items-center justify-center text-white text-xs font-semibold shrink-0">
                {user.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {user.name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {user.email}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="p-1.5 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-colors shrink-0"
              title={strings.signOut}
              aria-label={strings.signOut}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 hover:border-indigo-500/50 transition-colors text-left"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {strings.guestAccount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {strings.guestHint}
              </div>
            </div>
            <LogIn className="w-4 h-4 text-indigo-500 shrink-0" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-[width] duration-200 overflow-hidden ${
          isOpen ? 'w-[272px]' : 'w-0'
        }`}
      >
        {sidebarBody}
      </aside>

      {/* Mobile slide-over drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
};
