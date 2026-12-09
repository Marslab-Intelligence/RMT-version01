import React, { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import useResource from '../lib/useResource';
import { REMI_EXPORT_FORMATS, readRemiExportRequest } from '../lib/remiExportRequest.js';

const RemiChatContext = createContext(null);
const SmartImportWizard = lazy(() => import('../components/import/SmartImportWizard'));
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

function documentReply(event, data) {
  switch (event) {
    case 'analyzed':
      return `I found ${data} rows in a renewal table. Check the field mapping and open the preview to review missing details and possible duplicates.`;
    case 'reviewOnly': {
      const type = { invoice: 'an invoice', quotation: 'a quotation', contract: 'a contract', renewal: 'a renewal document' }[data.documentType];
      return type
        ? `This looks like ${type}. I reviewed the file without changing any RMT records.`
        : 'I reviewed the file. I couldn’t identify it as a renewal, invoice, quotation or contract. No RMT records changed.';
    }
    case 'preview':
      return `The preview has ${data.willImport} rows ready to import or update, ${data.duplicates} possible duplicates and ${data.incomplete + data.needsService} rows that need details or a service selection. You can approve the ready rows in the review window.`;
    case 'dateOrder':
      return 'Some renewal dates are ambiguous. Choose day/month/year or month/day/year in the review window before approving the import.';
    case 'saving':
      return 'Saving the approved renewal import…';
    case 'saved':
      return `Saved the renewal import. Added ${data.imported}, updated ${data.updated}, skipped ${data.skippedDuplicates} duplicate rows and held back ${data.heldBack} rows. Import batch ${data.batchId}.`;
    case 'unconfirmed':
      return `I couldn’t confirm a save. ${data} Check import history if the connection was interrupted.`;
    case 'error':
      return `I couldn’t prepare the document. ${data}`;
    default:
      return 'Document review closed before approval. No renewals were saved.';
  }
}

function documentTable(review) {
  return {
    columns: ['File review', 'Result'],
    rows: [
      ['Sections read', review.sheets],
      ['Table rows detected', review.tableRows],
      ['Renewal tables detected', review.renewalTables],
      ['Recognized fields', review.columns.join(', ') || 'None'],
    ],
  };
}

function answerDocumentFollowUp(question, history) {
  const prompt = question.trim().toLowerCase();
  if (!/\b(?:this|that|attached|uploaded|the) (?:file|document|attachment|upload)\b/.test(prompt)) return null;
  const document = history.findLast(message => message.documentStatus);
  if (!document) return null;
  if (/\b(?:save|saved|import|imported|change|changed|commit|committed)\b/.test(prompt)) {
    return { text: document.text, intent: 'document_status' };
  }
  if (/\b(?:summari[sz]e|review|report|overview|read|fields?|columns?|rows?|find|found|show|what)\b/.test(prompt)) {
    return { text: document.text, table: document.table, intent: 'document_review' };
  }
  return null;
}

function RemiChatStore({ children, storageKey, authFetch, profileEnabled, documentEnabled }) {
  const [chat, setChat] = useState(() => loadChat(storageKey));
  const [pendingActions, setPendingActions] = useState(new Set());
  const [documentImport, setDocumentImport] = useState(null);
  const activeDocument = useRef(null);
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

  const sendQuestion = (text, { retry = false, sourceMessageId } = {}) => {
    const question = text.trim();
    const { activeSessionId: id, sessions } = current.current;
    if (!question || requests.current.has(id)) return null;

    const session = sessions.find(item => item.id === id);
    const createdAt = Date.now();
    const previous = session?.messages || EMPTY_MESSAGES;
    const userMessage = retry ? previous.at(-2) : { id: newId(), role: 'user', text: question, createdAt, sourceMessageId };
    if (userMessage?.role !== 'user') return null;
    const controller = new AbortController();
    requests.current.set(id, controller);

    const history = retry ? previous.slice(0, -2) : previous;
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
        const request = readRemiExportRequest(question);
        const fetchReply = async (query, reportOnly = false) => {
          const response = await authFetch('/api/assistant/ask', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ question: query, context, reportOnly }),
            signal: controller.signal,
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Could not answer that.');
          context = data.context || {};
          const { answer, intent, table, evidence, actionCard, followUps, visual } = data;
          return { text: answer, intent, table, evidence, actionCard, followUps, visual, query: question };
        };
        if (!request) {
          reply = answerDocumentFollowUp(question, history) || await fetchReply(question);
        } else if (!Object.hasOwn(REMI_EXPORT_FORMATS, request.format)) {
          reply = { intent: 'export_help', text: 'I can export to Excel, PDF, CSV, JSON, Markdown or plain text. Which format would you like?' };
        } else if (request.needsSource) {
          reply = { intent: 'export_help', text: 'Which reply should I use for the file? You can choose Export on that reply or ask for today’s renewal snapshot.' };
        } else {
          const { createRemiArtifact, findRemiExportSource, readRemiExportSource } = await import('../lib/remiExport.js');
          const report = request.query ? answerDocumentFollowUp(request.query, history) || await fetchReply(request.query, request.reportOnly) : null;
          const saved = report ? null : findRemiExportSource(history, request, userMessage.sourceMessageId);
          const source = report ? (report.visual || report.table?.rows?.length) && readRemiExportSource(report) : saved?.source;
          if (source) {
            const artifact = await createRemiArtifact(request.format, source);
            reply = { text: 'Your file is ready to download.', intent: 'export', artifact, exportSourceMessageId: saved?.sourceMessageId };
          } else {
            const text = history.length
              ? 'Which reply should I export? Choose Export on that reply or tell me which report you want.'
              : 'What should I put in the file? You can ask for today’s renewal snapshot or provide the data here.';
            reply = report || { intent: 'export_help', text };
          }
        }
        if (controller.signal.aborted) reply = { text: 'Stopped.' };
      } catch (error) {
        reply = { text: controller.signal.aborted ? 'Stopped.' : error.message || 'Could not complete that request.', error: !controller.signal.aborted };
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

  const startDocumentImport = (file) => {
    const { activeSessionId: sessionId, sessions } = current.current;
    if (!documentEnabled || !file || activeDocument.current || requests.current.has(sessionId)) return;
    const replyId = newId();
    const createdAt = Date.now();
    const session = sessions.find(item => item.id === sessionId);
    const attachment = { file, replyId, sessionId };
    activeDocument.current = attachment;
    setDocumentImport(attachment);
    const updated = {
      id: sessionId,
      title: session?.title || 'Renewal document review',
      createdAt: session?.createdAt ?? createdAt,
      lastUpdated: createdAt,
      context: session?.context || {},
      messages: [
        ...(session?.messages || EMPTY_MESSAGES),
        { id: newId(), role: 'user', text: `Attached ${file.name}`, createdAt },
        { id: replyId, role: 'assistant', text: 'Reviewing the uploaded file…', documentStatus: 'checking', createdAt },
      ],
    };
    update(state => ({ ...state, sessions: [updated, ...state.sessions.filter(item => item.id !== sessionId)].slice(0, 30) }));
  };

  const updateDocument = (attachment, event, data) => {
    if (activeDocument.current !== attachment) return;
    const change = { text: documentReply(event, data), documentStatus: event };
    if (event === 'reviewOnly' && data.review) change.table = documentTable(data.review);
    if (event === 'unconfirmed') attachment.saveUnconfirmed = true;
    updateMessage(attachment.sessionId, attachment.replyId, change);
  };

  const closeDocument = (attachment, result) => {
    if (activeDocument.current !== attachment) return;
    if (result !== 'finished' && !attachment.saveUnconfirmed) updateDocument(attachment, 'closed');
    activeDocument.current = null;
    setDocumentImport(null);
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
      documentEnabled,
      documentImportOpen: !!documentImport,
      startDocumentImport,
      startChat,
      selectChat,
      deleteChat,
      sendQuestion,
      exportMessage: (sourceMessageId, format) => sendQuestion(`Export this as ${REMI_EXPORT_FORMATS[format]}`, { sourceMessageId }),
      saveVoiceBriefing,
      rateMessage,
      pendingActions,
      beginAction,
      dismissAction: id => updateMessage(current.current.activeSessionId, id, { actionDismissed: true }),
      stopReply: () => requests.current.get(current.current.activeSessionId)?.abort(),
    }}>
      {children}
      {documentImport && (
        <Suspense fallback={null}>
          <SmartImportWizard
            key={documentImport.replyId}
            remiDocument={documentImport.file}
            onDocumentUpdate={(event, data) => updateDocument(documentImport, event, data)}
            onClose={result => closeDocument(documentImport, result)}
          />
        </Suspense>
      )}
    </RemiChatContext.Provider>
  );
}

export function RemiChatProvider({ children }) {
  const { user, authFetch } = useAuth();
  const storageKey = user?.id == null ? null : `rmt_remi_chat:${user.tenantId ?? ''}:${user.id}`;
  const profileEnabled = !!storageKey && ['super_admin', 'dept_admin', 'user', 'ceo'].includes(user?.role);
  const documentEnabled = profileEnabled;
  return (
    <RemiChatStore key={storageKey ?? 'signed-out'} storageKey={storageKey} authFetch={authFetch} profileEnabled={profileEnabled} documentEnabled={documentEnabled}>
      {children}
    </RemiChatStore>
  );
}

export function useRemiChat() {
  return useContext(RemiChatContext);
}
