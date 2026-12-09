import React, { useState } from 'react';
import { 
  MessageSquarePlus, 
  Settings, 
  Trash2, 
  Bot,
  Circle,
  BookOpen,
  Network,
  FileEdit,
  Pencil,
  FolderOpen,
  Mail
} from 'lucide-react';
import { getObsidianExportStatus } from '../utils/obsidianStatus';

export default function Sidebar({
  currentView,
  setCurrentView,
  conversations,
  activeConvId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onRenameConversation,
  providerHealth,
  onOpenSettings
}) {
  const isCollapsed = currentView === 'writer' || currentView === 'mindmap' || currentView === 'folders' || currentView === 'email';
  const [editingConvId, setEditingConvId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  const commitRename = (convId) => {
    const clean = editingTitle.trim();
    if (clean && onRenameConversation) {
      onRenameConversation(convId, clean);
    }
    setEditingConvId(null);
  };

  return (
    <aside className={`sidebar ${isCollapsed ? 'sidebar-collapsed' : ''}`}>
      {/* Brand Header */}
      <div className="sidebar-header">
        <div className="logo-group">
          <div className="logo-icon-wrap" title="Personal AI Archive">
            <Bot size={20} />
          </div>
          {!isCollapsed && <span className="logo-title">Personal AI Archive</span>}
        </div>
        <button 
          className="nav-tab" 
          onClick={onOpenSettings}
          title="Settings & API Keys"
          style={{ padding: '6px' }}
        >
          <Settings size={18} />
        </button>
      </div>

      {/* Main View Navigation Tabs */}
      <div className="sidebar-nav">
        <button 
          className={`nav-tab ${currentView === 'chat' ? 'active' : ''}`}
          onClick={() => setCurrentView('chat')}
          title="Chat"
        >
          <MessageSquarePlus size={14} />
          {!isCollapsed && <span>Chat</span>}
        </button>
        <button 
          className={`nav-tab ${currentView === 'mindmap' ? 'active' : ''}`}
          onClick={() => setCurrentView('mindmap')}
          title="Mind Map"
        >
          <Network size={14} />
          {!isCollapsed && <span>Mind Map</span>}
        </button>
        <button 
          className={`nav-tab ${currentView === 'writer' ? 'active' : ''}`}
          onClick={() => setCurrentView('writer')}
          title="Document Writer"
        >
          <FileEdit size={14} />
          {!isCollapsed && <span>Writer</span>}
        </button>
        <button 
          className={`nav-tab ${currentView === 'folders' ? 'active' : ''}`}
          onClick={() => setCurrentView('folders')}
          title="Drive Folders (Local AI)"
        >
          <FolderOpen size={13} />
          {!isCollapsed && <span>Folders</span>}
        </button>
        <button 
          className={`nav-tab ${currentView === 'email' ? 'active' : ''}`}
          onClick={() => setCurrentView('email')}
          title="Email (Read-Only IMAP & Local AI)"
        >
          <Mail size={13} />
          {!isCollapsed && <span>Email</span>}
        </button>
      </div>

      {/* Actions */}
      {!isCollapsed && (
      <div className="sidebar-actions" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <button className="btn-new-chat" onClick={onNewConversation}>
          <MessageSquarePlus size={16} />
          <span>New Conversation</span>
        </button>
        <button 
          className={`btn-obsidian-sidebar ${currentView === 'obsidian' ? 'active' : ''}`}
          onClick={() => setCurrentView('obsidian')}
          title="Search, browse, and sync your Obsidian Vault notes"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            padding: '9px 14px',
            borderRadius: '8px',
            background: currentView === 'obsidian' ? 'rgba(168, 85, 247, 0.22)' : 'rgba(168, 85, 247, 0.1)',
            border: `1px solid ${currentView === 'obsidian' ? 'rgba(168, 85, 247, 0.55)' : 'rgba(168, 85, 247, 0.25)'}`,
            color: '#d8b4fe',
            fontWeight: 600,
            fontSize: '13px',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            boxShadow: currentView === 'obsidian' ? '0 0 12px rgba(168, 85, 247, 0.3)' : 'none'
          }}
        >
          <BookOpen size={16} color="#c084fc" />
          <span>Obsidian Notes</span>
        </button>
      </div>
      )}

      {/* Recent Conversations List */}
      {!isCollapsed && (
      <div className="conv-list">
        {conversations.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
            No conversations yet. Start one!
          </div>
        ) : (
          conversations.map((conv) => (
            <div 
              key={conv.id}
              className={`conv-item ${activeConvId === conv.id && currentView === 'chat' ? 'active' : ''}`}
              onClick={() => {
                onSelectConversation(conv.id);
                setCurrentView('chat');
              }}
            >
              <div className="conv-info">
                {editingConvId === conv.id ? (
                  <input
                    type="text"
                    className="conv-rename-input"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => commitRename(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename(conv.id);
                      } else if (e.key === 'Escape') {
                        setEditingConvId(null);
                      }
                    }}
                    autoFocus
                  />
                ) : (
                  <div
                    className="conv-title"
                    onDoubleClick={(e) => {
                      if (!onRenameConversation) return;
                      e.stopPropagation();
                      setEditingConvId(conv.id);
                      setEditingTitle(conv.title || '');
                    }}
                  >
                    {conv.title || 'Untitled Conversation'}
                  </div>
                )}
                <div className="conv-meta">
                  {(() => {
                    const obs = getObsidianExportStatus(conv);
                    return (
                      <span
                        className={`obsidian-dot obsidian-dot-${obs.color}`}
                        title={obs.title}
                        aria-label={obs.label}
                      />
                    );
                  })()}
                  <span style={{ textTransform: 'capitalize', color: 'var(--text-secondary)' }}>
                    {conv.default_provider || conv.provider || 'AI'}
                  </span>
                  { (conv.default_model || conv.model) && (
                    <>
                      <span>/</span>
                      <span style={{ maxWidth: '80px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={conv.default_model || conv.model}>
                        {conv.default_model || conv.model}
                      </span>
                    </>
                  )}
                  <span>•</span>
                  <span>{new Date(conv.updated_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                </div>
              </div>
              {onRenameConversation && (
                <button
                  className="conv-delete-btn"
                  title="Rename thread"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingConvId(conv.id);
                    setEditingTitle(conv.title || '');
                  }}
                >
                  <Pencil size={13} />
                </button>
              )}
              <button 
                className="conv-delete-btn"
                title="Delete thread"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteConversation(conv.id);
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>
      )}

      {/* Footer Provider Live Status */}
      {!isCollapsed && (
      <div className="sidebar-footer">
        <div className="health-status-row">
          <span style={{ color: 'var(--text-muted)' }}>Providers</span>
          <div className="provider-pills">
            {['gemini', 'ollama', 'lmstudio'].map((p) => {
              const status = providerHealth?.[p];
              const isOnline = status?.available === true;
              return (
                <div key={p} className="provider-pill" title={`${p}: ${isOnline ? 'Available' : 'Offline'}`}>
                  <div className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
                  <span style={{ textTransform: 'capitalize' }}>{p === 'lmstudio' ? 'LM Studio' : p}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      )}
    </aside>
  );
}
