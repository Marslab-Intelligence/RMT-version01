import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import useResource from '../lib/useResource';

const RemiChatContext = createContext(null);
const EMPTY_MESSAGES = [];
const DEFAULT_PROFILE = { displayName: 'Remi', timeZone: null };
const newId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');

function loadChat(storageKey) {
  if (storageKey) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (typeof saved?.activeSessionId === 'string' && Array.isArray(saved.sessions)) return saved;
    } catch {
      // Chat can still work in memory when browser storage is unavailable.
    }
  }
  return { activeSessionId: newId(), sessions: [] };
}

function RemiChatStore({ children, storageKey, authFetch, profileEnabled }) {
  const [chat, setChat] = useState(() => loadChat(storageKey));
  const [pendingActions, setPendingActions] = useState(new Set());
  const current = useRef(chat);
  const requests = useRef(new Map());
  const actions = useRef(new Set());
  const [savedProfile, setSavedProfile] = useState(null);
  const loadProfile = useCallback(async (signal) => {
    const res = await authFetch('/api/account/remi-profile', { signal });
    if (!res.ok) throw new Error('Could not load your Remi settings.');
    return res.json();
  }, [authFetch]);
  const profileResource = useResource(loadProfile, 0, profileEnabled);

  const saveProfile = async (nextProfile) => {
    const res = await authFetch('/api/account/remi-profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextProfile),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save your Remi settings.');
    setSavedProfile(data);
    return data;
  };

  useEffect(() => {
    const pending = requests.current;
    return () => {
      for (const controller of pending.values()) controller.abort();
      pending.clear();
    };
  }, []);

  const update = (change) => {
    const next = change(current.current);
    current.current = next;
    setChat(next);
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Keep the active chat available even if storage is full or disabled.
      }
    }
  };

  const activeSession = chat.sessions.find(session => session.id === chat.activeSessionId);
  const startChat = () => update(state => ({ ...state, activeSessionId: newId() }));

  const selectChat = (id) => update(state => (
    state.sessions.some(session => session.id === id) ? { ...state, activeSessionId: id } : state
  ));

  const deleteChat = (id) => {
    requests.current.get(id)?.abort();
    requests.current.delete(id);
    update(state => ({
      activeSessionId: state.activeSessionId === id ? newId() : state.activeSessionId,
      sessions: state.sessions.filter(session => session.id !== id),
    }));
  };

  const saveVoiceBriefing = (id, voiceRequestId, { answer, table }) => {
    const { activeSessionId, sessions } = current.current;
    if (id !== activeSessionId || requests.current.has(id)) return false;
    const session = sessions.find(item => item.id === id);
    const replyId = `voice-${voiceRequestId}`;
    if (session?.messages.some(message => message.id === replyId)) return true;

    const timestamp = Date.now();
    const updated = {
      id,
      title: session?.title || 'Portfolio briefing',
      createdAt: session?.createdAt ?? timestamp,
      lastUpdated: timestamp,
      context: session?.context || {},
      messages: [
        ...(session?.messages || EMPTY_MESSAGES),
        { id: newId(), role: 'user', text: 'Run a portfolio briefing (voice)', createdAt: timestamp },
        { id: replyId, role: 'assistant', text: answer, table, createdAt: timestamp },
      ],
    };
    update(state => ({ ...state, sessions: [updated, ...state.sessions.filter(item => item.id !== id)].slice(0, 30) }));
    return true;
  };

  const sendQuestion = (text, { retry = false } = {}) => {
    const question = text.trim();
    const { activeSessionId: id, sessions } = current.current;
    if (!question || requests.current.has(id)) return null;

    const session = sessions.find(item => item.id === id);
    const createdAt = Date.now();
    const userMessage = { id: newId(), role: 'user', text: question, createdAt };
    const controller = new AbortController();
    requests.current.set(id, controller);

    const previous = session?.messages || EMPTY_MESSAGES;
    const updatedSession = {
      id,
      title: session?.title || (question.length > 42 ? `${question.slice(0, 42)}…` : question),
      createdAt: session?.createdAt ?? createdAt,
      lastUpdated: createdAt,
      messages: retry ? previous.slice(0, -1) : [...previous, userMessage],
      context: session?.context || {},
    };
    update(state => ({
      ...state,
      sessions: [updatedSession, ...state.sessions.filter(item => item.id !== id)].slice(0, 30),
    }));

    const completion = (async () => {
      let reply;
      let context = updatedSession.context;
      try {
        const response = await authFetch('/api/assistant/ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, context }),
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not answer that.');
        context = data.context || {};
        const { answer, intent, table, evidence, actionCard, followUps } = data;
        reply = {
          text: answer, intent, table, evidence, actionCard, followUps, query: question,
        };
      } catch (error) {
        reply = { text: controller.signal.aborted ? 'Stopped.' : error.message || 'Could not answer that.' };
      }

      if (requests.current.get(id) !== controller) return;
      requests.current.delete(id);
      update(state => ({
        ...state,
        sessions: state.sessions.map(item => item.id === id ? {
          ...item,
          context,
          lastUpdated: Date.now(),
          messages: [...item.messages, { id: newId(), role: 'assistant', createdAt: Date.now(), ...reply }],
        } : item),
      }));
    })();

    return { id: userMessage.id, completion };
  };

  const updateMessage = (sessionId, id, change) => {
    update(chatState => ({
      ...chatState,
      sessions: chatState.sessions.map(item => item.id === sessionId ? {
        ...item,
        messages: item.messages.map(entry => entry.id === id ? { ...entry, ...change } : entry),
      } : item),
    }));
  };

  const rateMessage = async (id, reaction) => {
    const state = current.current;
    const session = state.sessions.find(item => item.id === state.activeSessionId);
    const message = session?.messages.find(item => item.id === id);
    if (!message?.query || message.reaction) return;

    updateMessage(session.id, id, { reaction });
    try {
      await authFetch('/api/assistant/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: message.query, isPositive: reaction === 'up' }),
      });
    } catch {
      // Feedback submission is best-effort.
    }
  };

  const beginAction = (id, { restore = false } = {}) => {
    const { activeSessionId, sessions } = current.current;
    const message = sessions.find(item => item.id === activeSessionId)?.messages.find(item => item.id === id);
    const result = message?.actionResult;
    if (!message?.actionCard || message.actionDismissed || actions.current.has(id)) return null;
    if (restore ? !result?.restorableId : !!result) return null;

    actions.current.add(id);
    setPendingActions(new Set(actions.current));
    return (actionResult) => {
      if (actionResult) updateMessage(activeSessionId, id, { actionResult });
      actions.current.delete(id);
      setPendingActions(new Set(actions.current));
    };
  };

  return (
    <RemiChatContext.Provider value={{
      ...chat,
      profile: savedProfile || profileResource.data || DEFAULT_PROFILE,
      profileResource,
      saveProfile,
      messages: activeSession?.messages || EMPTY_MESSAGES,
      busy: requests.current.has(chat.activeSessionId),
      startChat,
      selectChat,
      deleteChat,
      sendQuestion,
      saveVoiceBriefing,
      rateMessage,
      pendingActions,
      beginAction,
      dismissAction: id => updateMessage(current.current.activeSessionId, id, { actionDismissed: true }),
      stopReply: () => requests.current.get(current.current.activeSessionId)?.abort(),
    }}>
      {children}
    </RemiChatContext.Provider>
  );
}

export function RemiChatProvider({ children }) {
  const { user, authFetch } = useAuth();
  const storageKey = user?.id == null ? null : `rmt_remi_chat:${user.tenantId ?? ''}:${user.id}`;
  const profileEnabled = !!storageKey && ['super_admin', 'dept_admin', 'user', 'ceo'].includes(user?.role);
  return (
    <RemiChatStore key={storageKey ?? 'signed-out'} storageKey={storageKey} authFetch={authFetch} profileEnabled={profileEnabled}>
      {children}
    </RemiChatStore>
  );
}

export function useRemiChat() {
  return useContext(RemiChatContext);
}
