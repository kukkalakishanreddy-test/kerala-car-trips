
"use client";

import {
  FormEvent,
  ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  MessageCircle,
  X,
  Send,
  Headphones,
  Loader2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

type ChatMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_role: "customer" | "admin";
  body: string;
  created_at: string;
};

type Conversation = {
  id: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  status: "open" | "closed";
};

type CustomerChatProps = {
  children: ReactNode;
};

export default function CustomerChat({ children }: CustomerChatProps) {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Initialise anonymous customer session.
  useEffect(() => {
    let cancelled = false;

    async function initialiseChat() {
      if (!supabase) {
        setError("Chat is temporarily unavailable.");
        setLoading(false);
        return;
      }

      try {
        let { data: userData, error: userError } =
          await supabase.auth.getUser();

        if (userError || !userData.user) {
          const { data, error: signInError } =
            await supabase.auth.signInAnonymously();

          if (signInError) throw signInError;

          userData = { user: data.user };
        }

        const user = userData.user;

        if (!user) {
          throw new Error("Unable to start a chat session.");
        }

        if (cancelled) return;

        setUserId(user.id);

        const { data: existingConversation, error: conversationError } =
          await supabase
            .from("support_conversations")
            .select("*")
            .eq("customer_id", user.id)
            .eq("status", "open")
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (conversationError) throw conversationError;

        if (!cancelled && existingConversation) {
          setConversation(existingConversation as Conversation);
        }
      } catch (err) {
        console.error("Customer chat initialisation error:", err);

        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to connect to support."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    initialiseChat();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load messages and listen for real-time replies.
  useEffect(() => {
    if (!supabase || !conversation?.id) return;

    let active = true;

    async function loadMessages() {
      const { data, error: messageError } = await supabase!
        .from("support_messages")
        .select("*")
        .eq("conversation_id", conversation!.id)
        .order("created_at", { ascending: true });

      if (messageError) {
        console.error("Unable to load chat messages:", messageError);
        return;
      }

      if (active) {
        setMessages((data || []) as ChatMessage[]);
      }
    }

    loadMessages();

    const channel = supabase
      .channel(`customer-chat-${conversation.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "support_messages",
          filter: `conversation_id=eq.${conversation.id}`,
        },
        (payload) => {
          const newMessage = payload.new as ChatMessage;

          setMessages((current) => {
            if (current.some((item) => item.id === newMessage.id)) {
              return current;
            }

            return [...current, newMessage];
          });
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase?.removeChannel(channel);
    };
  }, [conversation?.id]);

  // Scroll to the latest message.
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({
        behavior: "smooth",
      });
    }
  }, [messages, isOpen]);

  // Send customer message.
  async function handleSend(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (!supabase || !userId) {
      setError("Chat is not connected. Please refresh the page.");
      return;
    }

    const trimmedMessage = message.trim();

    if (!trimmedMessage) return;

    if (!conversation && !name.trim()) {
      setError("Please enter your name first.");
      return;
    }

    setSending(true);

    try {
      let activeConversation = conversation;

      // Create conversation for a new customer.
      if (!activeConversation) {
        const { data, error: createError } = await supabase
          .from("support_conversations")
          .insert({
            customer_id: userId,
            customer_name: name.trim(),
            customer_email: email.trim() || null,
            customer_phone: phone.trim() || null,
            status: "open",
          })
          .select("*")
          .single();

        if (createError) throw createError;

        activeConversation = data as Conversation;
        setConversation(activeConversation);
      }

      // Insert customer message.
      const { error: sendError } = await supabase
        .from("support_messages")
        .insert({
          conversation_id: activeConversation.id,
          sender_id: userId,
          sender_role: "customer",
          body: trimmedMessage,
        });

      if (sendError) throw sendError;

      // Update conversation activity.
      const { error: updateError } = await supabase
        .from("support_conversations")
        .update({
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeConversation.id);

      if (updateError) throw updateError;

      setMessage("");
    } catch (err) {
      console.error("Unable to send chat message:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Message could not be sent. Please try again."
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {/* Homepage navigation button */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="btn btn-primary nav-cta"
        style={{
          border: "none",
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        {children}
      </button>

      {/* Chat window rendered outside the page layout */}
      {mounted &&
        createPortal(
          isOpen ? (
            <div
              style={{
                position: "fixed",
                right: "24px",
                bottom: "24px",
                zIndex: 2147483000,
                width: "min(360px, calc(100vw - 32px))",
                height: "min(570px, 75vh)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                borderRadius: "16px",
                border: "1px solid #e5e7eb",
                backgroundColor: "#ffffff",
                boxShadow: "0 10px 35px rgba(0,0,0,0.2)",
                fontFamily: "Arial, sans-serif",
              }}
            >
              {/* Chat header */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  backgroundColor: "#176b4d",
                  color: "#ffffff",
                  padding: "16px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: "50%",
                      backgroundColor: "rgba(255,255,255,0.15)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Headphones size={22} />
                  </div>

                  <div>
                    <p style={{ fontWeight: 600, margin: 0 }}>
                      Customer Support
                    </p>
                    <p
                      style={{
                        fontSize: 12,
                        color: "rgba(255,255,255,0.8)",
                        margin: "4px 0 0",
                      }}
                    >
                      We're here to help you
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close chat"
                  style={{
                    border: 0,
                    background: "transparent",
                    color: "#ffffff",
                    cursor: "pointer",
                    padding: 8,
                  }}
                >
                  <X size={21} />
                </button>
              </div>

              {/* Messages area */}
              <div
                style={{
                  flex: 1,
                  overflowY: "auto",
                  backgroundColor: "#f9fafb",
                  padding: 16,
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    borderRadius: 12,
                    backgroundColor: "#ffffff",
                    padding: 12,
                    fontSize: 14,
                    color: "#4b5563",
                    boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                  }}
                >
                  Hello! Welcome to our Kerala taxi and tour service. Send us
                  a message and our team will get back to you.
                </div>

                {loading && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                      padding: 24,
                      fontSize: 14,
                      color: "#6b7280",
                    }}
                  >
                    <Loader2 className="animate-spin" size={18} />
                    Connecting to support...
                  </div>
                )}

                {!loading && !conversation && !error && (
                  <p
                    style={{
                      textAlign: "center",
                      fontSize: 12,
                      color: "#6b7280",
                    }}
                  >
                    Please enter your details and send your first message.
                  </p>
                )}

                {messages.map((item) => {
                  const isCustomer = item.sender_role === "customer";

                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        justifyContent: isCustomer
                          ? "flex-end"
                          : "flex-start",
                      }}
                    >
                      <div
                        style={{
                          maxWidth: "85%",
                          borderRadius: 16,
                          borderBottomRightRadius: isCustomer ? 4 : 16,
                          borderBottomLeftRadius: isCustomer ? 16 : 4,
                          padding: "8px 12px",
                          fontSize: 14,
                          backgroundColor: isCustomer
                            ? "#176b4d"
                            : "#ffffff",
                          color: isCustomer ? "#ffffff" : "#1f2937",
                          boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <p
                          style={{
                            whiteSpace: "pre-wrap",
                            margin: 0,
                          }}
                        >
                          {item.body}
                        </p>

                        <p
                          style={{
                            margin: "6px 0 0",
                            textAlign: "right",
                            fontSize: 10,
                            color: isCustomer ? "#d1fae5" : "#9ca3af",
                          }}
                        >
                          {new Date(item.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })}

                <div ref={messagesEndRef} />
              </div>

              {/* Customer message form */}
              <form
                onSubmit={handleSend}
                style={{
                  padding: 12,
                  borderTop: "1px solid #e5e7eb",
                  backgroundColor: "#ffffff",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                {!conversation && (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name *"
                      required
                      disabled={loading || sending}
                      style={inputStyle}
                    />

                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address (optional)"
                      disabled={loading || sending}
                      style={inputStyle}
                    />

                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Phone / WhatsApp (optional)"
                      disabled={loading || sending}
                      style={inputStyle}
                    />
                  </div>
                )}

                {error && (
                  <p
                    style={{
                      fontSize: 12,
                      color: "#dc2626",
                      overflowWrap: "anywhere",
                      margin: 0,
                    }}
                  >
                    {error}
                  </p>
                )}

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <input
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Type your message..."
                    disabled={loading || sending || !userId}
                    style={{
                      ...inputStyle,
                      flex: 1,
                      minWidth: 0,
                      borderRadius: 24,
                      padding: "12px 16px",
                    }}
                  />

                  <button
                    type="submit"
                    disabled={
                      loading || sending || !userId || !message.trim()
                    }
                    aria-label="Send message"
                    style={{
                      width: 44,
                      height: 44,
                      minWidth: 44,
                      borderRadius: "50%",
                      border: 0,
                      backgroundColor: "#176b4d",
                      color: "#ffffff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      opacity:
                        loading || sending || !userId || !message.trim()
                          ? 0.5
                          : 1,
                    }}
                  >
                    {sending ? (
                      <Loader2 className="animate-spin" size={19} />
                    ) : (
                      <Send size={18} />
                    )}
                  </button>
                </div>
              </form>
            </div>
          ) : null,
          document.body
        )}
    </>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  borderRadius: 8,
  border: "1px solid #e5e7eb",
  padding: "10px 12px",
  fontSize: 13,
  outline: "none",
  backgroundColor: "#ffffff",
  color: "#111827",
};
