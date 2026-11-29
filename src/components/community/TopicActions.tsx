'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { ContentActions } from './ContentActions';
export function TopicActions({ id, authorId, locked }: { id: string; authorId: string; locked: boolean }) {
  const [user, setUser] = useState<string | null>(null); const [admin, setAdmin] = useState(false); const router = useRouter();
  useEffect(() => { let active = true; const client = createSupabaseBrowserClient(); void client.auth.getUser().then(async ({ data }) => { if (!active) return; setUser(data.user?.id ?? null); if (data.user) { const { data: flag } = await client.rpc('is_admin'); if (active) setAdmin(flag === true); } }).catch(() => {}); return () => { active = false; }; }, []);
  return user ? <ContentActions kind="topic" id={id} mine={user === authorId} admin={admin} locked={locked} onChange={() => router.refresh()} /> : null;
}
