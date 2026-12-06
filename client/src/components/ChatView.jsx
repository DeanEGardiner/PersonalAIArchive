import React, { useState, useEffect, useRef } from 'react';
import { 
  Send, 
  Square, 
  Sparkles, 
  Cpu, 
  Clock, 
  Globe,
  Paperclip,
  X,
  ExternalLink,
  FileEdit,
  Archive,
  Layers,
  Plus,
  FileText,
  Search,
  ChevronUp,
  ChevronDown,
  Pencil,
  Trash2,
  Timer
} from 'lucide-react';
import { getObsidianExportStatus } from '../utils/obsidianStatus';
import { api } from '../api';
import FormattedText from './FormattedText';

export default function ChatView({
  conversation,
  messages,
  onStopStreaming,
  isStreaming,
  streamingText,
  providerHealth,
  selectedProvider,
  setSelectedProvider,
  selectedModel,
  setSelectedModel,
  externalInputText,
  setExternalInputText,
  onSummarizeUrl,
  onSubmitPost,
  onModelChange,
  isSubmitting = false,
  onSendToWriter,
  onOpenArchive,
  onOpenDigest,
  onRenameConversation,
  onToggleObsidianExport,
  onDeleteMessage,
  requestStartTime = null,
  isActive = true
}) {
  const [inputText, setInputText] = useState('');
  const [postMode, setPostMode] = useState('standard'); // 'standard' | 'ai_analysis' | 'google_search'
  const [attachedImage, setAttachedImage] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [writerModalPayload, setWriterModalPayload] = useState(null);
  const [writerDocs, setWriterDocs] = useState([]);
  const [isLoadingWriterDocs, setIsLoadingWriterDocs] = useState(false);
  const [newWriterDocTitle, setNewWriterDocTitle] = useState('');
  const [showFindBar, setShowFindBar] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findMatchIndex, setFindMatchIndex] = useState(0);
  const [findMatchCount, setFindMatchCount] = useState(0);
  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const [renameTitleDraft, setRenameTitleDraft] = useState('');
  const [elapsedMs, setElapsedMs] = useState(0);
  const findInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    if ((!isSubmitting && !isStreaming) || !requestStartTime) {
      setElapsedMs(0);
      return;
    }
    setElapsedMs(Date.now() - requestStartTime);
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - requestStartTime);
    }, 100);
    return () => clearInterval(interval);
  }, [isSubmitting, isStreaming, requestStartTime]);

  const formatLatency = (ms) => {
    if (typeof ms !== 'number' || ms < 0) return null;
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const getMessageLatencyMs = (m) => {
    if (typeof m?.latency_ms === 'number') return m.latency_ms;
    if (m?.metadata_json) {
      try {
        const parsed = typeof m.metadata_json === 'string' ? JSON.parse(m.metadata_json) : m.metadata_json;
        if (typeof parsed?.latency_ms === 'number') return parsed.latency_ms;
      } catch (_) {}
    }
    return null;
  };
  const messagesContainerRef = useRef(null);
  const scrollPositionsRef = useRef(new Map());
  const prevConvIdRef = useRef(null);
  const prevMessageCountRef = useRef(0);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  // Restore saved scroll position when switching conversations (never force-scroll on tab toggle)
  useEffect(() => {
    if (!messagesContainerRef.current) return;
    const convId = conversation?.id;
    if (!convId) return;
    if (scrollPositionsRef.current.has(convId)) {
      const savedTop = scrollPositionsRef.current.get(convId);
      requestAnimationFrame(() => {
        if (messagesContainerRef.current) {
          messagesContainerRef.current.scrollTop = savedTop;
        }
      });
    } else {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
    }
  }, [conversation?.id]);

  // Auto-scroll to bottom only when actively streaming/submitting or when new messages arrive in the active thread
  useEffect(() => {
    const convId = conversation?.id || '__none__';
    const convChanged = prevConvIdRef.current !== convId;
    const msgCount = messages?.length || 0;
    const hasNewMessage = !convChanged && msgCount > prevMessageCountRef.current;

    prevConvIdRef.current = convId;
    prevMessageCountRef.current = msgCount;

    if (!isActive) return;
    if (isStreaming || isSubmitting || hasNewMessage) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, streamingText, isSubmitting, isStreaming, isActive, conversation?.id]);

  const handleMessagesScroll = () => {
    if (!isActive || !messagesContainerRef.current) return;
    const convId = conversation?.id || '__none__';
    scrollPositionsRef.current.set(convId, messagesContainerRef.current.scrollTop);
  };

  // Find in Conversation helpers & Cmd+F shortcut
  const updateActiveMatchHighlight = (targetIdx, shouldScroll = false) => {
    if (!messagesContainerRef.current) return;
    const matches = messagesContainerRef.current.querySelectorAll('.writer-search-match');
    setFindMatchCount(matches.length);
    matches.forEach((el) => el.classList.remove('writer-search-match-active'));
    if (matches.length === 0) {
      setFindMatchIndex(0);
      return;
    }
    const wrapped = ((targetIdx % matches.length) + matches.length) % matches.length;
    setFindMatchIndex(wrapped);
    const activeEl = matches[wrapped];
    activeEl.classList.add('writer-search-match-active');
    if (shouldScroll) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  useEffect(() => {
    if (!showFindBar || !findQuery.trim()) {
      setFindMatchCount(0);
      setFindMatchIndex(0);
      if (messagesContainerRef.current) {
        messagesContainerRef.current
          .querySelectorAll('.writer-search-match-active')
          .forEach((el) => el.classList.remove('writer-search-match-active'));
      }
      return;
    }
    const raf = requestAnimationFrame(() => {
      updateActiveMatchHighlight(0, false);
    });
    return () => cancelAnimationFrame(raf);
  }, [findQuery, showFindBar, messages, conversation?.id]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowFindBar(true);
        setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive]);

  const handleCloseFindBar = () => {
    setShowFindBar(false);
    setFindQuery('');
    setFindMatchCount(0);
    setFindMatchIndex(0);
  };

  const openSendToWriterModal = async (payload) => {
    setWriterModalPayload(payload);
    setNewWriterDocTitle(payload.title || 'Document from Chat');
    setIsLoadingWriterDocs(true);
    try {
      const docs = await api.getDocuments();
      setWriterDocs(docs || []);
    } catch (err) {
      console.error('Failed to load documents for writer picker:', err);
      setWriterDocs([]);
    } finally {
      setIsLoadingWriterDocs(false);
    }
  };

  // Reset search bar and composer draft when switching to a different conversation
  useEffect(() => {
    setIsRenamingTitle(false);
    setShowFindBar(false);
    setFindQuery('');
    setFindMatchIndex(0);
    setFindMatchCount(0);
    setAttachedImage(null);
    if (!externalInputText) {
      setInputText('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
  }, [conversation?.id]);

  // Sync external input (e.g. from Obsidian note insertion)
  useEffect(() => {
    if (externalInputText) {
      const textToInsert = externalInputText;
      setExternalInputText?.('');
      setInputText((prev) => {
        const separator = prev.trim() ? '\n\n' : '';
        return prev + separator + textToInsert;
      });
      if (textareaRef.current) {
        setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
            textareaRef.current.focus();
          }
        }, 50);
      }
    }
  }, [externalInputText, setExternalInputText]);

  // Handle Image Upload Selection
  const handleImageSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await api.uploadImage(formData);
      setAttachedImage(res);
    } catch (err) {
      alert('Failed to upload image: ' + err.message);
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Adjust textarea height dynamically
  const handleTextChange = (e) => {
    setInputText(e.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 160)}px`;
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleSubmit = async () => {
    if (!inputText.trim() || isSubmitting || isStreaming) return;

    if (onSubmitPost) {
      const text = inputText.trim();
      const img = attachedImage;
      const currentMode = postMode;
      setInputText('');
      setAttachedImage(null);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      // If google_search mode was used for this turn, reset back to standard for subsequent turns
      if (postMode === 'google_search') {
        setPostMode('standard');
      }
      await onSubmitPost({
        content: text,
        mode: currentMode,
        attachment: img
      });
    }
  };

  // Standard fallback models for each provider
  const defaultProviderModels = {
    gemini: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
    openai: ['gpt-4o-mini', 'gpt-4o', 'o3-mini', 'gpt-4-turbo'],
    ollama: ['gemma4:12b-mlx', 'gemma:latest', 'qwen3.6:27b-mlx'],
    lmstudio: ['qwen/qwen3.8-27b', 'google/gemma-4-12b']
  };

  const isChatModel = (modelName) => {
    if (!modelName || typeof modelName !== 'string') return false;
    const lower = modelName.toLowerCase();
    return !lower.includes('embed') && !lower.includes('bge-') && !lower.includes('e5-');
  };

  // Available models for current provider (filtered to exclude pure embedding models)
  const rawModels = ((providerHealth?.[selectedProvider]?.models?.length > 0) 
    ? providerHealth[selectedProvider].models 
    : (defaultProviderModels[selectedProvider] || [])).filter(isChatModel);
  const availableModels = (selectedModel && !rawModels.includes(selectedModel))
    ? [selectedModel, ...rawModels]
    : rawModels;

  // Once a model is used in the conversation, grey out and lock model selection
  const isModelLocked = (messages && messages.length > 0) || isStreaming;

  return (
    <div className="chat-view">
      {/* Top Header Controls */}
      <div className="chat-header">
        <div className="header-left-group">
          {conversation?.title && (
            isRenamingTitle ? (
              <input
                type="text"
                className="chat-title-rename-input"
                value={renameTitleDraft}
                onChange={(e) => setRenameTitleDraft(e.target.value)}
                onBlur={() => {
                  const clean = renameTitleDraft.trim();
                  if (clean && clean !== conversation.title && onRenameConversation) {
                    onRenameConversation(clean);
                  }
                  setIsRenamingTitle(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const clean = renameTitleDraft.trim();
                    if (clean && clean !== conversation.title && onRenameConversation) {
                      onRenameConversation(clean);
                    }
                    setIsRenamingTitle(false);
                  } else if (e.key === 'Escape') {
                    setIsRenamingTitle(false);
                  }
                }}
                autoFocus
              />
            ) : (
              <div
                className="chat-active-thread-title chat-title-editable"
                title={onRenameConversation ? `${conversation.title} (click to rename)` : conversation.title}
                onClick={() => {
                  if (!onRenameConversation) return;
                  setRenameTitleDraft(conversation.title || '');
                  setIsRenamingTitle(true);
                }}
              >
                <span>{conversation.title}</span>
                {onRenameConversation && <Pencil size={12} className="chat-title-edit-icon" />}
              </div>
            )
          )}
          <div className="model-selector-bar">
            {/* Provider selector */}
            <select 
              className="model-select"
              value={selectedProvider}
              disabled={isModelLocked}
              title={isModelLocked ? `Provider is locked to ${selectedProvider} for this conversation` : "Select AI Provider"}
              onChange={(e) => {
                const newProv = e.target.value;
                const isLocal = newProv === 'ollama' || newProv === 'lmstudio';
                const models = (providerHealth?.[newProv]?.models?.length > 0) 
                  ? providerHealth[newProv].models 
                  : (defaultProviderModels[newProv] || []);
                const newModel = (isLocal && providerHealth?.[newProv]?.loadedModel)
                  ? providerHealth[newProv].loadedModel
                  : (models.length > 0 ? models[0] : '');
                if (onModelChange) {
                  onModelChange(newProv, newModel);
                } else {
                  setSelectedProvider(newProv);
                  if (newModel) setSelectedModel(newModel);
                }
              }}
            >
              <option value="gemini">Google Gemini (Cloud)</option>
              <option value="openai">OpenAI (ChatGPT)</option>
              <option value="ollama">Ollama (Local)</option>
              <option value="lmstudio">LM Studio (Local)</option>
            </select>

            {/* Model selector (cloud providers only; Ollama & LM Studio auto-use their currently loaded model) */}
            {selectedProvider !== 'ollama' && selectedProvider !== 'lmstudio' && (
              <select 
                className="model-select"
                value={selectedModel}
                disabled={isModelLocked}
                title={isModelLocked ? `Model is locked to ${selectedModel} for this conversation` : "Select Model"}
                onChange={(e) => {
                  const newModel = e.target.value;
                  if (onModelChange) {
                    onModelChange(selectedProvider, newModel);
                  } else {
                    setSelectedModel(newModel);
                  }
                }}
              >
                {availableModels.length > 0 ? (
                  availableModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))
                ) : (
                  <option value={selectedModel}>{selectedModel || 'Default Model'}</option>
                )}
              </select>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className={`writer-action-btn ${showFindBar ? 'active' : ''}`}
            onClick={() => {
              if (showFindBar) {
                handleCloseFindBar();
              } else {
                setShowFindBar(true);
                setTimeout(() => findInputRef.current?.focus(), 0);
              }
            }}
            title="Find in conversation (Cmd+F)"
          >
            <Search size={15} />
            <span>Find</span>
          </button>
          {onToggleObsidianExport && (
            (() => {
              const obs = getObsidianExportStatus(conversation);
              return (
                <label className={`obsidian-export-toggle obsidian-status-${obs.color}`} title={obs.title}>
                  <input
                    type="checkbox"
                    checked={Boolean(conversation?.export_to_obsidian)}
                    onChange={(e) => onToggleObsidianExport(e.target.checked)}
                  />
                  <span className={`obsidian-dot obsidian-dot-${obs.color}`} />
                  <span className="obsidian-export-label">Obsidian</span>
                  <span className="obsidian-status-tag">{obs.label}</span>
                </label>
              );
            })()
          )}
          {onOpenDigest && (
            <button
              type="button"
              className="writer-action-btn"
              onClick={onOpenDigest}
              title="Open Intelligence Digest"
            >
              <Layers size={15} />
              <span>Digest</span>
            </button>
          )}
          {onOpenArchive && (
            <button
              type="button"
              className="writer-action-btn"
              onClick={onOpenArchive}
              title="Open Archive Explorer"
            >
              <Archive size={15} />
              <span>Archive</span>
            </button>
          )}
        </div>

      </div>

      {/* Find in Conversation Bar */}
      {showFindBar && (
        <div className="writer-find-bar">
          <Search size={14} color="var(--text-muted)" />
          <input
            ref={findInputRef}
            type="text"
            className="writer-find-input"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find word or phrase in conversation..."
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                updateActiveMatchHighlight(e.shiftKey ? findMatchIndex - 1 : findMatchIndex + 1, true);
              } else if (e.key === 'Escape') {
                handleCloseFindBar();
              }
            }}
          />
          <span className="writer-find-count">
            {findQuery.trim()
              ? findMatchCount > 0
                ? `${findMatchIndex + 1} / ${findMatchCount}`
                : '0 matches'
              : ''}
          </span>
          <button
            type="button"
            className="toolbar-btn"
            disabled={findMatchCount === 0}
            onClick={() => updateActiveMatchHighlight(findMatchIndex - 1, true)}
            title="Previous match (Shift+Enter)"
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            className="toolbar-btn"
            disabled={findMatchCount === 0}
            onClick={() => updateActiveMatchHighlight(findMatchIndex + 1, true)}
            title="Next match (Enter)"
          >
            <ChevronDown size={15} />
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={handleCloseFindBar}
            title="Close (Esc)"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Message List */}
      <div
        className="messages-container"
        ref={messagesContainerRef}
        onScroll={handleMessagesScroll}
      >
        {messages.length === 0 && !isStreaming && !isSubmitting ? (
          <div className="chat-empty-state">
            <div className="empty-icon-wrap">
              <Sparkles size={28} />
            </div>
            <h3 className="empty-title">Personal AI Archive</h3>
            <p className="empty-subtitle">
              Capture your ideas with full data ownership. You can post directly into your private archive, 
              synthesize answers grounded in your local database, or retrieve live facts with Google Cloud Search AI.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isAIAnalysis = m.post_type === 'ai_analysis';
            const isGoogleSearch = m.post_type === 'google_search';

            // Check if message content contains Sources & Citations section
            const sourcesMarker = '**Sources & Citations:**';
            let bodyContent = m.content || '';
            let sourcesList = [];

            if (bodyContent.includes(sourcesMarker)) {
              const parts = bodyContent.split(sourcesMarker);
              bodyContent = parts[0].trim();
              const sourcesText = parts.slice(1).join(sourcesMarker).trim();
              if (sourcesText) {
                const linkRegex = /-\s*\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
                let match;
                while ((match = linkRegex.exec(sourcesText)) !== null) {
                  sourcesList.push({
                    title: match[1],
                    url: match[2]
                  });
                }
              }
            }

            return (
              <div 
                key={m.id} 
                className={`message-bubble-wrap ${m.role} ${isAIAnalysis ? 'is-ai-analysis' : ''} ${isGoogleSearch ? 'is-google-search' : ''}`}
              >
                <div className="message-sender-meta">
                  {m.role === 'user' ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span className="sender-user-label">You</span>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>• Post</span>
                    </div>
                  ) : (
                    <div className="assistant-meta-tags">
                      {isAIAnalysis ? (
                        <span className="badge-provider badge-archive-analysis">
                          <Sparkles size={11} style={{ marginRight: '3px' }} />
                          LOCAL ARCHIVE ANALYSIS
                        </span>
                      ) : isGoogleSearch ? (
                        <span className="badge-provider badge-google-search">
                          <Globe size={11} style={{ marginRight: '3px' }} />
                          GOOGLE SEARCH AI
                        </span>
                      ) : (
                        <span className="badge-provider">
                          <Cpu size={11} style={{ marginRight: '3px' }} />
                          {m.provider ? m.provider.toUpperCase() : 'AI'}
                        </span>
                      )}
                      <span
                        className="badge-model"
                        title={`Generated by ${m.provider || selectedProvider}${m.model ? ` (${m.model})` : ''}`}
                      >
                        {(isAIAnalysis && (m.provider === 'ollama' || m.provider === 'lmstudio'))
                          ? `${m.provider === 'lmstudio' ? 'LM Studio' : 'Ollama'} · `
                          : ''}
                        {m.model || (isGoogleSearch ? 'Gemini Grounded' : selectedModel)}
                      </span>
                    </div>
                  )}

                  {m.timestamp && (
                    <span className="message-time">
                      <Clock size={10} style={{ marginRight: '2px' }} />
                      {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  {m.role === 'assistant' && (() => {
                    const latMs = getMessageLatencyMs(m);
                    const formatted = latMs !== null ? formatLatency(latMs) : null;
                    return formatted ? (
                      <span className="message-latency-badge" title={`Response latency: ${latMs}ms`}>
                        <Timer size={10} />
                        <span>{formatted}</span>
                      </span>
                    ) : null;
                  })()}
                  {m.status === 'interrupted' && (
                    <span style={{ color: 'var(--warning)', fontWeight: 600, fontSize: '10px' }}>(Interrupted)</span>
                  )}
                  {m.status === 'error' && (
                    <span style={{ color: 'var(--error)', fontWeight: 600, fontSize: '10px' }}>(Error)</span>
                  )}
                  {onSendToWriter && bodyContent && (
                    <button
                      type="button"
                      className="btn-send-to-writer"
                      title="Send this message to Document Writer"
                      onClick={() => openSendToWriterModal({
                        title: conversation?.title || 'Document from Chat',
                        contentMd: bodyContent
                      })}
                    >
                      <FileEdit size={11} />
                      <span>Writer</span>
                    </button>
                  )}
                  {onDeleteMessage && m.id && !String(m.id).startsWith('temp-') && (
                    <button
                      type="button"
                      className="btn-delete-message"
                      title="Delete this message"
                      onClick={() => {
                        if (window.confirm('Delete this message from the conversation?')) {
                          onDeleteMessage(m.id);
                        }
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>

                <div className={`message-bubble ${m.role} ${m.status === 'error' ? 'error-bubble' : ''} ${isAIAnalysis ? 'bubble-ai-analysis' : ''} ${isGoogleSearch ? 'bubble-google-search' : ''}`}>
                  {/* Embedded image attachments */}
                  {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                    <div className="post-attachments-gallery" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      {m.attachments.map((att, i) => (
                        <a key={i} href={att.file_path} target="_blank" rel="noopener noreferrer">
                          <img 
                            src={att.file_path} 
                            alt={att.file_name || 'Attachment'} 
                            style={{ maxHeight: '140px', borderRadius: '8px', border: '1px solid var(--border-subtle)', objectFit: 'cover' }} 
                          />
                        </a>
                      ))}
                    </div>
                  )}

                  <FormattedText
                    text={bodyContent}
                    onSummarizeUrl={onSummarizeUrl}
                    highlightQuery={showFindBar ? findQuery : ''}
                  />

                  {/* Verified Web Citations Grid */}
                  {sourcesList.length > 0 && (
                    <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
                      <div style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: 'var(--text-secondary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.6px',
                        marginBottom: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}>
                        <Globe size={12} color="#4285F4" />
                        <span>Verified Citations & Sources ({sourcesList.length})</span>
                      </div>
                      <div className="google-sources-grid">
                        {sourcesList.map((s, idx) => {
                          let domain = '';
                          try {
                            domain = new URL(s.url).hostname.replace('www.', '');
                          } catch (_) {
                            domain = s.title;
                          }
                          return (
                            <a
                              key={idx}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="google-source-card"
                              title={s.url}
                            >
                              <span className="source-index">{idx + 1}</span>
                              <div className="source-info">
                                <span className="source-title">{s.title}</span>
                                <span className="source-url">{domain}</span>
                              </div>
                              <ExternalLink size={12} className="source-ext-icon" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Live streaming message */}
        {isStreaming && (
          <div className="message-bubble-wrap assistant">
            <div className="message-sender-meta">
              <div className="assistant-meta-tags">
                <span className="badge-provider">
                  <Cpu size={11} style={{ marginRight: '3px' }} />
                  {selectedProvider.toUpperCase()}
                </span>
                <span className="badge-model">
                  {selectedModel}
                </span>
              </div>
              <span className="badge-streaming">
                • Streaming live...{requestStartTime ? ` · ${formatLatency(elapsedMs)}` : ''}
              </span>
            </div>
            <div className="message-bubble assistant">
              <FormattedText text={streamingText} onSummarizeUrl={onSummarizeUrl} />
              <span className="streaming-cursor" />
            </div>
          </div>
        )}

        {/* Async Submission Processing Card (Matching Community AI Archive) */}
        {isSubmitting && (
          <div className="message-bubble-wrap assistant" style={{ marginTop: '8px' }}>
            <div
              className={postMode === 'google_search' ? 'search-processing-card' : postMode === 'ai_analysis' ? 'ai-processing-card' : ''}
              style={{
                display: 'flex',
                gap: '12px',
                alignItems: 'center',
                padding: '12px 18px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '12px',
                width: 'fit-content',
                maxWidth: '650px'
              }}
            >
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: postMode === 'google_search' ? '#4285F4' : 'var(--accent-gradient)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                flexShrink: 0
              }}>
                {postMode === 'google_search' ? <Globe size={16} className="spin-icon" /> : <Sparkles size={16} className="spin-icon" />}
              </div>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>
                    {postMode === 'google_search'
                      ? 'Querying Google Cloud Search AI...'
                      : postMode === 'ai_analysis'
                      ? 'Synthesizing Personal Archive with AI...'
                      : 'Posting to personal archive...'}
                  </span>
                  {requestStartTime && (
                    <span className="message-latency-badge live">
                      <Timer size={11} />
                      <span>{formatLatency(elapsedMs)}</span>
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  {postMode === 'google_search'
                    ? 'Retrieving live web grounding sources and generating overview...'
                    : postMode === 'ai_analysis'
                    ? 'Searching SQLite FTS5 personal archive knowledge base...'
                    : 'Saving message to local SQLite database...'}
                </div>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Composer */}
      <div className="chat-input-container">
        {/* Attached image preview */}
        {attachedImage && (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '8px',
            padding: '4px 10px 4px 6px',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '8px',
            width: 'fit-content'
          }}>
            <img 
              src={attachedImage.file_path} 
              alt="Attachment" 
              style={{ height: '36px', width: '36px', borderRadius: '4px', objectFit: 'cover' }} 
            />
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {attachedImage.file_name}
            </span>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                padding: '2px'
              }}
              title="Remove attachment"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className="chat-input-box">
          <textarea 
            ref={textareaRef}
            className="chat-textarea"
            rows="1"
            placeholder={
              postMode === 'standard'
                ? "Write a post or note to your personal archive... (Press Enter to post)"
                : postMode === 'ai_analysis'
                ? "Ask a question to analyze across your personal archive... (Press Enter to analyze)"
                : "Enter search query for Google Cloud AI... (Press Enter to search)"
            }
            value={inputText}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
          />

          {/* Hidden image input */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImageSelect}
            accept="image/*"
            style={{ display: 'none' }}
          />

          <div className="chat-actions">
            {/* Attach Image Button */}
            <button
              type="button"
              className="btn-attach-image"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingImage || isSubmitting}
              style={{
                background: 'transparent',
                border: 'none',
                color: attachedImage ? 'var(--accent-secondary)' : 'var(--text-muted)',
                cursor: (uploadingImage || isSubmitting) ? 'not-allowed' : 'pointer',
                padding: '6px',
                display: 'flex',
                alignItems: 'center'
              }}
              title="Attach and embed image in post"
            >
              <Paperclip size={16} />
            </button>
          </div>
        </div>

        {/* Triple Action Selector & Submit Bar (Matching Community AI Archive) */}
        <div style={{ 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center', 
          marginTop: '10px', 
          flexWrap: 'wrap', 
          gap: '10px' 
        }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginRight: '2px' }}>
              Submission Mode:
            </span>
            <button
              type="button"
              onClick={() => setPostMode('standard')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                border: '1px solid',
                borderColor: postMode === 'standard' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                background: postMode === 'standard' ? 'rgba(139, 92, 246, 0.2)' : 'var(--bg-tertiary)',
                color: postMode === 'standard' ? '#fff' : 'var(--text-secondary)',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              1. Just Post As Is
            </button>
            <button
              type="button"
              onClick={() => setPostMode('ai_analysis')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                border: '1px solid',
                borderColor: postMode === 'ai_analysis' ? 'var(--accent-primary)' : 'var(--border-subtle)',
                background: postMode === 'ai_analysis' ? 'rgba(139, 92, 246, 0.2)' : 'var(--bg-tertiary)',
                color: postMode === 'ai_analysis' ? '#fff' : 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                transition: 'all 0.15s ease'
              }}
            >
              <Sparkles size={13} color="var(--accent-primary)" />
              2. Analysis of Local Archive
            </button>
            <button
              type="button"
              onClick={() => setPostMode('google_search')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                border: '1px solid',
                borderColor: postMode === 'google_search' ? '#4285F4' : 'var(--border-subtle)',
                background: postMode === 'google_search' ? 'rgba(66, 133, 244, 0.2)' : 'var(--bg-tertiary)',
                color: postMode === 'google_search' ? '#fff' : 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                transition: 'all 0.15s ease'
              }}
            >
              <Globe size={13} color="#4285F4" />
              3. Google Search (Gemini)
            </button>
          </div>

          <div>
            {isStreaming ? (
              <button className="btn-stop" onClick={onStopStreaming}>
                <Square size={14} />
                <span>Stop</span>
              </button>
            ) : (
              <button 
                type="button"
                onClick={handleSubmit}
                disabled={!inputText.trim() || isSubmitting}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  background: 'var(--accent-gradient)',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 600,
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  cursor: (!inputText.trim() || isSubmitting) ? 'not-allowed' : 'pointer',
                  opacity: (!inputText.trim() || isSubmitting) ? 0.6 : 1,
                  boxShadow: '0 2px 8px rgba(139, 92, 246, 0.3)',
                  transition: 'all 0.15s ease'
                }}
              >
                {isSubmitting ? (
                  <>
                    <Sparkles size={14} className="spin-icon" />
                    <span>Processing...</span>
                  </>
                ) : postMode === 'standard' ? (
                  <>
                    <span>Post As Is</span>
                    <Send size={13} />
                  </>
                ) : postMode === 'ai_analysis' ? (
                  <>
                    <Sparkles size={13} />
                    <span>Post & Analyze Archive</span>
                  </>
                ) : (
                  <>
                    <Globe size={13} />
                    <span>Post & Google Search</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Send to Document Writer Picker Modal */}
      {writerModalPayload && (
        <div className="modal-overlay" onClick={() => setWriterModalPayload(null)}>
          <div className="writer-picker-modal" onClick={(e) => e.stopPropagation()}>
            <div className="writer-picker-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '15px' }}>
                <FileEdit size={17} color="#22d3ee" />
                <span>Send Message to Document Writer</span>
              </div>
              <button
                type="button"
                className="writer-clear-btn"
                onClick={() => setWriterModalPayload(null)}
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="writer-picker-section">
              <label className="writer-picker-label">Create a New Document</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  className="writer-version-input"
                  value={newWriterDocTitle}
                  onChange={(e) => setNewWriterDocTitle(e.target.value)}
                  placeholder="New document title..."
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onSendToWriter({
                        title: newWriterDocTitle.trim() || 'Document from Chat',
                        contentMd: writerModalPayload.contentMd,
                        mode: 'new'
                      });
                      setWriterModalPayload(null);
                    }
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  className="writer-new-btn"
                  onClick={() => {
                    onSendToWriter({
                      title: newWriterDocTitle.trim() || 'Document from Chat',
                      contentMd: writerModalPayload.contentMd,
                      mode: 'new'
                    });
                    setWriterModalPayload(null);
                  }}
                >
                  <Plus size={14} />
                  <span>Create & Open</span>
                </button>
              </div>
            </div>

            <div className="writer-picker-section">
              <label className="writer-picker-label">Or Append to an Existing Document</label>
              <div className="writer-picker-list">
                {isLoadingWriterDocs ? (
                  <div className="writer-empty-hint" style={{ padding: '16px' }}>Loading documents...</div>
                ) : writerDocs.length === 0 ? (
                  <div className="writer-empty-hint" style={{ padding: '16px' }}>No existing documents yet.</div>
                ) : (
                  writerDocs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      className="writer-picker-doc-row"
                      onClick={() => {
                        onSendToWriter({
                          targetDocumentId: doc.id,
                          contentMd: writerModalPayload.contentMd,
                          mode: 'append'
                        });
                        setWriterModalPayload(null);
                      }}
                    >
                      <FileText size={14} color="var(--accent-primary)" />
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <div className="writer-doc-item-title">{doc.title || 'Untitled Document'}</div>
                        <div className="writer-doc-item-meta">
                          <span>{doc.word_count || 0} words</span>
                          <span>•</span>
                          <span>{new Date(doc.updated_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                        </div>
                      </div>
                      <span className="writer-picker-append-tag">Append</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
