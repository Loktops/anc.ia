import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    SafeAreaView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

type RawConversation = {
  id?: string | number;
  conv_id?: string | number;
  title?: string;
  name?: string;
  created_at?: string;
};

type Conversation = {
  id: string;
  title: string;
};

type RawMessage = {
  id?: string | number;
  role?: string;
  content?: string;
  message?: string;
  text?: string;
  created_at?: string;
};

type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
};

const API_BASE = 'http://192.168.1.11:8000/api';

function getConversationId(item: any): string {
  return String(
    item?.conv_id ??
      item?.conversation_id ??
      item?.id ??
      item?.data?.conv_id ??
      item?.data?.id ??
      ''
  );
}

function normalizeConversation(item: RawConversation, index: number): Conversation {
  const id = getConversationId(item) || `conv-${index}`;
  const title =
    item.title ||
    item.name ||
    `Conversa ${index + 1}`;

  return { id, title };
}

function normalizeConversations(payload: any): Conversation[] {
  const list =
    payload?.items ||
    payload?.data?.items ||
    payload?.data ||
    payload?.conversations ||
    payload;

  if (!Array.isArray(list)) return [];

  return list.map((item, index) => normalizeConversation(item, index));
}

function normalizeMessage(item: RawMessage, index: number): Message {
  const role = item?.role === 'assistant' ? 'assistant' : 'user';
  const content = item?.content || item?.message || item?.text || '';

  return {
    id: String(item?.id ?? `${role}-${index}-${Date.now()}`),
    role,
    content,
  };
}

function normalizeMessages(payload: any): Message[] {
  const list =
    payload?.items ||
    payload?.messages ||
    payload?.data?.messages ||
    payload?.data ||
    payload;

  if (!Array.isArray(list)) return [];

  return list
    .map((item, index) => normalizeMessage(item, index))
    .filter((msg) => msg.content.trim().length > 0);
}

function extractAssistantText(payload: any): string {
  return (
    payload?.assistant_message?.content ||
    payload?.assistant?.content ||
    payload?.reply ||
    payload?.response ||
    payload?.answer ||
    payload?.message ||
    payload?.content ||
    payload?.data?.assistant_message?.content ||
    payload?.data?.reply ||
    payload?.data?.response ||
    ''
  );
}

async function apiRequest(path: string, options?: RequestInit) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const text = await response.text();
  let data: any = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!response.ok) {
    throw new Error(
      typeof data === 'string'
        ? data
        : data?.detail || `Erro ${response.status}`
    );
  }

  return data;
}

async function createConversationOnApi(): Promise<string> {
  try {
    const data = await apiRequest('/conversations', {
      method: 'POST',
    });

    const convId = getConversationId(data);
    if (convId) return convId;
  } catch {}

  const data = await apiRequest('/conversations', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Nova conversa',
    }),
  });

  const convId = getConversationId(data);
  if (!convId) {
    throw new Error('Não foi possível identificar o ID da conversa criada.');
  }

  return convId;
}

async function sendChatToApi(convId: string, text: string) {
  const attempts = [
    { conv_id: convId, message: text },
    { conversation_id: convId, message: text },
    { conv_id: convId, content: text },
    { conversation_id: convId, content: text },
    { conv_id: convId, prompt: text },
    { message: text, conv_id: convId, role: 'user' },
  ];

  let lastError: any = null;

  for (const payload of attempts) {
    try {
      return await apiRequest('/chat', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error('Falha ao enviar mensagem para /api/chat');
}

export default function HomeScreen() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<FlatList<Message>>(null);

  const activeConversation = useMemo(() => {
    return conversations.find((item) => item.id === activeConvId) || null;
  }, [conversations, activeConvId]);

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 120);
    }
  }, [messages]);

  async function loadConversations() {
    try {
      setLoadingConversations(true);
      setError(null);

      const data = await apiRequest('/conversations');
      const list = normalizeConversations(data);

      setConversations(list);

      if (list.length > 0) {
        const first = list[0];
        setActiveConvId(first.id);
        await loadMessages(first.id);
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar conversas');
    } finally {
      setLoadingConversations(false);
    }
  }

  async function loadMessages(convId: string) {
    try {
      setLoadingMessages(true);
      setError(null);
      setActiveConvId(convId);

      const data = await apiRequest(`/conversations/${convId}/messages`);
      const list = normalizeMessages(data);

      setMessages(list);
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar mensagens');
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }

  async function createConversation() {
    try {
      setError(null);

      const convId = await createConversationOnApi();

      const newConv: Conversation = {
        id: convId,
        title: 'Nova conversa',
      };

      setConversations((prev) => [newConv, ...prev]);
      setActiveConvId(convId);
      setMessages([]);
    } catch (err: any) {
      setError(err.message || 'Erro ao criar conversa');
    }
  }

  async function sendMessage() {
    const text = input.trim();
    if (!text || sending) return;

    try {
      setSending(true);
      setError(null);

      let convId = activeConvId;

      if (!convId) {
        convId = await createConversationOnApi();

        const newConv: Conversation = {
          id: convId,
          title: 'Nova conversa',
        };

        setConversations((prev) => [newConv, ...prev]);
        setActiveConvId(convId);
      }

      const optimisticUserMessage: Message = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: text,
      };

      setMessages((prev) => [...prev, optimisticUserMessage]);
      setInput('');

      const data = await sendChatToApi(convId, text);

      const returnedConvId = getConversationId(data);
      if (returnedConvId && returnedConvId !== convId) {
        convId = returnedConvId;
        setActiveConvId(returnedConvId);
      }

      const returnedMessages = normalizeMessages(data);
      const assistantText = extractAssistantText(data);

      if (returnedMessages.length > 0) {
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const merged = [...prev];

          for (const item of returnedMessages) {
            if (!existingIds.has(item.id)) {
              merged.push(item);
            }
          }

          return merged;
        });
      } else if (assistantText) {
        const assistantMessage: Message = {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: assistantText,
        };

        setMessages((prev) => [...prev, assistantMessage]);
      } else {
        await loadMessages(convId);
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao enviar mensagem');
    } finally {
      setSending(false);
    }
  }

  function renderConversation({ item }: { item: Conversation }) {
    const isActive = item.id === activeConvId;

    return (
      <Pressable
        style={[styles.conversationCard, isActive && styles.conversationCardActive]}
        onPress={() => loadMessages(item.id)}
      >
        <Text
          style={[
            styles.conversationText,
            isActive && styles.conversationTextActive,
          ]}
          numberOfLines={2}
        >
          {item.title}
        </Text>
      </Pressable>
    );
  }

  function renderMessage({ item }: { item: Message }) {
    const isUser = item.role === 'user';

    return (
      <View
        style={[
          styles.messageRow,
          isUser ? styles.messageRowRight : styles.messageRowLeft,
        ]}
      >
        <View
          style={[
            styles.bubble,
            isUser ? styles.userBubble : styles.assistantBubble,
          ]}
        >
          <Text style={styles.bubbleRole}>
            {isUser ? 'Você' : 'Lucius'}
          </Text>
          <Text style={styles.bubbleText}>{item.content}</Text>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sidebar}>
          <View style={styles.sidebarHeader}>
            <Text style={styles.sidebarTitle}>Lucius</Text>

            <Pressable style={styles.newButton} onPress={createConversation}>
              <Text style={styles.newButtonText}>+ Nova</Text>
            </Pressable>
          </View>

          {loadingConversations ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#f97316" />
            </View>
          ) : (
            <FlatList
              data={conversations}
              keyExtractor={(item) => item.id}
              renderItem={renderConversation}
              contentContainerStyle={styles.sidebarList}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>

        <View style={styles.chatArea}>
          <View style={styles.chatHeader}>
            <Text style={styles.chatTitle}>
              {activeConversation?.title || 'Nova conversa'}
            </Text>
            <Text style={styles.chatSubtitle}>
              API: {API_BASE}
            </Text>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {loadingMessages ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#f97316" />
            </View>
          ) : (
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(item) => item.id}
              renderItem={renderMessage}
              contentContainerStyle={styles.messagesList}
              showsVerticalScrollIndicator={false}
            />
          )}

          <View style={styles.inputBar}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder="Digite sua mensagem..."
              placeholderTextColor="#94a3b8"
              style={styles.input}
              multiline
            />

            <Pressable
              style={[styles.sendButton, sending && styles.sendButtonDisabled]}
              onPress={sendMessage}
              disabled={sending}
            >
              <Text style={styles.sendButtonText}>
                {sending ? '...' : 'Enviar'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#020617',
  },
  container: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#020617',
  },
  sidebar: {
    width: 130,
    backgroundColor: '#0f172a',
    borderRightWidth: 1,
    borderRightColor: '#1e293b',
  },
  sidebarHeader: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  sidebarTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 12,
  },
  newButton: {
    backgroundColor: '#f97316',
    paddingVertical: 10,
    borderRadius: 12,
  },
  newButtonText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '700',
  },
  sidebarList: {
    padding: 8,
    gap: 8,
  },
  conversationCard: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 10,
  },
  conversationCardActive: {
    backgroundColor: '#ea580c',
  },
  conversationText: {
    color: '#cbd5e1',
    fontSize: 13,
    fontWeight: '600',
  },
  conversationTextActive: {
    color: '#fff',
  },
  chatArea: {
    flex: 1,
    backgroundColor: '#020617',
  },
  chatHeader: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  chatTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  chatSubtitle: {
    color: '#94a3b8',
    fontSize: 12,
    marginTop: 4,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messagesList: {
    padding: 16,
    gap: 12,
    paddingBottom: 24,
  },
  messageRow: {
    width: '100%',
    marginBottom: 10,
  },
  messageRowLeft: {
    alignItems: 'flex-start',
  },
  messageRowRight: {
    alignItems: 'flex-end',
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  userBubble: {
    backgroundColor: '#f97316',
  },
  assistantBubble: {
    backgroundColor: '#1e293b',
  },
  bubbleRole: {
    color: '#e2e8f0',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  bubbleText: {
    color: '#fff',
    fontSize: 15,
    lineHeight: 22,
  },
  inputBar: {
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    padding: 12,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-end',
  },
  input: {
    flex: 1,
    backgroundColor: '#0f172a',
    color: '#fff',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
    maxHeight: 120,
  },
  sendButton: {
    backgroundColor: '#f97316',
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.6,
  },
  sendButtonText: {
    color: '#fff',
    fontWeight: '700',
  },
  errorBox: {
    margin: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#7f1d1d',
  },
  errorText: {
    color: '#fecaca',
    fontSize: 13,
  },
});