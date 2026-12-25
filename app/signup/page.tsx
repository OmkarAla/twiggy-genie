import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { AuthForm } from '@/components/AuthForm';
import { getDb } from '@/lib/db/client';
import { getUserBySessionToken } from '@/lib/auth/users';
import { SESSION_COOKIE } from '@/lib/config';

export const dynamic = 'force-dynamic';

function safeNext(next: string | undefined): string | undefined {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : undefined;
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await searchParams).next);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token && (await getUserBySessionToken(getDb(), token))) redirect(next ?? '/');
  return (
    <AuthShell>
      <AuthForm mode="signup" next={next} />
    </AuthShell>
  );
}
