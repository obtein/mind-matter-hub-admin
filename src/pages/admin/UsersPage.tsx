import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { UserPlus, RefreshCw, ShieldCheck, ShieldOff, KeyRound, Copy } from 'lucide-react';
import QueryError from '@/components/QueryError';

const SUPABASE_USERS_URL = 'https://supabase.com/dashboard/project/vhdhwnvfomwzauvqozxo/auth/users';

interface UserRecord {
  id: string;
  email: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  is_admin: boolean;
}

interface UserListData {
  users: UserRecord[];
  adminCount: number;
  currentUserId: string | null;
}

export default function UsersPage() {
  const queryClient = useQueryClient();
  const [showCreateInfo, setShowCreateInfo] = useState(false);
  // In the Tauri window a target="_blank" link has no browser to open, so only the copy button is shown there.
  const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  // Fetch users by joining profiles/device_heartbeats with admin_users
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin_user_list'],
    queryFn: async (): Promise<UserListData> => {
      // Get all unique users from device_heartbeats
      const { data: heartbeats, error: hbError } = await supabase
        .from('device_heartbeats')
        .select('user_id, user_email, created_at')
        .order('created_at', { ascending: false });
      if (hbError) throw hbError;

      // Get admin users
      const { data: admins, error: adminError } = await supabase
        .from('admin_users')
        .select('user_id');
      if (adminError) throw adminError;

      const { data: { session } } = await supabase.auth.getSession();

      const adminSet = new Set(admins?.map(a => a.user_id) || []);

      // Deduplicate by user_id; take the email from any row that has one
      const byId = new Map<string, UserRecord>();
      for (const hb of heartbeats || []) {
        const existing = byId.get(hb.user_id);
        if (existing) {
          if (!existing.email && hb.user_email) existing.email = hb.user_email;
          continue;
        }
        byId.set(hb.user_id, {
          id: hb.user_id,
          email: hb.user_email || null,
          created_at: hb.created_at || '',
          last_sign_in_at: null,
          is_admin: adminSet.has(hb.user_id),
        });
      }

      return {
        users: [...byId.values()],
        adminCount: adminSet.size,
        currentUserId: session?.user.id ?? null,
      };
    },
  });

  const users = data?.users;
  const adminCount = data?.adminCount ?? 0;
  const currentUserId = data?.currentUserId ?? null;

  const toggleAdmin = useMutation({
    mutationFn: async ({ userId, makeAdmin }: { userId: string; makeAdmin: boolean }) => {
      if (makeAdmin) {
        const { error } = await supabase
          .from('admin_users')
          .insert({ user_id: userId });
        if (error) throw error;
      } else {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user.id === userId) {
          throw new Error('Kendi admin yetkinizi kaldıramazsınız');
        }
        const { count, error: countError } = await supabase
          .from('admin_users')
          .select('user_id', { count: 'exact', head: true });
        if (countError) throw countError;
        if ((count ?? 0) <= 1) {
          throw new Error('Son admin kaldırılamaz');
        }
        const { error } = await supabase
          .from('admin_users')
          .delete()
          .eq('user_id', userId);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success('Admin durumu güncellendi');
      queryClient.invalidateQueries({ queryKey: ['admin_user_list'] });
    },
    onError: (err: any) => {
      toast.error(err.message || 'Admin durumu güncellenemedi');
    },
  });

  const resetPassword = useMutation({
    mutationFn: async (email: string) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Şifre sıfırlama e-postası gönderildi');
    },
    onError: (err: any) => {
      toast.error(err.message || 'Sıfırlama e-postası gönderilemedi');
    },
  });

  const copyUsersUrl = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_USERS_URL);
      toast.success('Bağlantı kopyalandı');
    } catch {
      toast.error('Bağlantı kopyalanamadı');
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold text-white">Kullanıcılar</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setShowCreateInfo(!showCreateInfo)}
            className="flex items-center gap-2 px-3 py-1.5 text-sm bg-green-600 hover:bg-green-700 text-white rounded transition-colors"
          >
            <UserPlus size={14} />
            Yeni Kullanıcı
          </button>
          <button
            onClick={() => refetch()}
            className="flex items-center gap-2 px-3 py-1.5 text-sm bg-slate-700 hover:bg-slate-600 text-white rounded transition-colors"
          >
            <RefreshCw size={14} />
            Yenile
          </button>
        </div>
      </div>

      {/* New users are created in the Supabase dashboard: public sign-up is disabled. */}
      {showCreateInfo && (
        <div className="mb-4 p-4 bg-slate-800 rounded-lg border border-slate-700 text-sm">
          <h3 className="font-medium text-white mb-2">Yeni Kullanıcı Oluşturma</h3>
          <p className="text-slate-300 mb-2">
            Yeni kullanıcılar bu uygulamadan değil, Supabase panelinden oluşturulur:
            <span className="text-white"> Authentication → Users → Add user</span>.
          </p>
          <p className="text-slate-400 mb-3">
            Kullanıcı, PsiTrak uygulamasına ilk kez giriş yaptıktan sonra bu listede görünür.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {inTauri ? (
              <code className="px-2 py-1 rounded bg-slate-900 text-slate-300 text-xs select-all break-all">
                {SUPABASE_USERS_URL}
              </code>
            ) : (
              <a
                href={SUPABASE_USERS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 underline break-all"
              >
                {SUPABASE_USERS_URL}
              </a>
            )}
            <button
              onClick={copyUsersUrl}
              className="flex items-center gap-1.5 px-2 py-1 text-xs bg-slate-700 hover:bg-slate-600 text-white rounded transition-colors"
            >
              <Copy size={12} />
              Bağlantıyı kopyala
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <p className="text-slate-400">Kullanıcılar yükleniyor...</p>
      ) : isError ? (
        <QueryError title="Kullanıcılar yüklenemedi" error={error} onRetry={() => refetch()} />
      ) : !users?.length ? (
        <p className="text-slate-400">Kullanıcı bulunamadı.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-400 uppercase bg-slate-800 border-b border-slate-700">
              <tr>
                <th className="px-4 py-3">E-posta</th>
                <th className="px-4 py-3">Kullanıcı ID</th>
                <th className="px-4 py-3">Admin</th>
                <th className="px-4 py-3">İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {users.map(user => {
                const isSelf = user.id === currentUserId;
                const isLastAdmin = user.is_admin && adminCount <= 1;
                const removeBlocked = user.is_admin && (isSelf || isLastAdmin);
                const adminTitle = !user.is_admin
                  ? 'Admin yap'
                  : isSelf
                  ? 'Kendi admin yetkinizi kaldıramazsınız'
                  : isLastAdmin
                  ? 'Son admin kaldırılamaz'
                  : 'Admin yetkisini kaldır';
                return (
                  <tr key={user.id} className="border-b border-slate-700 hover:bg-slate-800/50">
                    <td className="px-4 py-3 text-white">
                      {user.email ?? <span className="text-slate-500">— (e-posta bilinmiyor)</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-400 text-xs font-mono" title={user.id}>
                      {user.id.slice(0, 12)}...
                    </td>
                    <td className="px-4 py-3">
                      {user.is_admin ? (
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-green-900/50 text-green-400">
                          Admin
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-700 text-slate-400">
                          Kullanıcı
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button
                          onClick={() => toggleAdmin.mutate({ userId: user.id, makeAdmin: !user.is_admin })}
                          disabled={removeBlocked || toggleAdmin.isPending}
                          title={adminTitle}
                          className="p-1.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white transition-colors disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400 disabled:cursor-not-allowed"
                        >
                          {user.is_admin ? <ShieldOff size={16} /> : <ShieldCheck size={16} />}
                        </button>
                        <button
                          onClick={() => user.email && resetPassword.mutate(user.email)}
                          disabled={!user.email || resetPassword.isPending}
                          title={user.email ? 'Şifre sıfırlama gönder' : 'E-posta bilinmiyor; şifre sıfırlama gönderilemez'}
                          className="p-1.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white transition-colors disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400 disabled:cursor-not-allowed"
                        >
                          <KeyRound size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
