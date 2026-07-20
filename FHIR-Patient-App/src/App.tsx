import { useEffect, useRef, useState } from "react";
import { PatientList } from "./PatientList";
import { PatientDetails } from "./PatientDetails";
import { HedisMeasures } from "./HedisMeasures";
import "./index.css";

const STORAGE_KEY = "medcare_logged_in";

export function App() {
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<"patients" | "hedis">("patients");
  const [loggedIn, setLoggedIn] = useState(false);
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("abc123");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const logoutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "true") {
      setLoggedIn(true);
    }
  }, []);

  const resetLogoutTimer = () => {
    if (logoutTimerRef.current) {
      window.clearTimeout(logoutTimerRef.current);
    }

    logoutTimerRef.current = window.setTimeout(() => {
      setLoggedIn(false);
      logoutTimerRef.current = null;
    }, 5 * 60 * 1000);
  };

  const handleLoginSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedUsername = username.trim();
    const trimmedPassword = password.trim();

    if (!trimmedUsername || !trimmedPassword) {
      setLoginError("Please enter both username and password.");
      return;
    }

    try {
      const response = await fetch("/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username: trimmedUsername, password: trimmedPassword }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        setLoginError(payload?.message ?? "Invalid username or password.");
        return;
      }

      window.localStorage.setItem(STORAGE_KEY, "true");
      setLoggedIn(true);
      setLoginError(null);
      setPassword("");
    } catch (err) {
      setLoginError("Unable to verify login at this time.");
    }
  };

  const handleLogout = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    setLoggedIn(false);
    if (logoutTimerRef.current) {
      window.clearTimeout(logoutTimerRef.current);
      logoutTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!loggedIn) {
      if (logoutTimerRef.current) {
        window.clearTimeout(logoutTimerRef.current);
        logoutTimerRef.current = null;
      }
      return;
    }

    resetLogoutTimer();
    const activityEvents = ["mousemove", "mousedown", "keydown", "touchstart", "scroll"];
    const handleActivity = () => resetLogoutTimer();

    activityEvents.forEach(eventName => window.addEventListener(eventName, handleActivity));
    return () => {
      activityEvents.forEach(eventName => window.removeEventListener(eventName, handleActivity));
      if (logoutTimerRef.current) {
        window.clearTimeout(logoutTimerRef.current);
        logoutTimerRef.current = null;
      }
    };
  }, [loggedIn]);

  return (
    <div className="min-h-screen w-screen overflow-x-hidden bg-transparent">
      <div className={`relative z-10 min-h-screen w-full ${loggedIn ? "" : "blur-sm"}`}>
        {loggedIn ? (
          <div className="absolute right-4 top-4 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              className="rounded-3xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500"
            >
              Logout
            </button>
          </div>
        ) : null}
        <h1 className="mb-4 pt-6 text-center text-5xl font-bold leading-tight text-blue-700">
          Med <span className="text-red-600">+</span> Care
        </h1>
        {loggedIn && !selectedPatientId ? (
          <nav className="mx-auto flex w-fit rounded-full border border-slate-300 bg-white/80 p-1 shadow-sm" aria-label="Main navigation">
            <button
              type="button"
              onClick={() => setActivePage("patients")}
              className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                activePage === "patients"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Patients
            </button>
            <button
              type="button"
              onClick={() => setActivePage("hedis")}
              className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                activePage === "hedis"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              HEDIS Measures
            </button>
          </nav>
        ) : null}
        {selectedPatientId ? (
          <PatientDetails patientId={selectedPatientId} onBack={() => setSelectedPatientId(null)} />
        ) : activePage === "hedis" ? (
          <HedisMeasures onPatientClick={setSelectedPatientId} />
        ) : (
          <PatientList onPatientClick={setSelectedPatientId} />
        )}
      </div>

      {!loggedIn ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-8">
          <div className="w-full max-w-md rounded-3xl border border-[#fbf0df]/15 bg-[#0f172a]/95 p-8 shadow-2xl shadow-black/60 backdrop-blur-xl">
            <div className="mb-6 text-center">
              <h2 className="text-3xl font-semibold text-white">Welcome back</h2>
              <p className="mt-2 text-sm text-slate-300">Please sign in to continue to Med + Care.</p>
            </div>
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <label className="block text-sm text-slate-300">
                Username
                <input
                  type="text"
                  value={username}
                  onChange={event => setUsername(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-[#fbf0df]/20 bg-[#111827] px-3 py-3 text-white outline-none focus:border-[#fbf0df] focus:ring-2 focus:ring-[#fbf0df]/30"
                  autoComplete="username"
                />
              </label>
              <label className="block text-sm text-slate-300">
                Password
                <input
                  type="password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-[#fbf0df]/20 bg-[#111827] px-3 py-3 text-white outline-none focus:border-[#fbf0df] focus:ring-2 focus:ring-[#fbf0df]/30"
                  autoComplete="current-password"
                />
              </label>
              {loginError ? <p className="text-sm text-red-300">{loginError}</p> : null}
              <button
                type="submit"
                className="w-full rounded-3xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-500"
              >
                Sign in
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {showLogoutConfirm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-8">
          <div className="w-full max-w-md rounded-3xl border border-[#fbf0df]/15 bg-[#0f172a]/95 p-8 shadow-2xl shadow-black/60 backdrop-blur-xl">
            <div className="mb-4 text-center">
              <h2 className="text-2xl font-semibold text-white">Confirm logout</h2>
              <p className="mt-2 text-sm text-slate-300">Are you sure you want to log out?</p>
            </div>
            <div className="flex flex-col gap-4 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="w-full rounded-3xl border border-slate-600 bg-slate-800/90 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-slate-700 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  handleLogout();
                  setShowLogoutConfirm(false);
                }}
                className="w-full rounded-3xl bg-red-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-red-500 sm:w-auto"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default App;
