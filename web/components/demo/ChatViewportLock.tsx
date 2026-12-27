"use client";

import { useEffect } from "react";

export function ChatViewportLock() {
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.classList.add("chat-app");
    body.classList.add("chat-app");
    return () => {
      html.classList.remove("chat-app");
      body.classList.remove("chat-app");
    };
  }, []);

  return null;
}
