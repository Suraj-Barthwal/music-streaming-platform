import { FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { Logo } from "../components/icons";
import { supabase } from "../lib/supabase";
import { newAccount } from "../lib/account";
import { authMessage, useAuth } from "../store/auth";

type Mode = "login" | "register" | "verify" | "forgot" | "reset";

const TITLES: Record<Mode, string> = {
  login: "Log in to keep listening",
  register: "Create your account",
  verify: "Confirm your email",
  forgot: "Reset your password",
  reset: "Choose a new password",
};
const BUTTONS: Record<Mode, string> = {
  login: "Log in",
  register: "Create account",
  verify: "Confirm",
  forgot: "Send code",
  reset: "Update password",
};

export function AuthForm({ variant = "page", initialMode = "login" }: { variant?: "page" | "embedded"; initialMode?: "login" | "register" }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [form, setForm] = useState({ email: "", username: "", password: "", code: "" });
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
  };

  const resend = async () => {
    setError(null);
    const { error } = await supabase.auth.resend({ type: "signup", email: form.email });
    if (error) setError(authMessage(error));
    else setInfo("A new code is on its way.");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: form.email, password: form.password });
        if (error) {
          if (/not confirmed/i.test(error.message)) {
            await supabase.auth.resend({ type: "signup", email: form.email });
            setMode("verify");
            setInfo("Your email isn't confirmed yet. We sent you a new code.");
            return;
          }
          throw error;
        }
      } else if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: form.email,
          password: form.password,
          options: { data: newAccount(form.username.trim()) },
        });
        if (error) throw error;
        if (data.user && data.user.identities?.length === 0) throw new Error("This email is already registered. Try logging in.");
        if (!data.session) {
          setMode("verify");
          setInfo("We sent a code to " + form.email + ".");
        }
      } else if (mode === "verify") {
        const { error } = await supabase.auth.verifyOtp({ email: form.email, token: form.code.trim(), type: "signup" });
        if (error) throw error;
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(form.email);
        if (error) throw error;
        setMode("reset");
        setInfo("If that email has an account, we sent it a code.");
      } else {
        const { error } = await supabase.auth.verifyOtp({ email: form.email, token: form.code.trim(), type: "recovery" });
        if (error) throw error;
        const { error: e2 } = await supabase.auth.updateUser({ password: form.password });
        if (e2) throw e2;
      }
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const needsCode = mode === "verify" || mode === "reset";
  const needsPassword = mode === "login" || mode === "register" || mode === "reset";

  return (
    <form className={`auth-card ${variant}`} onSubmit={submit}>
      {variant === "page" && (
        <>
          <div className="brand big"><Logo /> HarmonyStream</div>
          <h1>{TITLES[mode]}</h1>
        </>
      )}
      <label>Email<input type="email" required autoComplete="email" value={form.email} onChange={set("email")} readOnly={needsCode} /></label>
      {mode === "register" && <label>Username<input required minLength={2} maxLength={40} autoComplete="username" value={form.username} onChange={set("username")} /></label>}
      {needsCode && <label>Code from your email<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={10} value={form.code} onChange={set("code")} /></label>}
      {needsPassword && (
        <label>{mode === "reset" ? "New password" : "Password"}<input type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} value={form.password} onChange={set("password")} />{mode !== "login" && <small>At least 8 characters</small>}</label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {info && <p role="status">{info}</p>}
      <button className="primary" disabled={busy}>{busy ? "Please wait..." : BUTTONS[mode]}</button>
      {mode === "login" && (
        <p className="switch"><button type="button" className="link-btn" onClick={() => switchMode("forgot")}>Forgot password?</button></p>
      )}
      {mode === "verify" && (
        <p className="switch"><button type="button" className="link-btn" onClick={() => void resend()}>Resend code</button></p>
      )}
      <p className="switch">
        {mode === "login" ? "New here?" : mode === "register" ? "Already have an account?" : "Back to"}{" "}
        <button type="button" className="link-btn" onClick={() => switchMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? "Create an account" : "Log in"}
        </button>
      </p>
    </form>
  );
}

export function AuthPage() {
  const user = useAuth((s) => s.user);
  if (user) return <Navigate to="/" replace />;
  return (
    <div className="auth">
      <AuthForm />
    </div>
  );
}