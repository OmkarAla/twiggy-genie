import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { getUserBySessionToken } from '@/lib/auth/users';
import { getUserOrThrow } from '@/lib/commerce/cart';
import { SESSION_COOKIE } from '@/lib/config';
import { CommerceError, ERR } from '@/lib/commerce/errors';
import { getGroupForViewer } from '@/lib/commerce/groups';
import { getMenu } from '@/lib/commerce/menu';
import { searchRestaurants } from '@/lib/commerce/search';
import { GroupOrderView, type RestaurantOption } from '@/components/GroupOrderView';
import { GroupJoinCard } from '@/components/GroupJoinCard';
import { BrandMark } from '@/components/BrandMark';

export const dynamic = 'force-dynamic';

const DIET_LABEL: Record<string, string> = {
  veg: 'Veg',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'Non-veg',
};

export default async function GroupPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const code = (await params).code.trim().toUpperCase();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const user = token ? await getUserBySessionToken(db, token) : null;

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/group/${code}`)}`);
  }

  let viewer;
  try {
    viewer = await getGroupForViewer(db, code, user.id);
  } catch (e) {
    if (e instanceof CommerceError && e.code === ERR.GROUP_NOT_FOUND) {
      return (
        <div className="min-h-dvh bg-paper">
          <header className="flex items-center justify-between bg-plum-900 px-4 py-3.5 text-paper sm:px-8">
            <BrandMark />
          </header>
          <main className="mx-auto max-w-xl px-5 py-16">
            <p className="text-sm font-medium text-chilli">Group not found</p>
            <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-ink">
              No group order matches that link.
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Check the code with the person who shared it, or start your own group from Genie chat.
            </p>
            <Link
              href="/"
              className="mt-6 inline-block rounded-xl bg-plum-900 px-4 py-2.5 text-sm font-semibold text-marigold transition hover:bg-plum-800"
            >
              Open Genie chat
            </Link>
          </main>
        </div>
      );
    }
    throw e;
  }

  const profileLine = [
    DIET_LABEL[user.diet] ?? user.diet,
    ...(user.allergens.length > 0 ? [`no ${user.allergens.map((a) => a.replace('_', ' ')).join(', ')}`] : []),
  ].join(' · ');

  if (!viewer.joined) {
    return (
      <GroupJoinCard
        code={code}
        preview={viewer.preview}
        viewerName={user.name}
        viewerProfile={profileLine}
      />
    );
  }

  const group = viewer.group;
  let menu = null;
  if (group.restaurant) {
    try {
      menu = await getMenu(db, user, group.restaurant.id);
    } catch {
      menu = null;
    }
  }

  let restaurantOptions: RestaurantOption[] = [];
  if (!group.restaurant && group.status === 'open') {
    try {
      const host = await getUserOrThrow(db, group.host.id);
      const found = await searchRestaurants(db, host, { open_now: true, limit: 12 });
      restaurantOptions = found.restaurants.map((r) => ({
        id: r.id,
        name: r.name,
        cuisine: r.cuisine,
        city: r.city,
        rating: r.rating,
        eta_minutes: r.eta_minutes,
        is_open: r.is_open,
      }));
    } catch {
      restaurantOptions = [];
    }
  }

  return (
    <GroupOrderView
      initialGroup={group}
      initialMenu={menu}
      restaurantOptions={restaurantOptions}
      viewer={{ id: user.id, name: user.name, diet: user.diet, allergens: user.allergens }}
    />
  );
}
