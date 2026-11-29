
"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { LockKeyhole, Mail, ArrowRight } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (!supabase) {
      setError("Supabase is not configured. Please check your environment variables.");
      return;
    }

    setLoading(true);

    try {
      // Sign in using your administrator account
      const { error: loginError } =
        await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

      if (loginError) {
  throw new Error(loginError.message);
}

      // Verify that this account has administrator permission
      const { data: isAdmin, error: adminError } =
        await supabase.rpc("is_support_admin");

      if (adminError || isAdmin !== true) {
        await supabase.auth.signOut();
        throw new Error(
          "This account does not have administrator permission."
        );
      }

      // Open the private support dashboard
      router.replace("/admin");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to sign in. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        background: "#f5f7f3",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "420px",
          padding: "36px",
          borderRadius: "20px",
          background: "#ffffff",
          boxShadow: "0 12px 40px rgba(19,45,39,0.10)",
        }}
      >
        <div
          style={{
            width: "54px",
            height: "54px",
            borderRadius: "15px",
            background: "#eaf4ed",
            color: "#176b4d",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "22px",
          }}
        >
          <LockKeyhole size={26} />
        </div>

        <p
          style={{
            color: "#176b4d",
            fontSize: "12px",
            fontWeight: 800,
            letterSpacing: "0.12em",
            marginBottom: "8px",
          }}
        >
          PRIVATE SUPPORT AREA
        </p>

        <h1
          style={{
            color: "#132d27",
            fontSize: "28px",
            fontWeight: 800,
            marginBottom: "9px",
          }}
        >
          Admin login
        </h1>

        <p
          style={{
            color: "#63746d",
            fontSize: "14px",
            lineHeight: 1.6,
            marginBottom: "28px",
          }}
        >
          Sign in to manage customer conversations and live support.
        </p>

        <form onSubmit={handleLogin}>
          <label
            htmlFor="admin-email"
            style={{
              display: "block",
              fontSize: "13px",
              fontWeight: 700,
              color: "#263b32",
              marginBottom: "8px",
            }}
          >
            EMAIL ADDRESS
          </label>

          <div style={{ position: "relative", marginBottom: "20px" }}>
            <Mail
              size={18}
              style={{
                position: "absolute",
                left: "14px",
                top: "15px",
                color: "#718078",
              }}
            />

            <input
              id="admin-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your admin email"
              style={{
                width: "100%",
                height: "48px",
                padding: "0 14px 0 43px",
                border: "1px solid #dce4dc",
                borderRadius: "10px",
                fontSize: "14px",
                outlineColor: "#176b4d",
              }}
            />
          </div>

          <label
            htmlFor="admin-password"
            style={{
              display: "block",
              fontSize: "13px",
              fontWeight: 700,
              color: "#263b32",
              marginBottom: "8px",
            }}
          >
            PASSWORD
          </label>

          <div style={{ marginBottom: "20px" }}>
            <input
              id="admin-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              style={{
                width: "100%",
                height: "48px",
                padding: "0 14px",
                border: "1px solid #dce4dc",
                borderRadius: "10px",
                fontSize: "14px",
                outlineColor: "#176b4d",
              }}
            />
          </div>

          {error && (
            <div
              role="alert"
              style={{
                padding: "12px",
                borderRadius: "9px",
                background: "#fff0ef",
                color: "#b42318",
                fontSize: "13px",
                marginBottom: "18px",
                lineHeight: 1.5,
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              height: "50px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "10px",
              border: "none",
              borderRadius: "10px",
              background: loading ? "#719487" : "#176b4d",
              color: "#ffffff",
              fontSize: "15px",
              fontWeight: 700,
              cursor: loading ? "not-allowed" : "pointer",
            }}
          >
            {loading ? "Signing in..." : "Sign in to dashboard"}
            {!loading && <ArrowRight size={18} />}
          </button>
        </form>

        <p
          style={{
            marginTop: "24px",
            textAlign: "center",
            color: "#819087",
            fontSize: "12px",
          }}
        >
          Authorized support administrator access only.
        </p>
      </div>
    </main>
  );
}
