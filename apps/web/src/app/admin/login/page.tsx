"use client";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useState } from "react";
import { WHATSAPP_LINK } from "@/lib/whatsapp";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { setAdminFallbackSession, hasAdminFallbackSession, defaultRecoveryCode, isDevBuild, showRecoveryEntry } from "@/lib/adminSession";
import { Eye, EyeOff, Loader2, LogIn, Lock, Mail, ShieldCheck, AlertTriangle, Globe, KeyRound } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<"credentials" | "backend" | "network" | null>(null);
  const [passwordHelp, setPasswordHelp] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const isPasswordValid = password.length >= 6;
  const canSubmit = isEmailValid && isPasswordValid && !isLoading;

  // Already in a fallback session? go straight to admin. (Dev builds only.)
  /* Two one-time browser-only reads on mount: the dev fallback session (a
   * redirect) and the last-used email box. Neither can run during render — the
   * static export prerenders this page with an empty email field. */
  useLoaderEffect(() => {
    if (isDevBuild && hasAdminFallbackSession()) {
      router.replace("/admin");
    }
    try {
      const saved = localStorage.getItem("chinasuuq-admin-email");
      if (saved) setEmail(saved);
    } catch { /* Private browsing may disable storage. */ }
  }, [router]);

  const submitRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    // Hard gate: the recovery path does not exist in production builds.
    if (!isDevBuild) {
      setError("Recovery codes are disabled in production.");
      setErrorType("credentials");
      return;
    }
    // Also refuse an empty code explicitly (belt & braces — defaultRecoveryCode
    // is only non-empty in dev, but an empty-string comparison must never pass).
    if (!recoveryCode.trim() || recoveryCode.trim() !== defaultRecoveryCode) {
      setError("Incorrect recovery code.");
      setErrorType("credentials");
      return;
    }
    setAdminFallbackSession(true);
    try { localStorage.setItem("chinasuuq-admin-email", email || "admin@chinasuuq.com"); } catch (e) {
      console.warn("[admin/login] could not remember email (recovery path)", e);
    }
    router.replace("/admin");
    router.refresh();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorType(null);
    if (!canSubmit) return;

    setIsLoading(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError) {
        const msg = (authError.message || "").toLowerCase();
        if (msg.includes("database") || msg.includes("schema") || msg.includes("unexpected") || msg.includes("network")) {
          setErrorType("backend");
          setError(isDevBuild
            ? "The authentication service is having issues (backend error). You can use the recovery code to access Mission Control."
            : "The authentication service is having issues. Please try again shortly.");
        } else if (msg.includes("invalid login credentials") || msg.includes("invalid email")) {
          setErrorType("credentials");
          setError("Invalid email or password. Please try again.");
        } else if (msg.includes("email not confirmed")) {
          setErrorType("credentials");
          setError("This email hasn't been confirmed yet. Check your inbox or contact support.");
        } else {
          setErrorType("credentials");
          setError("Sign-in failed. Please check your details or contact support.");
        }
        return;
      }

      if (data?.session) {
        try { localStorage.setItem("chinasuuq-admin-email", email.trim()); } catch (e) {
          console.warn("[admin/login] could not remember email", e);
        }
        router.push("/admin");
        router.refresh();
      } else {
        setErrorType("backend");
        setError("We could not start a staff session. Please sign in again.");
      }
    } catch (err: unknown) {
      // Only to explain the failure to the operator, never to branch on
      // string contents: a 400 from the auth service and a dead network both
      // land here, and the message below covers the transport case only when
      // nothing more specific came back.
      console.warn("[admin/login] sign-in failed", err);
      setErrorType("network");
      setError(isDevBuild
        ? "Could not reach the authentication service. Use the recovery code to access Mission Control."
        : "Could not reach the authentication service. Please try again shortly.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh bg-white text-dark-900 [--admin-border:#d7dce3] [--admin-surface:white] [--admin-text:#161c26] [--admin-text-faint:#6a7280]">
      <aside aria-hidden="true" className="relative m-4 hidden w-[48%] rounded-3xl flex-col justify-end overflow-hidden bg-dark-950 p-12 text-white lg:flex xl:p-16">
        <img
          src="/admin/freight.webp"
          alt=""
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover object-top"
        />
        <div className="absolute inset-0 bg-linear-to-t from-[#06111d]/95 via-[#06111d]/10 to-transparent" />
        <div className="relative">
          <div className="flex items-center gap-3 text-[13px] font-medium">
            China
            <span className="flex w-24 items-center before:size-1.5 before:rounded-full before:bg-brand-500 after:h-px after:flex-1 after:bg-white/60" />
            Somalia
          </div>
          <p className="mt-4 max-w-[16ch] text-[clamp(32px,3.5vw,66px)] leading-[1.06] font-semibold tracking-[-.045em] text-balance">
            From sourcing to delivery.
          </p>
        </div>
      </aside>

      <main className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="w-full max-w-[390px]">
          <div>
            <div className="mb-8">
              <div className="flex items-center gap-2 text-[26px] font-bold tracking-[-.045em] text-dark-900">
                <img src="/icons/chinasuuq-192.png" alt="ChinaSuuq" className="rounded-xl" width="52" height="52" />
                <span aria-hidden="true">China<span className="text-brand-500">Suuq</span></span>
              </div>
              <h1 className="mt-10 text-[34px] font-semibold tracking-[-.045em] text-dark-900">Mission Control</h1>
              <p className="mt-1 text-sm text-dark-900/65">Sign in with your ChinaSuuq staff account.</p>
            </div>

            {/* Error banner */}
            {error && (
              <div role="alert" className="mb-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {errorType === "backend" ? "Authentication service issue" : errorType === "network" ? "Connection issue" : "Unable to sign in"}
                  </p>
                  <p className="mt-0.5 opacity-80">{error}</p>
                  {errorType === "backend" && (
                    <p className="mt-1.5 opacity-70">
                      Please try again in a moment. If this continues, contact the operations administrator.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Login form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Email */}
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-dark-800">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dark-900/50" />
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@chinasuuq.com"
                    autoComplete="username"
                    required
                    className="admin-input h-12 rounded-lg pl-10 text-base sm:text-sm"
                  />
                </div>
              </div>

              {/* Password */}
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-dark-800">
                    Password
                  </label>
                  <button type="button" onClick={() => setPasswordHelp((visible) => !visible)}
                    aria-expanded={passwordHelp} aria-controls="password-help" className="min-h-10 text-xs font-semibold text-brand-700 hover:underline">
                    Forgot password?
                  </button>
                </div>
                {passwordHelp && (
                  <p role="status" id="password-help" className="mb-3 rounded-xl bg-warm-50 p-3 text-sm text-dark-700">
                    Ask your staff administrator to restore access or{" "}
                    <a className="font-semibold text-brand-700 underline" href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">contact support</a>.
                    Never share your password or verification codes.
                  </p>
                )}
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dark-900/50" />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                    className="admin-input h-12 rounded-lg pl-10 text-base pr-12 sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-lg text-dark-900/60 transition-colors hover:text-dark-900"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={!canSubmit}
                className={cn(
                  "admin-btn-primary h-12 w-full rounded-lg text-dark-950 shadow-none hover:bg-brand-400",
                  !canSubmit && "cursor-not-allowed opacity-50"
                )}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in…
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" />
                    Sign in to Mission Control
                  </>
                )}
              </button>
            </form>

            {showRecoveryEntry && (<>
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-dark-900/[0.08]" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-dark-900/50">or</span>
              <div className="h-px flex-1 bg-dark-900/[0.08]" />
            </div>

            {!showRecovery ? (
              <button
                type="button"
                onClick={() => setShowRecovery(true)}
                className="flex w-full items-center justify-center gap-2 text-xs font-medium text-dark-900/40 transition-colors hover:text-brand-500"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Use recovery code
              </button>
            ) : (
              <form onSubmit={submitRecovery} className="space-y-3">
                <div>
                  <label htmlFor="recovery" className="mb-1.5 block text-sm font-medium text-dark-800">
                    Recovery code
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dark-900/50" />
                    <input
                      id="recovery"
                      type="password"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="Enter recovery code"
                      required
                    className="admin-input h-12 rounded-lg pl-10 text-base sm:text-sm"
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-dark-900/40">
                    Recovery code is a fallback when the auth service is unavailable. Set/change it in Admin Settings.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={!recoveryCode.trim()}
                  className="admin-btn-primary h-12 w-full rounded-lg text-dark-950 shadow-none hover:bg-brand-400"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Access Mission Control
                </button>
              </form>
            )}

            </>)}
          </div>

          {/* Footer */}
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-dark-100 pt-5">
            <p className="text-center text-xs text-dark-900/65">
              Need help?{" "}
              <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">
                Contact support
              </a>
            </p>
            <div className="flex items-center gap-1.5 text-xs text-dark-900/65">
              <Globe className="h-3.5 w-3.5" />
              Staff access
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
