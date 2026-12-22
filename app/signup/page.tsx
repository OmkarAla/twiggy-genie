import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { AuthForm } from '@/components/AuthForm';
import { getDb } from '@/lib/db/client';
import { getUserBySessionToken } from '@/lib/auth/users';
import { SESSION_COOKIE } from '@/lib/config';

export const dynamic = 'force-dynamic';

export default async function SignupPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token && (await getUserBySessionToken(getDb(), token))) redirect('/');
  return (
    <AuthShell>
      <AuthForm mode="signup" />
    </AuthShell>
  );
}
