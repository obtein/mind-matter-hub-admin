import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Send, RefreshCw, RotateCcw, MessageSquare } from 'lucide-react';
import QueryError from '@/components/QueryError';
import { formatDate } from '@/lib/date';

interface AdminCommand {
  id: string;
  created_at: string;
  command_type: string;
  payload: any;
  target_user_id: string | null;
  status: string;
}

interface KnownUser {
  user_id: string;
  user_email: string | null;
}

type CommandType = 'force_update' | 'show_message' | 'restart';

type CommandTarget = { kind: 'all' } | { kind: 'user'; email: string };

const ALLOWED_COMMANDS: readonly CommandType[] = ['force_update', 'show_message', 'restart'];

async function fetchKnownUsers(): Promise<KnownUser[]> {
  const { data, error } = await supabase
    .from('device_heartbeats')
    .select('user_id, user_email');
  if (error) throw error;
  return (data ?? []) as KnownUser[];
}

/**
 * Exact, case-insensitive email match done in JS, so "_" and "%" are never wildcards.
 * Throws unless exactly one user id matches.
 */
async function resolveTargetUserId(email: string): Promise<string> {
  const wanted = email.trim().toLowerCase();
  const users = await fetchKnownUsers();
  const ids = new Set(
    users
      .filter(u => (u.user_email ?? '').trim().toLowerCase() === wanted)
      .map(u => u.user_id),
  );
  if (ids.size === 0) {
    throw new Error(`"${email.trim()}" e-postasına sahip bir cihaz bulunamadı. Komut gönderilmedi.`);
  }
  if (ids.size > 1) {
    throw new Error(`"${email.trim()}" e-postası birden fazla kullanıcıyla eşleşti. Komut gönderilmedi.`);
  }
  return [...ids][0];
}

const COMMAND_LABELS: Record<CommandType, string> = {
  force_update: 'güncelleme',
  restart: 'yeniden başlatma',
  show_message: 'mesaj',
};

export default function CommandsPage() {
  const queryClient = useQueryClient();
  const [messageText, setMessageText] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [broadcast, setBroadcast] = useState(false);
  const [pendingBroadcast, setPendingBroadcast] = useState<CommandType | null>(null);

  const { data: commands, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin_commands'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('admin_commands')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data as AdminCommand[];
    },
    refetchInterval: 15000,
  });

  const { data: knownUsers } = useQuery({
    queryKey: ['command_known_users'],
    queryFn: fetchKnownUsers,
    refetchInterval: 60000,
  });

  const emailById = new Map<string, string>();
  for (const u of knownUsers ?? []) {
    if (u.user_email && !emailById.has(u.user_id)) emailById.set(u.user_id, u.user_email);
  }
  const knownEmails = [...new Set(emailById.values())].sort();

  const sendCommand = useMutation({
    mutationFn: async (params: { command_type: CommandType; payload?: any; target: CommandTarget }) => {
      if (!ALLOWED_COMMANDS.includes(params.command_type)) {
        throw new Error(`Invalid command type: ${params.command_type}`);
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      // A NULL target is a broadcast to every device, so it is only written when the
      // admin explicitly chose "Tüm cihazlar". A typed email must resolve to one user.
      const targetUserId =
        params.target.kind === 'all' ? null : await resolveTargetUserId(params.target.email);

      const { error } = await supabase.from('admin_commands').insert({
        command_type: params.command_type,
        payload: params.payload || null,
        target_user_id: targetUserId,
        status: 'pending',
        issued_by: user.id,
      });
      if (error) throw error;
    },
    onSuccess: (_data, params) => {
      toast.success('Komut gönderildi');
      queryClient.invalidateQueries({ queryKey: ['admin_commands'] });
      if (params.command_type === 'show_message') setMessageText('');
    },
    onError: (err: any) => {
      toast.error(err.message || 'Komut gönderilemedi');
    },
  });

  /** Returns the target the admin chose, or null (with a toast) when none was chosen. */
  const currentTarget = (): CommandTarget | null => {
    if (broadcast) return { kind: 'all' };
    if (!targetEmail.trim()) {
      toast.error('Hedef kullanıcının e-postasını girin veya "Tüm cihazlar" seçeneğini işaretleyin');
      return null;
    }
    return { kind: 'user', email: targetEmail.trim() };
  };

  const handleDeviceCommand = (command_type: 'force_update' | 'restart') => {
    const target = currentTarget();
    if (!target) return;
    if (target.kind === 'all') {
      setPendingBroadcast(command_type);
      return;
    }
    sendCommand.mutate({ command_type, target });
  };

  const confirmBroadcast = () => {
    if (pendingBroadcast === 'show_message') {
      sendCommand.mutate({
        command_type: 'show_message',
        payload: { message: messageText.trim() },
        target: { kind: 'all' },
      });
    } else if (pendingBroadcast) {
      sendCommand.mutate({ command_type: pendingBroadcast, target: { kind: 'all' } });
    }
    setPendingBroadcast(null);
  };

  const handleSendMessage = () => {
    if (!messageText.trim()) {
      toast.error('Lütfen bir mesaj girin');
      return;
    }
    const target = currentTarget();
    if (!target) return;
    if (target.kind === 'all') {
      setPendingBroadcast('show_message');
      return;
    }
    sendCommand.mutate({
      command_type: 'show_message',
      payload: { message: messageText.trim() },
      target,
    });
  };

  return (
    <div>
      <h1 className="text-xl font-bold text-white mb-4">Komutlar</h1>

      {/* Hedef seçimi */}
      <div className="mb-4 space-y-2">
        <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={broadcast}
            onChange={e => setBroadcast(e.target.checked)}
            className="accent-orange-500"
          />
          Tüm cihazlar
        </label>
        <div>
          <label className="block text-slate-400 text-xs mb-1">Hedef kullanıcı e-posta (tam eşleşme)</label>
          <input
            type="text"
            list="known-user-emails"
            placeholder="kullanici@ornek.com"
            value={targetEmail}
            disabled={broadcast}
            onChange={e => setTargetEmail(e.target.value)}
            className="px-3 py-1.5 text-sm rounded bg-slate-700 text-white border border-slate-600 w-80 focus:outline-none focus:border-blue-500 disabled:opacity-50"
          />
          <datalist id="known-user-emails">
            {knownEmails.map(email => (
              <option key={email} value={email} />
            ))}
          </datalist>
        </div>
        <p className="text-xs text-slate-500">
          {broadcast
            ? 'Komutlar tüm cihazlara gönderilecek.'
            : 'Komutlar yalnızca bu e-postaya sahip kullanıcıya gönderilir. Eşleşme yoksa komut gönderilmez.'}
        </p>
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap gap-3 mb-6">
        <button
          onClick={() => handleDeviceCommand('force_update')}
          disabled={sendCommand.isPending}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 text-white rounded text-sm font-medium transition-colors"
        >
          <RefreshCw size={16} />
          {broadcast ? 'Tümünü Güncelle' : 'Güncelle'}
        </button>
        <button
          onClick={() => handleDeviceCommand('restart')}
          disabled={sendCommand.isPending}
          className="flex items-center gap-2 px-4 py-2 bg-orange-600 hover:bg-orange-700 disabled:bg-orange-800 text-white rounded text-sm font-medium transition-colors"
        >
          <RotateCcw size={16} />
          {broadcast ? 'Tümünü Yeniden Başlat' : 'Yeniden Başlat'}
        </button>
      </div>

      {/* Mesaj gönder */}
      <div className="mb-6 p-4 bg-slate-800 rounded-lg border border-slate-700">
        <h3 className="text-sm font-medium text-white mb-2 flex items-center gap-2">
          <MessageSquare size={16} />
          Mesaj Gönder
        </h3>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Mesajınızı yazın..."
            value={messageText}
            onChange={e => setMessageText(e.target.value)}
            className="flex-1 px-3 py-2 text-sm rounded bg-slate-700 text-white border border-slate-600 focus:outline-none focus:border-blue-500"
            onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
          />
          <button
            onClick={handleSendMessage}
            disabled={sendCommand.isPending}
            className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 disabled:bg-green-800 text-white rounded text-sm font-medium transition-colors"
          >
            <Send size={16} />
            Gönder
          </button>
        </div>
      </div>

      {/* Komut geçmişi */}
      <h2 className="text-lg font-semibold text-white mb-3">Komut Geçmişi</h2>
      {isLoading ? (
        <p className="text-slate-400">Yükleniyor...</p>
      ) : isError ? (
        <QueryError title="Komut geçmişi yüklenemedi" error={error} onRetry={() => refetch()} />
      ) : !commands?.length ? (
        <p className="text-slate-400">Henüz komut gönderilmedi.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-400 uppercase bg-slate-800 border-b border-slate-700">
              <tr>
                <th className="px-4 py-3">Tarih</th>
                <th className="px-4 py-3">Tür</th>
                <th className="px-4 py-3">Veri</th>
                <th className="px-4 py-3">Hedef</th>
                <th className="px-4 py-3">Durum</th>
              </tr>
            </thead>
            <tbody>
              {commands.map(cmd => (
                <tr key={cmd.id} className="border-b border-slate-700 hover:bg-slate-800/50">
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {formatDate(cmd.created_at)}
                  </td>
                  <td className="px-4 py-3 text-white font-medium">{cmd.command_type}</td>
                  <td className="px-4 py-3 text-slate-400 max-w-xs truncate">
                    {cmd.payload ? JSON.stringify(cmd.payload) : '-'}
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    {cmd.target_user_id === null ? (
                      'Tümü'
                    ) : emailById.has(cmd.target_user_id) ? (
                      emailById.get(cmd.target_user_id)
                    ) : (
                      <span className="font-mono text-xs text-slate-400" title={cmd.target_user_id}>
                        {cmd.target_user_id.slice(0, 12)}...
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${
                        cmd.status === 'pending'
                          ? 'bg-yellow-900/50 text-yellow-400'
                          : cmd.status === 'executed'
                          ? 'bg-green-900/50 text-green-400'
                          : 'bg-slate-700 text-slate-400' /* expired or unknown */
                      }`}
                    >
                      {cmd.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Broadcast confirmation. An in-app dialog rather than window.confirm, whose behaviour differs between webviews. */}
      {pendingBroadcast && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-full max-w-md p-5 bg-slate-800 border border-slate-600 rounded-lg shadow-xl">
            <h3 className="text-white font-semibold mb-2">Tüm cihazlara gönderilsin mi?</h3>
            <p className="text-sm text-slate-300 mb-4">
              Bu {COMMAND_LABELS[pendingBroadcast]} komutu, uygulamayı kullanan <strong>tüm cihazlara</strong>{' '}
              gönderilecek. Açık oturumlar etkilenebilir.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setPendingBroadcast(null)}
                className="px-4 py-1.5 text-sm bg-slate-600 hover:bg-slate-500 text-white rounded transition-colors"
              >
                İptal
              </button>
              <button
                onClick={confirmBroadcast}
                className="px-4 py-1.5 text-sm bg-orange-600 hover:bg-orange-700 text-white rounded transition-colors"
              >
                Evet, tümüne gönder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
