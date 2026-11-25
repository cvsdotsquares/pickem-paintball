import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminUnavailable, callerUid } from '@/src/lib/firebaseAdmin';
import { leagueForCaller } from '@/src/lib/leagueView';

// Open to signed-in and signed-out callers. inviteCode / pendingRequests are only
// returned in full to that league's admins (see leagueForCaller).
export async function GET(request: NextRequest) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const uid = await callerUid(request);

    const { searchParams } = new URL(request.url);
    const searchTerm = searchParams.get('q') || '';

    // Simple query to avoid composite index
    const querySnapshot = await db.collection('leagues').where('isActive', '==', true).get();
    let leagues = querySnapshot.docs.map(doc => ({
      id: doc.id,
      data: doc.data()
    }));

    // Visibility is the only control for whether a league appears in search.
    // Hidden leagues never show up here, regardless of access type — they're
    // findable only by invite code or invite link.
    leagues = leagues.filter(league =>
      league.data.settings?.visibility === 'public'
    );

    // Filter by search term if provided
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase();
      leagues = leagues.filter(({ data }) =>
        data.name?.toLowerCase().includes(searchLower) ||
        data.description?.toLowerCase().includes(searchLower)
      );
    }

    // Sort by member count desc (fall back to createdAt desc as a tiebreaker)
    leagues.sort(({ data: a }, { data: b }) => {
      const memberDiff = (b.memberCount ?? 0) - (a.memberCount ?? 0);
      if (memberDiff !== 0) return memberDiff;
      if (!a.createdAt?.toMillis || !b.createdAt?.toMillis) return 0;
      return b.createdAt.toMillis() - a.createdAt.toMillis();
    });

    return NextResponse.json({ leagues: leagues.map(l => leagueForCaller(l.id, l.data, uid)) });

  } catch (error) {
    console.error('Error searching leagues:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
