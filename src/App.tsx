import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Session } from '@supabase/supabase-js';
import Login from '@/pages/Login';
import AdminDashboard from '@/pages/AdminDashboard';

/** True when the signed-in user has a row in admin_users. RLS lets every user read their own row. */
async function isAdminUser(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('admin_users')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  // The user id whose admin_users row was found. Compared with the current session's
  // user id on every render, so a session switch can never reuse a stale result.
  const [verifiedAdminId, setVerifiedAdminId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Set when the admin check itself failed (network, expired token). The session is kept
  // so a transient error does not sign a real admin out; the user can retry.
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkAttempt, setCheckAttempt] = useState(0);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Every session must belong to an admin: a fresh login, a session restored from
  // storage, or a session switched by another sign-in. Non-admins are signed out.
  const userId = session?.user.id ?? null;
  useEffect(() => {
    setCheckError(null);
    if (!userId) {
      setVerifiedAdminId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      let admin: boolean;
      try {
        admin = await isAdminUser(userId);
      } catch (err: any) {
        // Query failed (network, expired token): keep the session and offer a retry.
        if (!cancelled) setCheckError(err?.message || 'Bilinmeyen hata');
        return;
      }
      if (cancelled) return;
      if (admin) {
        setVerifiedAdminId(userId);
        return;
      }
      toast.error('Erişim reddedildi. Admin yetkiniz yok.');
      // Local scope only: signing out must not revoke this user's sessions on other devices.
      await supabase.auth.signOut({ scope: 'local' });
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, checkAttempt]);

  const authed = session !== null && userId !== null && verifiedAdminId === userId;

  if (session && !authed && checkError) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-900 text-white">
        <div className="max-w-md p-6 bg-slate-800 border border-slate-700 rounded-lg text-center">
          <p className="font-medium mb-2">Yetki kontrolü başarısız.</p>
          <p className="text-sm text-red-400 mb-4 break-words">{checkError}</p>
          <div className="flex justify-center gap-2">
            <button
              onClick={() => setCheckAttempt(n => n + 1)}
              className="px-4 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
            >
              Tekrar dene
            </button>
            <button
              onClick={() => supabase.auth.signOut({ scope: 'local' })}
              className="px-4 py-1.5 text-sm bg-slate-600 hover:bg-slate-500 text-white rounded transition-colors"
            >
              Çıkış yap
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading || (session && !authed)) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-900 text-white">
        Loading...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Toaster position="top-right" richColors />
      <Routes>
        <Route path="/login" element={authed ? <Navigate to="/" /> : <Login />} />
        <Route path="/*" element={authed ? <AdminDashboard /> : <Navigate to="/login" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
