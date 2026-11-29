"use client";

import { MessageCircle } from "lucide-react";

const WHATSAPP_NUMBER = "917989581582";

const whatsappMessage =
  "Hi! I'm interested in booking a Kerala taxi/tour. Can you help me?";

export default function FloatingWhatsApp() {
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    whatsappMessage
  )}`;

  return (
    <a
      href={whatsappUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      className="floating-whatsapp"
    >
      <span className="floating-whatsapp-label">
        <strong>Chat with us</strong>
        <small>WhatsApp support</small>
      </span>

      <span className="floating-whatsapp-icon">
        <MessageCircle size={28} strokeWidth={2.2} />
      </span>
    </a>
  );
}