import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { getUserBySessionToken } from '@/lib/auth/users';
import { SESSION_COOKIE } from '@/lib/config';
import { BrandMark } from '@/components/BrandMark';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await getUserBySessionToken(getDb(), token) : null;
  if (!user) redirect('/login');

  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-6">
      <div className="max-w-md text-center">
        <div className="flex justify-center">
          <BrandMark tone="dark" />
        </div>
        <p className="mt-6 font-display text-3xl font-semibold tracking-tight text-ink">
          Welcome, {user.name.split(' ')[0]}.
        </p>
        <p className="mt-2 text-[15px] text-muted">Genie is warming up the kitchen…</p>
      </div>
    </main>
  );
}
