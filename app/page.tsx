import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { getUserBySessionToken, toProfileView } from '@/lib/auth/users';
import { SESSION_COOKIE } from '@/lib/config';
import { getCartView } from '@/lib/commerce/cart';
import { listOrders } from '@/lib/commerce/orders';
import { getActiveGroup } from '@/lib/commerce/groups';
import { GenieApp } from '@/components/GenieApp';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await getUserBySessionToken(db, token) : null;
  if (!user) redirect('/login');

  const [cart, orders, group] = await Promise.all([
    getCartView(db, user.id),
    listOrders(db, user.id, 10),
    getActiveGroup(db, user.id),
  ]);

  return (
    <GenieApp
      initialProfile={toProfileView(user)}
      initialCart={cart}
      initialOrders={orders}
      initialGroup={group}
    />
  );
}
