import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Menu,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { ChatInput } from './components/ChatInput';
import { ExploreModesModal } from './components/ExploreModesModal';
import { HelpModal } from './components/HelpModal';
import { ImageStudioModal } from './components/ImageStudioModal';
import { MessageItem } from './components/MessageItem';
import { Sidebar } from './components/Sidebar';
import { SettingsModal } from './components/SettingsModal';
import { WelcomeScreen } from './components/WelcomeScreen';
import { getUIStrings } from './constants/i18n';
import { AI_MODES } from './constants/modes';
import {
  ApiError,
  clearAllConversationsApi,
  createConversationApi,
  deleteConversationApi,
  deleteMessageApi,
  ensureWorkspaceSession,
  fetchHealth,
  fetchProviderStatus,
  getConversationApi,
  listConversationsApi,
  logoutAccount,
  saveSettingsApi,
  setAuthToken,
  streamChatApi,
  truncateMessagesApi,
  updateConversationApi,
} from './services/api';
import { speakText, stopSpeakingAudio } from './services/voiceService';
import {
  DEFAULT_USER_SETTINGS,
  type AIModeId,
  type AIProviderId,
  type ChatMessage,
  type Conversation,
  type ImageAspectRatio,
  type ImageStylePreset,
  type MessageAttachment,
  type ProviderSettingsResponse,
  type UserProfile,
  type UserSettings,
} from './types/mirai';

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [imageGenEnabled, setImageGenEnabled] = useState<boolean>(false);
  const [providerStatus, setProviderStatus] = useState<ProviderSettingsResponse | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, ChatMessage[]>>({});
  const [activeMode, setActiveMode] = useState<AIModeId>('general');
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [imageStyle, setImageStyle] = useState<ImageStylePreset>('auto');
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectRatio>('1:1');

  const [searchQuery, setSearchQuery] = useState('');
  const [historyTab, setHistoryTab] = useState<'all' | 'saved'>('all');

  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [exploreOpen, setExploreOpen] = useState(false);
  const [imageStudioOpen, setImageStudioOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const strings = useMemo(() => getUIStrings(settings.language), [settings.language]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConv[activeConversationId] ?? [] : []),
    [activeConversationId, messagesByConv]
  );

  // Sync theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  // Check server health & multi-provider configuration
  useEffect(() => {
    ensureWorkspaceSession()
      .then(() => Promise.all([fetchHealth(), fetchProviderStatus(false)]))
      .then(([healthRes, statusRes]) => {
        setAiConfigured(healthRes.aiConfigured);
        setImageGenEnabled(Boolean(healthRes.imageGenEnabled || healthRes.paidImageGenEnabled));
        setProviderStatus(statusRes);
      })
      .catch(() => setAiConfigured(null));
  }, []);

  // Auto-scroll chat viewport
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, streamingMessageId]);

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      stopSpeakingAudio();
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    stopSpeakingAudio();
    setSpeakingMessageId(null);
  }, []);

  const speakMessage = useCallback(
    (msg: ChatMessage) => {
      if (speakingMessageId === msg.id) {
        stopSpeaking();
        return;
      }

      const started = speakText({
        text: msg.content,
        rate: settings.voiceRate,
        language: settings.language,
        voiceName: settings.voiceName,
        onEnd: () => setSpeakingMessageId(null),
        onError: (errMsg) => setErrorBanner(errMsg),
      });
      if (started) {
        setSpeakingMessageId(msg.id);
      }
    },
    [settings.language, settings.voiceName, settings.voiceRate, speakingMessageId, stopSpeaking]
  );

  const refreshConversations = useCallback(async () => {
    if (!user) return;
    try {
      const { conversations: serverConvs } = await listConversationsApi();
      setConversations(serverConvs);
    } catch {
      // Ignore silent refresh errors
    }
  }, [user]);

  const handleAuthenticated = async (payload: {
    token: string;
    user: UserProfile;
    settings: UserSettings;
  }) => {
    setAuthToken(payload.token);
    setUser(payload.user);
    setSettings(payload.settings);

    if (activeConversationId && activeMessages.length > 0) {
      try {
        const guestConv = conversations.find((c) => c.id === activeConversationId);
        const created = await createConversationApi({
          title: guestConv?.title || 'New Conversation',
          mode: guestConv?.mode || activeMode,
          messages: activeMessages,
        });
        setActiveConversationId(created.conversation.id);
        setMessagesByConv((prev) => ({
          ...prev,
          [created.conversation.id]: created.messages,
        }));
      } catch {
        // Non-fatal
      }
    }

    try {
      const [{ conversations: serverConvs }, provSummary] = await Promise.all([
        listConversationsApi(),
        fetchProviderStatus(false),
      ]);
      setConversations(serverConvs);
      setProviderStatus(provSummary);
      setAiConfigured(
        provSummary.providers.groq.configured || provSummary.providers.gemini.configured
      );
    } catch {
      // Non-fatal
    }
  };

  const handleLogout = async () => {
    stopSpeaking();
    abortControllerRef.current?.abort();
    await logoutAccount();
    setUser(null);
    setConversations([]);
    setMessagesByConv({});
    setActiveConversationId(null);
    setActiveMode('general');
    setSettings(DEFAULT_USER_SETTINGS);
  };

  const handleUpdateSettings = async (next: UserSettings) => {
    setSettings(next);
    if (user) {
      try {
        await saveSettingsApi(next);
      } catch {
        setErrorBanner('Unable to save settings to your account right now.');
      }
    }
  };

  const handleNewChat = (modeOverride?: AIModeId) => {
    abortControllerRef.current?.abort();
    setStreamingMessageId(null);
    stopSpeaking();
    setErrorBanner(null);
    setActiveConversationId(null);
    if (modeOverride) {
      setActiveMode(modeOverride);
    }
  };

  const handleSelectConversation = async (id: string) => {
    abortControllerRef.current?.abort();
    setStreamingMessageId(null);
    stopSpeaking();
    setErrorBanner(null);
    setActiveConversationId(id);

    const conv = conversations.find((c) => c.id === id);
    if (conv) {
      setActiveMode(conv.mode);
    }

    if (user && !messagesByConv[id]) {
      try {
        const data = await getConversationApi(id);
        setMessagesByConv((prev) => ({ ...prev, [id]: data.messages }));
        setActiveMode(data.conversation.mode);
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to load this conversation.'
        );
      }
    }
  };

  const handleRenameConversation = async (id: string, title: string) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
    if (user) {
      try {
        await updateConversationApi(id, { title });
      } catch {
        void refreshConversations();
      }
    }
  };

  const handleToggleSaveConversation = async (id: string, nextSaved: boolean) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, isSaved: nextSaved } : c))
    );
    if (user) {
      try {
        await updateConversationApi(id, { isSaved: nextSaved });
      } catch {
        void refreshConversations();
      }
    }
  };

  const handleDeleteConversation = async (id: string) => {
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
    setConversations((prev) => prev.filter((c) => c.id !== id));
    setMessagesByConv((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

    if (user) {
      try {
        await deleteConversationApi(id);
      } catch {
        void refreshConversations();
      }
    }
  };

  const handleClearAllConversations = async () => {
    abortControllerRef.current?.abort();
    setStreamingMessageId(null);
    stopSpeaking();
    setConversations([]);
    setMessagesByConv({});
    setActiveConversationId(null);

    if (user) {
      try {
        await clearAllConversationsApi();
      } catch {
        setErrorBanner('Unable to clear conversation history on the server.');
      }
    }
  };

  const handleModeChange = async (nextMode: AIModeId) => {
    setActiveMode(nextMode);
    if (nextMode === 'search') {
      setWebSearchEnabled(true);
    }
    if (activeConversationId) {
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversationId ? { ...c, mode: nextMode } : c))
      );
      if (user) {
        try {
          await updateConversationApi(activeConversationId, { mode: nextMode });
        } catch {
          // Non-fatal
        }
      }
    }
  };

  const runStream = async (params: {
    conversationId: string;
    mode: AIModeId;
    userMessage?: ChatMessage;
    historyForModel: ChatMessage[];
    isRegenerate?: boolean;
    isRetry?: boolean;
  }) => {
    setErrorBanner(null);
    const assistantTempId = crypto.randomUUID();
    const assistantPlaceholder: ChatMessage = {
      id: assistantTempId,
      conversationId: params.conversationId,
      role: 'assistant',
      content: '',
      model: settings.model,
      createdAt: Date.now(),
    };

    setMessagesByConv((prev) => ({
      ...prev,
      [params.conversationId]: [...(prev[params.conversationId] ?? []), assistantPlaceholder],
    }));
    setStreamingMessageId(assistantTempId);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let fullContent = '';

    try {
      await streamChatApi({
        conversationId: params.conversationId,
        mode: params.mode,
        language: settings.language,
        provider: settings.provider,
        model: settings.model,
        groqModel: settings.groqModel,
        reasoningLevel: settings.reasoningLevel,
        webSearch: webSearchEnabled,
        imageAspectRatio,
        imageStyle,
        isRegenerate: params.isRegenerate,
        isRetry: params.isRetry,
        userMessage: params.userMessage
          ? {
              id: params.userMessage.id,
              content: params.userMessage.content,
              attachments: params.userMessage.attachments,
              createdAt: params.userMessage.createdAt,
            }
          : undefined,
        history: params.historyForModel.map((m) => ({
          role: m.role,
          content: m.content,
          attachments: m.attachments,
        })),
        signal: controller.signal,
        onMeta: ({ routeUsed }) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, routeUsed } : m
            ),
          }));
        },
        onStatus: (statusText) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, statusText } : m
            ),
          }));
        },
        onProvider: ({ provider: activeProv, model: activeMod }) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId
                ? { ...m, provider: activeProv, model: activeMod }
                : m
            ),
          }));
        },
        onModel: (selectedModel) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, model: selectedModel } : m
            ),
          }));
        },
        onUsage: (usage) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, usage } : m
            ),
          }));
        },
        onSources: (sources) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, sources } : m
            ),
          }));
        },
        onFiles: (files) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, generatedFiles: files } : m
            ),
          }));
        },
        onCharts: (charts) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, chartData: charts } : m
            ),
          }));
        },
        onImages: (images) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, generatedImages: images } : m
            ),
          }));
        },
        onExecution: (execution) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? { ...m, execution } : m
            ),
          }));
        },
        onChunk: (chunk) => {
          fullContent += chunk;
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId
                ? { ...m, content: fullContent, statusText: undefined }
                : m
            ),
          }));
        },
        onDone: ({ assistantMessage, conversation }) => {
          setMessagesByConv((prev) => ({
            ...prev,
            [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
              m.id === assistantTempId ? assistantMessage : m
            ),
          }));

          if (conversation) {
            setConversations((prev) => {
              const exists = prev.some((c) => c.id === conversation.id);
              const updated = exists
                ? prev.map((c) => (c.id === conversation.id ? conversation : c))
                : [conversation, ...prev];
              return [...updated].sort((a, b) => b.updatedAt - a.updatedAt);
            });
          }

          if ((settings.autoSpeak || settings.voiceConversationMode) && assistantMessage.content) {
            speakMessage(assistantMessage);
          }
        },
      });
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      const diagnostics = err instanceof ApiError ? err.diagnostics : undefined;
      setErrorBanner(message);
      setMessagesByConv((prev) => ({
        ...prev,
        [params.conversationId]: (prev[params.conversationId] ?? []).map((m) =>
          m.id === assistantTempId
            ? {
                ...m,
                content: fullContent || message,
                isError: !fullContent,
                statusText: undefined,
                diagnostics,
              }
            : m
        ),
      }));
    } finally {
      setStreamingMessageId(null);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleSendMessage = async (
    text: string,
    attachments: MessageAttachment[],
    modeOverride?: AIModeId
  ) => {
    const targetMode = modeOverride ?? activeMode;
    let convId = activeConversationId;
    const now = Date.now();

    if (!convId) {
      convId = crypto.randomUUID();
      const titleSource = text.trim() || attachments[0]?.name || 'New Conversation';
      const title =
        titleSource.length > 56 ? `${titleSource.slice(0, 53)}...` : titleSource;

      const newConv: Conversation = {
        id: convId,
        title,
        mode: targetMode,
        isSaved: false,
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(convId);
      setActiveMode(targetMode);
    }

    const priorHistory = messagesByConv[convId] ?? [];
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      conversationId: convId,
      role: 'user',
      content: text,
      attachments: attachments.length > 0 ? attachments : undefined,
      createdAt: now,
    };

    setMessagesByConv((prev) => ({
      ...prev,
      [convId!]: [...(prev[convId!] ?? []), userMessage],
    }));

    await runStream({
      conversationId: convId,
      mode: targetMode,
      userMessage,
      historyForModel: priorHistory.filter((m) => !m.isError),
    });
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    setStreamingMessageId(null);
  };

  const handleRegenerate = async (assistantMsg: ChatMessage) => {
    if (!activeConversationId || streamingMessageId) return;
    const currentList = messagesByConv[activeConversationId] ?? [];
    const targetIndex = currentList.findIndex((m) => m.id === assistantMsg.id);
    if (targetIndex < 0) return;

    const historyBeforeAssistant = currentList.slice(0, targetIndex);
    setMessagesByConv((prev) => ({
      ...prev,
      [activeConversationId]: historyBeforeAssistant,
    }));

    if (user) {
      try {
        await truncateMessagesApi(activeConversationId, assistantMsg.createdAt);
      } catch {
        // Non-fatal
      }
    }

    await runStream({
      conversationId: activeConversationId,
      mode: activeMode,
      historyForModel: historyBeforeAssistant.filter((m) => !m.isError),
      isRegenerate: true,
    });
  };

  const handleRetryMessage = async (errorMsg: ChatMessage) => {
    if (!activeConversationId || streamingMessageId) return;
    const currentList = messagesByConv[activeConversationId] ?? [];
    const targetIndex = currentList.findIndex((m) => m.id === errorMsg.id);
    if (targetIndex < 0) return;

    const historyBeforeError = currentList.slice(0, targetIndex);
    setMessagesByConv((prev) => ({
      ...prev,
      [activeConversationId]: historyBeforeError,
    }));

    if (user) {
      try {
        await truncateMessagesApi(activeConversationId, errorMsg.createdAt);
      } catch {
        // Non-fatal
      }
    }

    await runStream({
      conversationId: activeConversationId,
      mode: activeMode,
      historyForModel: historyBeforeError.filter((m) => !m.isError),
      isRetry: true,
    });
  };

  const handleEditResend = async (userMsg: ChatMessage, newContent: string) => {
    if (!activeConversationId || streamingMessageId) return;
    const currentList = messagesByConv[activeConversationId] ?? [];
    const targetIndex = currentList.findIndex((m) => m.id === userMsg.id);
    if (targetIndex < 0) return;

    const priorHistory = currentList.slice(0, targetIndex);
    const updatedUserMsg: ChatMessage = {
      ...userMsg,
      id: crypto.randomUUID(),
      content: newContent,
      createdAt: Date.now(),
    };

    setMessagesByConv((prev) => ({
      ...prev,
      [activeConversationId]: [...priorHistory, updatedUserMsg],
    }));

    if (user) {
      try {
        await truncateMessagesApi(activeConversationId, userMsg.createdAt);
      } catch {
        // Non-fatal
      }
    }

    await runStream({
      conversationId: activeConversationId,
      mode: activeMode,
      userMessage: updatedUserMsg,
      historyForModel: priorHistory.filter((m) => !m.isError),
    });
  };

  const handleExplainCode = (code: string, language: string) => {
    const prompt = `Explain this ${language} code line by line, including any edge cases or improvements:\n\n\`\`\`${language}\n${code}\n\`\`\``;
    void handleSendMessage(prompt, [], 'coding');
  };

  const handleRegenerateCode = (code: string, language: string) => {
    const prompt = `Improve, optimize, and regenerate this ${language} code with clean error handling and brief notes:\n\n\`\`\`${language}\n${code}\n\`\`\``;
    void handleSendMessage(prompt, [], 'coding');
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!activeConversationId) return;
    setMessagesByConv((prev) => ({
      ...prev,
      [activeConversationId]: (prev[activeConversationId] ?? []).filter(
        (m) => m.id !== msg.id
      ),
    }));

    if (user) {
      try {
        await deleteMessageApi(activeConversationId, msg.id);
      } catch {
        // Non-fatal
      }
    }
  };

  const handleWelcomeCardClick = (mode: AIModeId, prompt: string) => {
    handleNewChat(mode);
    void handleSendMessage(prompt, [], mode);
  };

  const handleStartFromExplore = (mode: AIModeId, starterPrompt?: string) => {
    if (starterPrompt) {
      handleNewChat(mode);
      void handleSendMessage(starterPrompt, [], mode);
    } else {
      void handleModeChange(mode);
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#060913] dark:text-slate-100">
      {/* Left Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        isMobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleCollapse={() => setSidebarOpen((prev) => !prev)}
        strings={strings}
        conversations={conversations}
        activeConversationId={activeConversationId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        historyTab={historyTab}
        onHistoryTabChange={setHistoryTab}
        onNewChat={() => handleNewChat()}
        onSelectConversation={(id) => void handleSelectConversation(id)}
        onRenameConversation={(id, title) => void handleRenameConversation(id, title)}
        onToggleSaveConversation={(id, saved) =>
          void handleToggleSaveConversation(id, saved)
        }
        onDeleteConversation={(id) => void handleDeleteConversation(id)}
        onOpenExplore={() => setExploreOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={() => void handleLogout()}
      />

      {/* Main Chat Area */}
      <main className="flex-1 flex flex-col min-w-0 h-full relative">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-white/10 bg-white/80 dark:bg-[#060913]/90 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="hidden md:inline-flex p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
                  MIR.AI
                </span>
                <span className="hidden sm:inline text-xs text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
                  {strings.taglineHeader}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={activeMode}
              onChange={(e) => void handleModeChange(e.target.value as AIModeId)}
              aria-label="Select AI Tool or Mode"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0D1322] text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              {AI_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <select
              value={settings.provider}
              onChange={(e) =>
                void handleUpdateSettings({
                  ...settings,
                  provider: e.target.value as AIProviderId,
                })
              }
              aria-label="Select AI Provider"
              className="hidden sm:block px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0D1322] text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="auto">Auto (Groq → Gemini)</option>
              <option value="groq">Groq Primary</option>
              <option value="gemini">Google Gemini</option>
            </select>

            {activeConversation && (
              <button
                type="button"
                onClick={() =>
                  void handleToggleSaveConversation(
                    activeConversation.id,
                    !activeConversation.isSaved
                  )
                }
                className={`p-2 rounded-lg border transition-colors ${
                  activeConversation.isSaved
                    ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-500'
                    : 'border-slate-200 dark:border-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={activeConversation.isSaved ? 'Saved conversation' : 'Save conversation'}
                aria-label={activeConversation.isSaved ? 'Remove bookmark' : 'Save conversation'}
              >
                <Bookmark
                  className={`w-4 h-4 ${activeConversation.isSaved ? 'fill-current' : ''}`}
                />
              </button>
            )}
          </div>
        </header>

        {/* Missing API Key Setup Notice */}
        {aiConfigured === false && (
          <div className="mx-4 mt-3 px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                No AI provider API key is configured. Get a free Groq key at{' '}
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold"
                >
                  console.groq.com/keys
                </a>{' '}
                and add it in Provider Settings.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold whitespace-nowrap shrink-0"
            >
              Open AI Provider Settings
            </button>
          </div>
        )}

        {/* Messages or Welcome Screen */}
        <div className="flex-1 overflow-y-auto">
          {activeMessages.length === 0 ? (
            <div className="min-h-full flex flex-col justify-center">
              <WelcomeScreen
                strings={strings}
                activeMode={activeMode}
                onSelectMode={(m) => void handleModeChange(m)}
                onSelectCard={handleWelcomeCardClick}
              />
            </div>
          ) : (
            <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4">
              {activeMessages.map((msg) => (
                <MessageItem
                  key={msg.id}
                  message={msg}
                  showTimestamps={settings.showTimestamps}
                  isStreaming={streamingMessageId === msg.id}
                  isSpeaking={speakingMessageId === msg.id}
                  onCopy={(txt) => void navigator.clipboard?.writeText(txt)}
                  onSpeakToggle={speakMessage}
                  onRegenerate={
                    msg.role === 'assistant' && !msg.isError
                      ? (m) => void handleRegenerate(m)
                      : undefined
                  }
                  onRetry={
                    msg.role === 'assistant' && msg.isError
                      ? (m) => void handleRetryMessage(m)
                      : undefined
                  }
                  onEditResend={
                    msg.role === 'user'
                      ? (m, txt) => void handleEditResend(m, txt)
                      : undefined
                  }
                  onExplainCode={handleExplainCode}
                  onRegenerateCode={handleRegenerateCode}
                  onDelete={(m) => void handleDeleteMessage(m)}
                />
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Error Banner */}
        {errorBanner && (
          <div className="max-w-4xl w-full mx-auto px-4 pb-2">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="p-1 rounded hover:bg-red-500/10 shrink-0"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Bottom Input Area */}
        <ChatInput
          strings={strings}
          language={settings.language}
          activeMode={activeMode}
          imageStyle={imageStyle}
          imageAspectRatio={imageAspectRatio}
          onImageStyleChange={setImageStyle}
          onImageAspectRatioChange={setImageAspectRatio}
          onOpenImageStudio={() => setImageStudioOpen(true)}
          sendOnEnter={settings.sendOnEnter}
          isGenerating={Boolean(streamingMessageId)}
          webSearchEnabled={webSearchEnabled}
          onToggleWebSearch={() => setWebSearchEnabled((prev) => !prev)}
          onOpenTools={() => setExploreOpen(true)}
          voiceConversationMode={settings.voiceConversationMode}
          onSend={(txt, atts) => void handleSendMessage(txt, atts)}
          onStop={handleStopGeneration}
          onNotifyError={(msg) => setErrorBanner(msg)}
        />
      </main>

      {/* Modals */}
      <ExploreModesModal
        isOpen={exploreOpen}
        activeMode={activeMode}
        imageGenEnabled={imageGenEnabled}
        voiceConversationMode={settings.voiceConversationMode}
        onToggleVoiceMode={() =>
          void handleUpdateSettings({
            ...settings,
            voiceConversationMode: !settings.voiceConversationMode,
            autoSpeak: !settings.voiceConversationMode ? true : settings.autoSpeak,
          })
        }
        onOpenImageStudio={() => setImageStudioOpen(true)}
        onClose={() => setExploreOpen(false)}
        onStartMode={handleStartFromExplore}
      />

      <ImageStudioModal
        isOpen={imageStudioOpen}
        onImageStatusChange={setImageGenEnabled}
        onClose={() => setImageStudioOpen(false)}
      />

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        imageGenEnabled={imageGenEnabled}
        providerStatus={providerStatus}
        onProviderStatusChange={(nextStatus) => {
          setProviderStatus(nextStatus);
          setAiConfigured(
            nextStatus.providers.groq.configured || nextStatus.providers.gemini.configured
          );
        }}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={(next) => void handleUpdateSettings(next)}
        onClearAllConversations={() => void handleClearAllConversations()}
      />

      <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(payload) => void handleAuthenticated(payload)}
      />
    </div>
  );
}
